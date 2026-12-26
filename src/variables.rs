//! Variables of a managed app. The store owns the desired variables. Compose and the local stack
//! commands read the private dotenv file, so they can still work when the store is unavailable.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::path::Path;

use data_encoding::BASE64URL_NOPAD;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::lock;
use crate::machine::Machine;
use crate::people::{Moment, SessionId};
use crate::secret::{Place, SealError, Secret, Vault};
use crate::settings::REDACT;
use crate::stacks;
use crate::store::{AccessError, Number, Store, StoreError, VaultError, What};
use crate::trust;

const MARK: &str = "# Variables managed by Orcargo\n";

#[derive(Deserialize, Serialize, Ord, PartialOrd, Eq, PartialEq)]
#[serde(try_from = "String")]
pub(crate) struct Name(String);

impl TryFrom<String> for Name {
    type Error = Error;

    fn try_from(name: String) -> Result<Self, Error> {
        if name.len() <= 128
            && name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            && !["COMPOSE_", "DOCKER_", "ORCARGO_"]
                .iter()
                .any(|prefix| name.starts_with(prefix))
        {
            Ok(Self(name))
        } else {
            Err(Error::Name)
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Set {
    name: Name,
    value: String,
    secret: bool,
}

pub(crate) enum Edit {
    Set(Set),
    Remove(Name),
}

#[derive(Deserialize, Serialize)]
struct Variable {
    value: String,
    secret: bool,
}

#[derive(Deserialize, Serialize, Default)]
struct Variables {
    values: BTreeMap<Name, Variable>,
    redacted: BTreeSet<String>,
}

#[derive(Serialize)]
pub(crate) struct Shown {
    name: Name,
    secret: bool,
}

#[derive(Debug, Error)]
pub(crate) enum Error {
    #[error("use a variable name made of letters, digits and underscores, beginning with a letter or underscore")]
    Name,
    #[error("give a value on one line without control characters")]
    Value,
    #[error("that variable holds the app version and is set by updates")]
    Version,
    #[error("the stack is not a managed app")]
    Missing,
    #[error("this app has entered removal")]
    Removing,
    #[error(transparent)]
    Access(#[from] AccessError),
    #[error(transparent)]
    Store(#[from] StoreError),
    #[error(transparent)]
    Vault(#[from] VaultError),
    #[error(transparent)]
    Seal(#[from] SealError),
    #[error(transparent)]
    Lock(#[from] lock::LockError),
    #[error("the app's dotenv file cannot be used")]
    Env,
    #[error("the variables were saved, but the app's dotenv file could not be written; retry the change")]
    Write,
    #[error("the saved app variables cannot be read")]
    Data,
}

fn place(number: Number) -> Place {
    Place::new("app_variables", "sealed", number.0)
}

fn open(vault: &Vault, number: Number, sealed: Option<&[u8]>) -> Result<Variables, Error> {
    let Some(sealed) = sealed else {
        return Ok(Variables::default());
    };
    let packed = vault.open(place(number), sealed)?;
    serde_json::from_slice(packed.expose()).map_err(|_| Error::Data)
}

pub(crate) fn listed(store: &mut Store, number: Number) -> Result<Vec<Shown>, Error> {
    if !store.managed_app(number)? {
        return Err(Error::Missing);
    }
    let vault = store.vault()?;
    let variables = open(&vault, number, store.app_variables(number)?.as_deref())?;
    Ok(variables
        .values
        .into_iter()
        .map(|(name, variable)| Shown {
            name,
            secret: variable.secret,
        })
        .collect())
}

impl Variables {
    fn edit(&mut self, edit: Edit) -> String {
        let (name, old) = match edit {
            Edit::Set(Set {
                name,
                value,
                secret,
            }) => {
                let label = name.0.clone();
                (label, self.values.insert(name, Variable { value, secret }))
            }
            Edit::Remove(name) => {
                let old = self.values.remove(&name);
                (name.0, old)
            }
        };
        if let Some(old) = old.filter(|old| old.secret) {
            self.redacted.insert(old.value);
        }
        name
    }

    fn dotenv(&self, original: &str) -> Result<String, Error> {
        let base = original
            .find(&format!("\n{MARK}"))
            .and_then(|at| original.get(..at))
            .unwrap_or(original);
        let mut text = base.to_owned();
        text.push('\n');
        text.push_str(MARK);
        for value in self.redacted.iter().map(String::as_str).chain(
            self.values
                .values()
                .filter(|value| value.secret)
                .map(|value| value.value.as_str()),
        ) {
            let marker = BASE64URL_NOPAD.encode(value.as_bytes());
            let _: std::fmt::Result = writeln!(text, "{REDACT}{marker}");
        }
        for (name, variable) in &self.values {
            let value = variable.value.replace('$', "$$");
            let value = serde_json::to_string(&value).map_err(|_| Error::Data)?;
            let _: std::fmt::Result = writeln!(text, "{}={value}", name.0);
        }
        Ok(text)
    }
}

pub(crate) fn apply(
    store: &mut Store,
    machine: &dyn Machine,
    number: Number,
    session: SessionId,
    now: Moment,
    edit: Edit,
) -> Result<(), Error> {
    if !store.managed_app(number)? {
        return Err(Error::Missing);
    }
    let listed =
        stacks::find_which(store, stacks::Which::Numbered(number)).map_err(|_| Error::Missing)?;
    let stack = listed.stack.ok_or(Error::Env)?;
    let name = match &edit {
        Edit::Set(asked) => {
            if asked.value.chars().any(char::is_control) {
                return Err(Error::Value);
            }
            &asked.name
        }
        Edit::Remove(name) => name,
    };
    if stack.settings.version_setting.as_deref() == Some(&name.0) {
        return Err(Error::Version);
    }
    let _lock = lock::change(&stack)?;
    if crate::act::removal_started(&stack, machine) {
        return Err(Error::Removing);
    }
    let dotenv = stack.folder.join(".env");
    let mode = trust::entry(&dotenv).map_err(|_| Error::Env)?;
    if stack.settings.env_file.as_deref() != Some(Path::new(".env"))
        || mode.kind != trust::Kind::File
        || mode.mode & 0o077 != 0
    {
        return Err(Error::Env);
    }
    let original = machine.read(&dotenv).map_err(|_| Error::Env)?;
    let vault = store.vault()?;
    let text = store.change(|change| {
        let by = change.may_edit_app(session, now)?;
        if !change.managed_app(number)? {
            return Err(Error::Missing);
        }
        let mut variables = open(&vault, number, change.app_variables(number)?.as_deref())?;
        let name = variables.edit(edit);
        let packed = Secret::from(serde_json::to_vec(&variables).map_err(|_| Error::Data)?);
        let sealed = vault.seal(place(number), &packed)?;
        let text = variables.dotenv(&original)?;
        change.keep_variables(number, &sealed)?;
        change.record(now, Some(&by), What::AppVariable, &name)?;
        Ok::<_, Error>(text)
    })?;
    machine.replace(&dotenv, &text).map_err(|_| Error::Write)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Settings;

    #[test]
    fn a_replaced_secret_is_still_hidden_in_container_logs() {
        let mut variables = Variables::default();
        let mut dotenv = "VERSION=1\n".to_owned();
        for value in ["little-fox", "small-otter"] {
            variables.edit(Edit::Set(Set {
                name: "MESSAGE".to_owned().try_into().unwrap(),
                value: value.to_owned(),
                secret: true,
            }));
            dotenv = variables.dotenv(&dotenv).unwrap();
        }
        assert_eq!(dotenv.matches(MARK).count(), 1);
        assert!(dotenv.starts_with("VERSION=1\n"));
        let settings = Settings::parse(&dotenv);
        assert_eq!(settings.hide("little-fox small-otter"), "[hidden] [hidden]");
    }
}
