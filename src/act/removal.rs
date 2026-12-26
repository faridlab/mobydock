//! Backup-first removal for a managed app. The caller holds the stack change lock.

use std::path::PathBuf;

use thiserror::Error;

use crate::backup::{self, BackupError};
use crate::config::Stack;
use crate::history;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::update::Person;
use crate::{compose, settings::Settings};

#[derive(Debug, Error)]
pub(crate) enum Error {
    #[error("the app name no longer matches the removal request")]
    Name,
    #[error("the final backup could not be made: {0}")]
    Backup(#[from] BackupError),
    #[error("Docker could not remove the app: {0}")]
    Docker(String),
    #[error("cannot record app removal: {0}")]
    Record(std::io::Error),
    #[error("{0}")]
    Settings(String),
}

fn pending(stack: &Stack) -> PathBuf {
    history::folder(stack).join("removal-started")
}

fn done(stack: &Stack) -> PathBuf {
    history::folder(stack).join("removed")
}

pub(crate) fn removal_started(stack: &Stack, machine: &dyn Machine) -> bool {
    machine.exists(&pending(stack))
}

pub(crate) fn removed(stack: &Stack, machine: &dyn Machine) -> bool {
    machine.exists(&done(stack))
}

pub(crate) fn remove(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
    name: &str,
) -> Result<(), Error> {
    if stack.name != name {
        return Err(Error::Name);
    }
    if removed(stack, machine) {
        return Ok(());
    }
    let settings = probe::settings(stack, machine).map_err(Error::Settings)?;
    if !removal_started(stack, machine) {
        let _owned = owned(stack, machine, &settings)?;
        person.show("Making the final backup.");
        let backup_time = backup::under_lock(stack, machine, person.asker(), true)?;
        machine
            .create(&pending(stack), &backup_time.to_string())
            .map_err(Error::Record)?;
    }
    let ids = owned(stack, machine, &settings)?;
    for id in &ids {
        compose::control(machine, "stop", id)
            .map_err(|error| Error::Docker(message_of(&settings, &error)))?;
    }
    for id in &ids {
        compose::control(machine, "rm", id)
            .map_err(|error| Error::Docker(message_of(&settings, &error)))?;
    }
    machine
        .create(&done(stack), &machine.now().to_string())
        .map_err(Error::Record)?;
    person.show("Containers removed. The app files, backups and volumes are retained.");
    Ok(())
}

fn owned(stack: &Stack, machine: &dyn Machine, settings: &Settings) -> Result<Vec<String>, Error> {
    compose::owned_container_ids(stack, machine)
        .map_err(|error| Error::Docker(message_of(settings, &error)))
}
