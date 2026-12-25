//! One program at a time changes an environment, or watches it.

use std::fs::{File, OpenOptions, Permissions, TryLockError};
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
        "another mobydock is changing this environment now",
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
    let ignore = stack.folder.join(".mobydock/.gitignore");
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
