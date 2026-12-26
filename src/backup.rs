//! A backup made on demand, with the same lock as a version change.

use thiserror::Error;

use crate::asker::Asker;
use crate::config::Stack;
use crate::history::{self, Event, HistoryError};
use crate::lock::{self, LockError};
use crate::machine::Machine;
use crate::{probe, status};

/// Why a backup could not run or be verified.
#[derive(Debug, Error)]
pub enum BackupError {
    /// The environment has no backup command.
    #[error("set `backup.command` for this environment to make a backup")]
    NoCommand,
    /// Another change holds the stack, or the lock cannot be used.
    #[error(transparent)]
    Lock(#[from] LockError),
    /// Its start or finish could not be written.
    #[error(transparent)]
    History(#[from] HistoryError),
    /// The environment could not be read.
    #[error("{0}")]
    Settings(String),
    /// The command gave no successful result.
    #[error("the backup command failed")]
    Failed,
    /// The command finished but a new backup could not be found.
    #[error("the backup command finished but a new backup time could not be verified")]
    Unverified,
}

/// Makes and verifies a backup under the stack's change lock. Records its start before running
/// the configured command. Returns the reported time of the new backup.
///
/// # Errors
/// When the backup could not start or its result could not be verified.
pub fn run(stack: &Stack, machine: &dyn Machine, by: Option<Asker>) -> Result<u64, BackupError> {
    let _lock = lock::change(stack)?;
    under_lock(stack, machine, by, false)
}

pub(crate) fn under_lock(
    stack: &Stack,
    machine: &dyn Machine,
    by: Option<Asker>,
    final_backup: bool,
) -> Result<u64, BackupError> {
    let backup = stack
        .settings
        .backup
        .as_ref()
        .ok_or(BackupError::NoCommand)?;
    let command = backup
        .command
        .as_deref()
        .filter(|command| !command.trim().is_empty())
        .ok_or(BackupError::NoCommand)?;
    let settings = probe::settings(stack, machine).map_err(BackupError::Settings)?;
    let started = machine.now();
    history::write(stack, machine, &Event::BackupStarted { time: started, by })?;
    // A backup script can write the data itself, so its output never enters the history.
    let flags = [("ORCARGO_FINAL_BACKUP", if final_backup { "1" } else { "0" })];
    let result = match machine.step(command, &flags, &mut |_| {}) {
        Ok(true) => status::backup_time(backup, machine, &settings)
            .map_err(|_| BackupError::Unverified)
            .and_then(|made| {
                (started..=machine.now())
                    .contains(&made)
                    .then_some(made)
                    .ok_or(BackupError::Unverified)
            }),
        Ok(false) | Err(_) => Err(BackupError::Failed),
    };
    history::write(
        stack,
        machine,
        &Event::BackupFinished {
            time: machine.now(),
            succeeded: result.is_ok(),
        },
    )?;
    result
}
