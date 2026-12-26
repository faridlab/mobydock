//! What was updated, when, and how it ended. One line for every event, written before the action it
//! names, so a crash or a lost connection never hides that something was going on.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::asker::Asker;
use crate::config::Stack;
use crate::machine::Machine;
use crate::text::ProgramText;
use crate::time::utc;
use crate::version::Version;

/// The history cannot be read or written.
#[derive(Debug, Error)]
#[error("cannot use {path}: {source}")]
pub struct HistoryError {
    path: PathBuf,
    source: std::io::Error,
}

/// The kind of change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// To another version.
    Update,
    /// Back to the version before.
    Rollback,
    /// The first start; `from` is the same version then.
    Install,
}

/// How a change ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Ending {
    /// The version asked for runs.
    Succeeded,
    /// It failed before the database could change, and the old version runs again.
    Restored,
    /// It failed, and a person must decide.
    Failed,
}

/// One line of the file.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    /// A change begins.
    Started {
        /// When.
        time: u64,
        /// The kind of change.
        kind: Kind,
        /// The last version known to work.
        from: Version,
        /// The version asked for.
        to: Version,
        /// When the first attempt began that is not finished or taken back yet; `time` when this is it.
        first: u64,
        /// The moment before the database could change, when an earlier, unfinished attempt came that far.
        before: Option<u64>,
        /// Who asked for it; absent in what an older Orcargo wrote.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<Asker>,
    },
    /// The next step can change the database.
    DatabaseTouched {
        /// When: the moment to go back to, unless an earlier attempt has one.
        time: u64,
    },
    /// The change ended.
    Finished {
        /// When.
        time: u64,
        /// How.
        ending: Ending,
        /// What went wrong, without values of settings.
        message: String,
    },
    /// A standalone backup begins.
    BackupStarted {
        /// When.
        time: u64,
        /// Who asked.
        by: Option<Asker>,
    },
    /// A standalone backup ended.
    BackupFinished {
        /// When.
        time: u64,
        /// Whether a new backup was reported.
        succeeded: bool,
    },
}

/// A standalone backup, independent of the state of a version change.
#[derive(Debug, Serialize)]
pub struct Backup {
    /// When it began.
    pub started: u64,
    /// When it ended, absent if it was interrupted.
    pub finished: Option<u64>,
    /// Whether the backup succeeded, absent if it was interrupted.
    pub succeeded: Option<bool>,
    /// Who asked.
    pub by: Option<Asker>,
}

impl Backup {
    fn sentence(&self) -> String {
        let result = match self.succeeded {
            Some(true) => "succeeded",
            Some(false) => "failed",
            None => "was interrupted or still runs",
        };
        format!("backup {result}, {}", utc(self.started))
    }
}

/// One change, put together from its events.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Attempt {
    /// The kind of change.
    pub kind: Kind,
    /// The last version known to work.
    pub from: Version,
    /// The version asked for.
    pub to: Version,
    /// When it began.
    pub started: u64,
    /// When the first attempt began that was not finished or taken back yet. It names the backup.
    pub first: u64,
    /// The moment before the database could change; absent while it cannot have changed.
    pub before: Option<u64>,
    /// When it ended; absent when it was interrupted.
    pub finished: Option<u64>,
    /// How it ended; absent when it was interrupted.
    pub ending: Option<Ending>,
    /// What went wrong.
    pub message: ProgramText,
    /// Who asked for it; absent when that was not written down.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Asker>,
}

impl Attempt {
    /// Whether a version known to work runs, so nobody has to decide anything.
    #[must_use]
    pub fn settled(&self) -> bool {
        matches!(self.ending, Some(Ending::Succeeded | Ending::Restored))
    }

    /// The change in one sentence.
    #[must_use]
    pub fn sentence(&self) -> String {
        let what = match self.kind {
            Kind::Update => format!("update from {} to {}", self.from, self.to),
            Kind::Rollback => format!("back from {} to {}", self.from, self.to),
            Kind::Install => format!("first start of {}", self.to),
        };
        let when = utc(self.started);
        match self.ending {
            Some(Ending::Succeeded) => format!("{what}, {when}"),
            Some(Ending::Restored) => {
                format!(
                    "{what} failed, {when}; {} runs again: {}",
                    self.from, self.message
                )
            }
            Some(Ending::Failed) => format!("{what} failed, {when}: {}", self.message),
            None => format!("{what} was interrupted, or still runs, {when}"),
        }
    }
}

/// Every change of one environment, oldest first.
#[derive(Debug, Default, Serialize)]
pub struct History {
    /// The changes.
    pub attempts: Vec<Attempt>,
    /// Standalone backups, oldest first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub backups: Vec<Backup>,
}

/// The folder where this tool keeps its own files of one environment.
#[must_use]
pub fn folder(stack: &Stack) -> PathBuf {
    stack.folder.join(".orcargo").join(&stack.environment)
}

fn file(stack: &Stack) -> PathBuf {
    folder(stack).join("history.jsonl")
}

impl History {
    /// Reads the history; without a file it is empty.
    ///
    /// # Errors
    /// When the file is there but cannot be read.
    pub fn read(stack: &Stack, machine: &dyn Machine) -> Result<Self, HistoryError> {
        let path = file(stack);
        match machine.read(&path) {
            Ok(text) => Ok(Self::parse(&text)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(source) => Err(HistoryError { path, source }),
        }
    }

    fn parse(text: &str) -> Self {
        let mut history = Self::default();
        // A line cut off by a crash is left out. That is safe: an event is written before its action,
        // so the action did not happen.
        for event in text
            .lines()
            .filter_map(|line| serde_json::from_str(line).ok())
        {
            match event {
                Event::Started {
                    time,
                    kind,
                    from,
                    to,
                    first,
                    before,
                    by,
                } => {
                    history.attempts.push(Attempt {
                        kind,
                        from,
                        to,
                        started: time,
                        first,
                        before,
                        finished: None,
                        ending: None,
                        message: ProgramText::default(),
                        by,
                    });
                }
                Event::DatabaseTouched { time } => {
                    if let Some(last) = history.attempts.last_mut() {
                        last.before = last.before.or(Some(time));
                    }
                }
                Event::Finished {
                    time,
                    ending,
                    message,
                } => {
                    if let Some(last) = history.attempts.last_mut() {
                        last.finished = Some(time);
                        last.ending = Some(ending);
                        last.message = message.into();
                    }
                }
                Event::BackupStarted { time, by } => history.backups.push(Backup {
                    started: time,
                    finished: None,
                    succeeded: None,
                    by,
                }),
                Event::BackupFinished { time, succeeded } => {
                    if let Some(last) = history.backups.last_mut() {
                        last.finished = Some(time);
                        last.succeeded = Some(succeeded);
                    }
                }
            }
        }
        history
    }

    /// The history as text for a terminal, newest first.
    #[must_use]
    pub fn text(&self) -> String {
        if self.attempts.is_empty() && self.backups.is_empty() {
            return "Nothing was updated yet.\n".to_owned();
        }
        let mut events: Vec<_> = self
            .attempts
            .iter()
            .map(|attempt| (attempt.started, attempt.sentence()))
            .chain(
                self.backups
                    .iter()
                    .map(|backup| (backup.started, backup.sentence())),
            )
            .collect();
        events.sort_by_key(|(time, _)| *time);
        events
            .into_iter()
            .rev()
            .map(|(_, line)| line + "\n")
            .collect()
    }
}

/// Writes one event.
///
/// # Errors
/// When the file cannot be written.
pub fn write(stack: &Stack, machine: &dyn Machine, event: &Event) -> Result<(), HistoryError> {
    let path = file(stack);
    // The empty line in front ends a line that a crash may have cut off.
    let line = serde_json::to_string(event).map_err(std::io::Error::from);
    line.and_then(|line| machine.append(&path, &format!("\n{line}")))
        .map_err(|source| HistoryError { path, source })
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: &str = r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"before":null}"#;

    #[test]
    fn puts_events_together() {
        let text = format!(
            "{START}\n{}\n{}\n",
            r#"{"event":"database_touched","time":110}"#,
            r#"{"event":"finished","time":120,"ending":"failed","message":"no"}"#
        );
        let history = History::parse(&text);
        let last = history.attempts.last().unwrap();
        assert!(last.before == Some(110) && !last.settled());
        assert_eq!(last.finished, Some(120));
    }

    #[test]
    fn a_line_cut_off_by_a_crash_hides_nothing_before_or_after_it() {
        let text = format!("{START}\n{{\"event\":\"fini\n\n{START}\n");
        let history = History::parse(&text);
        assert_eq!(history.attempts.len(), 2);
        assert!(!history.attempts[0].settled());
    }
}
