//! The stacks of this machine, as a person lists them: what was added, and how each one is now.

use std::fmt;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use serde::Serialize;
use thiserror::Error;

use crate::asker::Asker;
use crate::config::{self, ConfigError, Stack};
use crate::people::Moment;
use crate::store::{Entry, Number, Store, StoreError, What};
use crate::trust::{self, TrustError};

/// Why the list cannot be changed.
#[derive(Debug, Error)]
pub enum ListError {
    /// The store cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// The settings of the stack to add cannot be read.
    #[error(transparent)]
    Settings(#[from] ConfigError),
    /// Somebody else could change the settings file.
    #[error(transparent)]
    Trust(#[from] TrustError),
    /// The folder to add cannot be used.
    #[error("cannot use {path}: {source}")]
    Folder {
        /// What was asked for.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// A path that is not UTF-8.
    #[error("{0} has a name that is not text, which the list cannot keep")]
    NotText(PathBuf),
    /// The same folder and environment is in the list.
    #[error("this folder and environment are number {0} in the list already")]
    Already(Number),
    /// Nothing in the list has this name or number.
    #[error("no stack of the list has the name or number `{0}`; see `orcargo stacks`")]
    Unknown(String),
    /// Several have this name.
    #[error("several stacks are called `{name}`; give one of the numbers {numbers}")]
    Several {
        /// The name.
        name: String,
        /// Their numbers.
        numbers: String,
    },
}

/// Why a stack of the list cannot be used now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", content = "message", rename_all = "snake_case")]
pub enum State {
    /// Its settings read.
    Ok,
    /// The folder is not there: moved, removed, or on a disk that is not there.
    FolderGone,
    /// The folder is there, the settings file is not.
    SettingsGone,
    /// Somebody else could change the settings file, so it is not read.
    Refused(String),
    /// The settings file is there and cannot be used.
    Unreadable(String),
}

impl State {
    /// A sentence for a person; nothing when all is well.
    #[must_use]
    pub fn sentence(&self) -> Option<&str> {
        match self {
            Self::Ok => None,
            Self::FolderGone => Some("the folder is not there"),
            Self::SettingsGone => Some("the settings file is not there"),
            Self::Refused(why) | Self::Unreadable(why) => Some(why),
        }
    }
}

/// A stack of the list, as it is now.
#[derive(Debug, Serialize)]
pub struct Listed {
    /// Its number, which never changes.
    pub number: Number,
    /// The name in its settings file; the one it was added with when that cannot be read.
    pub name: String,
    /// The environment.
    pub environment: String,
    /// The folder.
    pub folder: PathBuf,
    /// The settings file.
    pub file: PathBuf,
    /// Whether it can be used.
    #[serde(flatten)]
    pub state: State,
    /// The settings, when they can be used.
    #[serde(skip)]
    pub stack: Option<Stack>,
}

/// Reads one stack of the list. Every program that reads one does it with this, each time: the
/// commands of a settings file run as this program, so a file that somebody else could change is
/// refused (see [`crate::trust`]) and not read.
#[must_use]
pub fn read(entry: Entry) -> Listed {
    let file = entry.folder.join(&entry.file);
    let (state, stack) = if !entry.folder.is_dir() {
        (State::FolderGone, None)
    } else if !file.exists() {
        (State::SettingsGone, None)
    } else if let Err(error) = trust::settings_file(&file) {
        (State::Refused(error.to_string()), None)
    } else {
        match config::load(&file, Some(&entry.environment)) {
            Ok(stack) => (State::Ok, Some(stack)),
            Err(error) => (State::Unreadable(error.to_string()), None),
        }
    };
    Listed {
        number: entry.number,
        name: stack
            .as_ref()
            .map_or(entry.name, |stack| stack.name.clone()),
        environment: entry.environment,
        folder: entry.folder,
        file,
        state,
        stack,
    }
}

/// Every stack of the list. One that cannot be used is in it too, with why.
///
/// # Errors
/// When the store cannot be used.
pub fn listed(store: &Store) -> Result<Vec<Listed>, StoreError> {
    Ok(store.stacks()?.into_iter().map(read).collect())
}

/// Adds the stack of this settings file. Only its owner and root may be able to change it, and it
/// must read, and name the environment or have only one.
///
/// # Errors
/// Why it was not added.
pub fn add(
    store: &mut Store,
    file: &Path,
    environment: Option<&str>,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Listed, ListError> {
    let unusable = |source| ListError::Folder {
        path: file.to_owned(),
        source,
    };
    let asked = std::path::absolute(file).map_err(unusable)?;
    let (Some(folder), Some(name)) = (asked.parent(), asked.file_name()) else {
        return Err(unusable(std::io::ErrorKind::InvalidInput.into()));
    };
    // The real path of the folder, so one folder cannot be added twice under two names.
    let file = folder.canonicalize().map_err(unusable)?.join(name);
    trust::settings_file(&file)?;
    let stack = config::load(&file, environment)?;
    let text = |path: &Path| {
        path.to_str()
            .map(str::to_owned)
            .ok_or_else(|| ListError::NotText(path.to_owned()))
    };
    let folder = text(&stack.folder)?;
    let name = text(Path::new(name))?;
    let number = store.change(|change| {
        let number = change
            .add_stack(&folder, &name, &stack.environment, &stack.name)?
            .map_err(ListError::Already)?;
        let about = format!("{number}: {} {}", stack.name, stack.environment);
        change.record(now, by, What::StackAdded, &about)?;
        Ok::<_, ListError>(number)
    })?;
    Ok(read(Entry {
        number,
        folder: stack.folder,
        file: name,
        environment: stack.environment,
        name: stack.name,
    }))
}

/// Which stack of the list is meant.
#[derive(Debug, Clone, Copy)]
pub enum Which<'a> {
    /// What a person wrote: a number of the list, else a name.
    Written(&'a str),
    /// A number and nothing else, as the page gives it.
    Numbered(Number),
}

impl fmt::Display for Which<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Written(written) => formatter.write_str(written),
            Self::Numbered(number) => number.fmt(formatter),
        }
    }
}

/// The stack that is meant.
///
/// # Errors
/// As [`find`].
pub fn find_which(store: &Store, which: Which<'_>) -> Result<Listed, ListError> {
    match which {
        Which::Written(written) => find(store, written),
        Which::Numbered(number) => listed(store)?
            .into_iter()
            .find(|stack| stack.number == number)
            .ok_or_else(|| ListError::Unknown(number.to_string())),
    }
}

/// The one stack that a number or a name means.
fn pick(mut all: Vec<Listed>, wanted: &str) -> Result<Listed, ListError> {
    let number = wanted.parse().ok().map(Number);
    if all.iter().any(|stack| Some(stack.number) == number) {
        all.retain(|stack| Some(stack.number) == number);
    } else {
        all.retain(|stack| stack.name == wanted);
    }
    if all.len() > 1 {
        let numbers: Vec<_> = all.iter().map(|stack| stack.number.to_string()).collect();
        return Err(ListError::Several {
            name: wanted.to_owned(),
            numbers: numbers.join(", "),
        });
    }
    all.pop()
        .ok_or_else(|| ListError::Unknown(wanted.to_owned()))
}

/// The stack of the list that a number or a name means.
///
/// # Errors
/// When no stack or more than one is meant, or the store cannot be used.
pub fn find(store: &Store, wanted: &str) -> Result<Listed, ListError> {
    pick(listed(store)?, wanted)
}

/// Takes one stack from the list, by its number or its name. Nothing of the stack is touched.
///
/// # Errors
/// When no stack or more than one is meant, or the store cannot be used.
pub fn remove(
    store: &mut Store,
    wanted: &str,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Listed, ListError> {
    let stack = pick(listed(store)?, wanted)?;
    // By its number, which no other stack ever gets.
    store.change(|change| {
        change.remove_stack(stack.number)?;
        let about = format!("{}: {} {}", stack.number, stack.name, stack.environment);
        change.record(now, by, What::StackRemoved, &about)
    })?;
    Ok(stack)
}

/// The list for a terminal.
#[must_use]
pub fn text(all: &[Listed]) -> String {
    if all.is_empty() {
        return "No stacks in the list. Add one with `orcargo stacks add <folder>`.\n".to_owned();
    }
    let wide = |of: fn(&Listed) -> &str| all.iter().map(|s| of(s).len()).max().unwrap_or(0);
    let name = wide(|stack| &stack.name);
    let environment = wide(|stack| &stack.environment);
    let mut text = String::new();
    for stack in all {
        // Writing to a string cannot fail.
        let _ = write!(
            text,
            "{:>3}  {:name$}  {:environment$}  {}",
            stack.number.0,
            stack.name,
            stack.environment,
            stack.folder.display(),
        );
        if let Some(why) = stack.state.sentence() {
            let _ = write!(text, "\n     FAIL  {why}");
        }
        text.push('\n');
    }
    text
}

#[derive(Serialize)]
struct Document<'a> {
    /// Raised when a field changes its meaning or goes away.
    format: u32,
    stacks: &'a [Listed],
}

/// The list as JSON.
///
/// # Errors
/// When it cannot be written as JSON, such as a path that is not text.
pub fn json(all: &[Listed]) -> serde_json::Result<String> {
    serde_json::to_string_pretty(&Document {
        format: 1,
        stacks: all,
    })
}
