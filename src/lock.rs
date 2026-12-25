//! One program at a time changes an environment, or watches it.

use std::fs::{File, OpenOptions, Permissions, TryLockError};
use std::io::{self, Read as _, Write as _};
use std::os::unix::fs::{OpenOptionsExt as _, PermissionsExt as _};
use std::path::{Path, PathBuf};
use std::time::Duration;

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
    #[error("cannot use {path}: {source}")]
    File {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
}

/// The file that is held while a stack is changed.
#[must_use]
pub fn change_file(stack: &Stack) -> PathBuf {
    history::folder(stack).join("lock")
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
        move |source| LockError::File { path, source }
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
        Err(TryLockError::Error(source)) => Err(at(path)(source)),
    }
}

/// The file that a running `serve` holds, with its port in it.
const PANEL: &str = "serve.lock";

/// Holds the data folder for one panel that listens on `port`, until the answer is dropped or the
/// program ends, and writes the port for the commands in the terminal. The file is closed in every
/// program that is started, so none of them keeps the lock.
///
/// The folder is one that only its owner can use, so nobody else can claim a port.
///
/// # Errors
/// `Busy` when another panel holds it, or why the file cannot be used.
pub fn panel(data: &Path, port: u16) -> Result<File, LockError> {
    let path = data.join(PANEL);
    let at = |source| LockError::File {
        path: path.clone(),
        source,
    };
    // Not emptied before it is ours: it holds the port of the panel that runs.
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(&path)
        .map_err(at)?;
    // A command that asks holds it for an instant.
    let mut tries = 0;
    loop {
        match file.try_lock() {
            Ok(()) => break,
            Err(TryLockError::Error(source)) => return Err(at(source)),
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
    Ok(file)
}

/// The port of the panel that runs on this data folder; nothing when none does.
///
/// # Errors
/// When the file cannot be used, or a panel holds it and its port cannot be read.
pub fn panel_port(data: &Path) -> Result<Option<u16>, LockError> {
    let path = data.join(PANEL);
    let at = |source| LockError::File {
        path: path.clone(),
        source,
    };
    let mut last = None;
    for _ in 0..10 {
        let mut file = match File::open(&path) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(at(error)),
        };
        match file.try_lock_shared() {
            Ok(()) => return Ok(None),
            Err(TryLockError::WouldBlock) => {}
            Err(TryLockError::Error(source)) => return Err(at(source)),
        }
        let mut text = String::new();
        file.read_to_string(&mut text).map_err(at)?;
        // A panel that just started may not have written yet, and the file still say what the one
        // before it wrote. So it counts when it says the same a moment later, and is held.
        if last.as_ref() == Some(&text) {
            if let Some(port) = text.strip_suffix('\n').and_then(|port| port.parse().ok()) {
                return Ok(Some(port));
            }
        }
        last = Some(text);
        std::thread::sleep(Duration::from_millis(100));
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
        let _next = panel(&folder.0, 80).unwrap();
        assert_eq!(panel_port(&folder.0).unwrap(), Some(80));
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
