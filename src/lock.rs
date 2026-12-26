//! One program at a time changes an environment, or watches it.

use std::fs::{File, OpenOptions, Permissions, TryLockError};
use std::io::{self, Read as _, Write as _};
use std::os::unix::fs::{OpenOptionsExt as _, PermissionsExt as _};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rustix::fs::OFlags;
use thiserror::Error;

use crate::config::Stack;
use crate::history;

/// Why the work cannot begin.
#[derive(Debug, Error)]
pub enum LockError {
    /// Another program does it.
    #[error("{0}")]
    Busy(&'static str),
    /// A file cannot be made or locked.
    #[error("cannot use {path}: {reason}")]
    File {
        /// The file.
        path: PathBuf,
        /// What went wrong. It is in the message, so it is not named as the source too.
        reason: std::io::Error,
    },
}

/// The file that is held while a stack is changed.
#[must_use]
pub fn change_file(stack: &Stack) -> PathBuf {
    history::folder(stack).join("lock")
}

/// The file that is held while one step of a change runs, or the gateway joins a network of the stack:
/// never both at once.
#[must_use]
pub fn step_file(stack: &Stack) -> PathBuf {
    history::folder(stack).join("step.lock")
}

/// Holds the stack for a change, until the answer is dropped.
///
/// # Errors
/// When another program changes it now, or the file cannot be used.
pub fn change(stack: &Stack) -> Result<File, LockError> {
    hold(
        stack,
        &change_file(stack),
        "another orcargo is changing this environment now",
    )
}

/// Holds a file in the folder of the stack. The lock goes away with the program, also after a crash.
///
/// # Errors
/// `Busy` with the given sentence when it is held already, or why the file cannot be used.
pub fn hold(stack: &Stack, path: &Path, busy: &'static str) -> Result<File, LockError> {
    let at = |path: &Path| {
        let path = path.to_owned();
        move |reason| LockError::File { path, reason }
    };
    let folder = history::folder(stack);
    std::fs::create_dir_all(&folder).map_err(at(&folder))?;
    // These files belong to one machine, not in a repository.
    let ignore = stack.folder.join(".orcargo/.gitignore");
    if !ignore.exists() {
        std::fs::write(&ignore, "*\n").map_err(at(&ignore))?;
    }
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(at(path))?;
    // Who can only read the file can hold it too, and would block every change and every alert. A file
    // of another owner keeps its rights; it could be opened, so the lock itself works.
    drop(file.set_permissions(Permissions::from_mode(0o600)));
    // `watch` holds the lock of a change for an instant, to see whether one runs.
    let result = file.try_lock().or_else(|_| {
        std::thread::sleep(Duration::from_millis(200));
        file.try_lock()
    });
    match result {
        Ok(()) => Ok(file),
        Err(TryLockError::WouldBlock) => Err(LockError::Busy(busy)),
        Err(TryLockError::Error(reason)) => Err(at(path)(reason)),
    }
}

/// Holds the gateway of a data folder while its names and configuration are written, until the answer
/// is dropped. Waits for the one that writes now.
///
/// # Errors
/// `Busy` when it stays held for a minute, or why the file cannot be used.
pub fn gateway(data: &Path) -> Result<File, LockError> {
    let path = data.join("gateway.lock");
    let at = |reason| LockError::File {
        path: path.clone(),
        reason,
    };
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(false).mode(0o600);
    let file = options.open(&path).map_err(at)?;
    for _ in 0..600 {
        match file.try_lock() {
            Ok(()) => return Ok(file),
            Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(100)),
            Err(TryLockError::Error(reason)) => return Err(at(reason)),
        }
    }
    Err(LockError::Busy(
        "another orcargo has been changing the gateway for a minute",
    ))
}

/// The file that a running `serve` holds, with its port in it.
const PANEL: &str = "serve.lock";

/// The data folder held by one panel, until this is dropped or the program ends.
#[derive(Debug)]
pub struct PanelLock {
    file: File,
    path: PathBuf,
}

impl PanelLock {
    /// Says that the panel no longer answers, while the folder stays held. Called before the port
    /// closes, so that no command in the terminal sends anybody to what another program opens then.
    ///
    /// # Errors
    /// When the file cannot be written.
    pub fn retire(&self) -> Result<(), LockError> {
        self.file.set_len(0).map_err(|reason| LockError::File {
            path: self.path.clone(),
            reason,
        })
    }
}

/// Opens the file of the panel: never through a link, never waiting, and only a regular file.
fn open_panel(path: &Path, options: &mut OpenOptions) -> io::Result<File> {
    let flags = (OFlags::NOFOLLOW | OFlags::NONBLOCK).bits().cast_signed();
    let file = options.custom_flags(flags).open(path)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("this is not a regular file"));
    }
    Ok(file)
}

/// Holds the data folder for one panel, and writes the port for the commands in the terminal. The
/// file is closed in every program that is started, so none of them keeps the lock.
///
/// The folder is one that only its owner can use, so nobody else can claim a port.
///
/// # Errors
/// `Busy` when another panel holds it, or why the file cannot be used.
pub fn panel(data: &Path, port: u16) -> Result<PanelLock, LockError> {
    let path = data.join(PANEL);
    let at = |reason| LockError::File {
        path: path.clone(),
        reason,
    };
    // Not emptied before it is ours: it holds the port of the panel that runs.
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(false).mode(0o600);
    let mut file = open_panel(&path, &mut options).map_err(at)?;
    // A command that asks holds it for an instant.
    let mut tries = 0;
    loop {
        match file.try_lock() {
            Ok(()) => break,
            Err(TryLockError::Error(reason)) => return Err(at(reason)),
            Err(TryLockError::WouldBlock) if tries < 5 => tries += 1,
            Err(TryLockError::WouldBlock) => {
                return Err(LockError::Busy(
                    "another `orcargo serve` already runs on this data folder",
                ))
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    file.set_len(0).map_err(at)?;
    file.write_all(format!("{port}\n").as_bytes()).map_err(at)?;
    Ok(PanelLock { file, path })
}

/// The port of the panel that runs on this data folder; nothing when none does, or it is stopping.
///
/// # Errors
/// When the file cannot be used, or a panel holds it and what it says is no port.
pub fn panel_port(data: &Path) -> Result<Option<u16>, LockError> {
    let path = data.join(PANEL);
    let at = |reason| LockError::File {
        path: path.clone(),
        reason,
    };
    let mut last = None;
    for _ in 0..10 {
        let mut file = match open_panel(&path, OpenOptions::new().read(true)) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(at(error)),
        };
        match file.try_lock_shared() {
            Ok(()) => return Ok(None),
            Err(TryLockError::WouldBlock) => {}
            Err(TryLockError::Error(reason)) => return Err(at(reason)),
        }
        let mut text = String::new();
        file.read_to_string(&mut text).map_err(at)?;
        // A panel that just started may not have written yet, and the file still say what the one
        // before it wrote. So it counts when it says the same a moment later, and is held.
        if last.as_ref() == Some(&text) {
            let port = text.strip_suffix('\n').and_then(|port| port.parse().ok());
            if let Some(port) = port.filter(|port| *port != 0) {
                return Ok(Some(port));
            }
        }
        last = Some(text);
        std::thread::sleep(Duration::from_millis(100));
    }
    if last.is_some_and(|text| text.is_empty()) {
        return Ok(None);
    }
    Err(at(io::Error::other(
        "a panel holds it, and its port cannot be read",
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new(test: &str) -> Self {
            let path = std::env::temp_dir()
                .join(format!("orcargo-panel-lock-{test}-{}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            drop(std::fs::remove_dir_all(&self.0));
        }
    }

    #[test]
    fn one_panel_for_a_data_folder_and_its_port_is_read_while_it_runs() {
        let folder = Folder::new("one");
        assert_eq!(panel_port(&folder.0).unwrap(), None);
        let held = panel(&folder.0, 7410).unwrap();
        assert_eq!(panel_port(&folder.0).unwrap(), Some(7410));
        let second = panel(&folder.0, 8000).unwrap_err().to_string();
        assert!(second.contains("already runs"), "{second}");
        assert_eq!(panel_port(&folder.0).unwrap(), Some(7410));
        drop(held);
        // What is left in the file says nothing once nobody holds it.
        assert_eq!(panel_port(&folder.0).unwrap(), None);
        let next = panel(&folder.0, 80).unwrap();
        assert_eq!(panel_port(&folder.0).unwrap(), Some(80));
        // One that stops says so, and still holds the folder.
        next.retire().unwrap();
        assert_eq!(panel_port(&folder.0).unwrap(), None);
        assert!(panel(&folder.0, 7410).is_err());
    }

    #[test]
    fn the_file_of_the_panel_is_a_regular_file_that_says_a_port() {
        let folder = Folder::new("odd");
        let file = folder.0.join(PANEL);
        let elsewhere = folder.0.join("elsewhere");
        std::fs::write(&elsewhere, "keep").unwrap();
        std::os::unix::fs::symlink(&elsewhere, &file).unwrap();
        assert!(panel(&folder.0, 7410).is_err());
        assert!(panel_port(&folder.0).is_err());
        assert_eq!(std::fs::read_to_string(&elsewhere).unwrap(), "keep");
        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        // The whole chain of the error, as the program prints it.
        let said = format!(
            "{:#}",
            anyhow::Error::from(panel_port(&folder.0).unwrap_err())
        );
        assert_eq!(said.matches("not a regular file").count(), 1, "{said}");
        assert!(panel(&folder.0, 7410).is_err());
        assert!(panel_port(&folder.0).is_err());
        std::fs::remove_dir(&file).unwrap();
        let held = panel(&folder.0, 0).unwrap();
        assert!(panel_port(&folder.0).is_err());
        drop(held);
    }

    #[test]
    fn a_program_that_was_started_does_not_keep_the_lock() {
        let folder = Folder::new("child");
        let held = panel(&folder.0, 7410).unwrap();
        let mut child = std::process::Command::new("sleep")
            .arg("20")
            .spawn()
            .unwrap();
        drop(held);
        let free = panel_port(&folder.0);
        child.kill().unwrap();
        child.wait().unwrap();
        assert_eq!(free.unwrap(), None);
    }
}
