//! The plain file that the gateway leaves in the data folder: who holds each name, so that `check`
//! works without the database, and what Caddy refused.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::name::Name;
use crate::machine::Machine;

/// The name of the file in the data folder.
pub const FILE: &str = "gateway.json";

/// Who holds one name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Holder {
    /// The name.
    pub name: Name,
    /// The name of the stack.
    pub stack: String,
    /// Its environment.
    pub environment: String,
    /// Its folder.
    pub folder: PathBuf,
}

/// A configuration that Caddy did not take.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Refused {
    /// The full number of the container it was given to.
    pub container: String,
    /// What was given.
    pub config: String,
    /// What Caddy said.
    pub message: String,
    /// When, in seconds since 1970.
    pub at: u64,
}

/// The whole file.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    /// Whether `gateway install` made a gateway that was not removed again.
    pub installed: bool,
    /// Its port on this machine.
    pub port: u16,
    /// Who holds each name.
    pub names: Vec<Holder>,
    /// What it refused last, until it takes a configuration again.
    pub refused: Option<Refused>,
}

/// The file; the empty state when there is none.
///
/// # Errors
/// A sentence that says why it cannot be read.
pub fn read(machine: &dyn Machine, data: &Path) -> Result<State, String> {
    let path = data.join(FILE);
    let text = match machine.read(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(State::default()),
        Err(error) => return Err(format!("cannot read {}: {error}", path.display())),
    };
    serde_json::from_str(&text).map_err(|error| format!("cannot use {}: {error}", path.display()))
}

/// Writes the file in one move; only its owner can read it.
///
/// # Errors
/// A sentence that says why it cannot be written.
pub fn write(machine: &dyn Machine, data: &Path, state: &State) -> Result<(), String> {
    let path = data.join(FILE);
    let failed = |error: std::io::Error| format!("cannot write {}: {error}", path.display());
    let text = serde_json::to_string(state).map_err(|error| failed(error.into()))?;
    if !machine.exists(&path) {
        // `append` makes a file that only its owner can read; `replace` keeps those rights.
        machine.append(&path, "{}").map_err(failed)?;
    }
    machine.replace(&path, &text).map_err(failed)
}
