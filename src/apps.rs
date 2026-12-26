//! The files of an app made by Orcargo. Once written, the stack uses the ordinary Compose
//! and Orcargo entry points.

use std::path::{Path, PathBuf};

use thiserror::Error;

use crate::asker::Asker;
use crate::config::FILE_NAME;
use crate::machine::Machine;
use crate::people::Moment;
use crate::secret::{Place, SealError, Secret};
use crate::stacks::{self, Listed};
use crate::store::{AccessError, Change, Entry, Number, Store, StoreError, VaultError, What};
use crate::trust::{self, TrustError};

const ENVIRONMENT: &str = "default";
const COMPOSE: &str = "compose.yaml";
const ENV: &str = ".env";

/// A name shown in the list. It never determines a path or a Docker project name.
pub struct Name(String);

impl Name {
    /// Reads a name of up to 64 ASCII letters, digits, hyphens or underscores.
    ///
    /// # Errors
    /// When the name is empty, too long or uses other characters.
    pub fn parse(text: String) -> Result<Self, Error> {
        if text.is_empty()
            || text.len() > 64
            || !text
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return Err(Error::Name);
        }
        Ok(Self(text))
    }
}

/// Documents prepared by a trusted app source. Compose input needs approval at the source
/// boundary before it can be handed here.
#[derive(Clone, Copy)]
pub struct Source<'a> {
    /// The Compose document.
    pub compose: &'a str,
    /// The dotenv document. It can contain secrets.
    pub env: &'a str,
}

/// Documents from a trusted built-in source, with optional generated settings under its environment.
#[derive(Clone, Copy)]
pub(crate) struct Definition<'a> {
    pub(crate) source: Source<'a>,
    pub(crate) settings: &'a str,
}

pub(crate) struct Draft {
    pub(crate) compose: String,
    pub(crate) env: String,
    pub(crate) settings: String,
}

impl Draft {
    pub(crate) fn definition(&self) -> Definition<'_> {
        Definition {
            source: Source {
                compose: &self.compose,
                env: &self.env,
            },
            settings: &self.settings,
        }
    }
}
/// Why no app was added to the list.
#[derive(Debug, Error)]
pub enum Error {
    /// The name was not in the accepted form.
    #[error("use 1 to 64 letters, digits, hyphens or underscores for the app name")]
    Name,
    /// The folder or a file could not be written.
    #[error("cannot use {path}: {source}")]
    File {
        /// The path being used.
        path: PathBuf,
        /// What the machine said.
        source: std::io::Error,
    },
    /// The generated app could not be recorded.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// The owner session no longer has permission to add the app.
    #[error(transparent)]
    Access(#[from] AccessError),
    /// The key to the stored files was unavailable.
    #[error(transparent)]
    Vault(#[from] VaultError),
    /// The files could not be sealed.
    #[error(transparent)]
    Seal(#[from] SealError),
    /// The app folder could be changed by somebody else.
    #[error(transparent)]
    Trust(#[from] TrustError),
    /// The path could not be stored as text.
    #[error("the app folder has a name that is not text")]
    PathNotText,
    /// The folder was already registered.
    #[error("the app folder is already stack {0}")]
    Registered(Number),
    /// The files could not be encoded for the store.
    #[error("cannot encode the app files")]
    Encode,
}

/// Writes a new app and adds it to the panel's list. The database entry becomes visible only
/// after all three files have been written. A new folder is used on each attempt so an interrupted
/// creation cannot claim or overwrite an earlier folder.
///
/// # Errors
/// When its folder cannot be trusted or written, or the panel cannot keep the app.
pub fn make(
    store: &mut Store,
    machine: &dyn Machine,
    name: Name,
    source: Source<'_>,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Listed, Error> {
    make_when(
        store,
        machine,
        name,
        Definition {
            source,
            settings: "",
        },
        by,
        now,
        |_| Ok(()),
    )
}

pub(crate) fn make_when(
    store: &mut Store,
    machine: &dyn Machine,
    name: Name,
    definition: Definition<'_>,
    by: Option<&Asker>,
    now: Moment,
    allowed: impl FnOnce(&Change<'_>) -> Result<(), AccessError>,
) -> Result<Listed, Error> {
    let root = store.folder().canonicalize().map_err(at(store.folder()))?;
    trust::kept(
        &root,
        trust::Keeper {
            user: rustix::process::geteuid().as_raw(),
            group: None,
        },
        trust::entry,
    )?;
    let id = data_encoding::HEXLOWER.encode(&crate::secret::random::<16>()?);
    let folder = root.join(format!("orcargo-app-{id}"));
    let folder_text = folder.to_str().ok_or(Error::PathNotText)?;
    let settings = format!(
        "version: 1\nname: '{}'\nenvironments:\n  {ENVIRONMENT}:\n    compose_file: {COMPOSE}\n    env_file: {ENV}\n{}",
        name.0, definition.settings,
    );
    let files = [
        (COMPOSE, definition.source.compose),
        (ENV, definition.source.env),
        (FILE_NAME, &settings),
    ];
    let packed = Secret::from(serde_json::to_vec(&files).map_err(|_| Error::Encode)?);
    let vault = store.vault()?;
    let number = store.change(|change| {
        allowed(change)?;
        let number = change
            .add_stack(folder_text, FILE_NAME, ENVIRONMENT, &name.0)?
            .map_err(Error::Registered)?;
        let sealed = vault.seal(Place::new("apps", "files", number.0), &packed)?;
        change.keep_app(number, &sealed)?;
        machine
            .create_private_folder(&folder)
            .map_err(at(&folder))?;
        for (name, text) in files {
            let path = folder.join(name);
            machine.create_private(&path, text).map_err(at(&path))?;
        }
        change.record(
            now,
            by,
            What::StackAdded,
            &format!("{number}: {} {ENVIRONMENT}", name.0),
        )?;
        Ok::<_, Error>(number)
    })?;
    Ok(stacks::read(Entry {
        number,
        folder,
        file: FILE_NAME.into(),
        environment: ENVIRONMENT.into(),
        name: name.0,
        managed: true,
    }))
}

fn at(path: &Path) -> impl FnOnce(std::io::Error) -> Error + '_ {
    |source| Error::File {
        path: path.to_owned(),
        source,
    }
}
