//! Starting and stopping what a stack already has. Going to another version is the work of `update`.

mod removal;

pub(crate) use removal::{removal_started, remove, removed};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::compose;
use crate::config::Stack;
use crate::gateway::way;
use crate::history::{History, HistoryError};
use crate::machine::{Held, Machine};
use crate::probe::{self, message_of};
use crate::update::Person;

/// What to do. A name is a container of the stack, or a service that has none yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    /// Start one.
    Start {
        /// Which one.
        name: String,
    },
    /// Stop one.
    Stop {
        /// Which one.
        name: String,
    },
    /// Stop one and start it again.
    Restart {
        /// Which one.
        name: String,
    },
    /// Bring everything to what the Compose file says.
    StartAll,
    /// Stop everything. Containers and data stay.
    StopAll,
}

/// Why it was not done.
#[derive(Debug, Error)]
pub enum ActError {
    /// An app was removed or the removal is in progress.
    #[error("this app has entered removal")]
    Removing,
    /// The version that would start may not fit the database.
    #[error("{0}. Starting it now could run a version that does not fit the database: finish the update, or go back")]
    Unfinished(String),
    /// Not a part of this stack.
    #[error("this stack has no `{0}` to do that with")]
    Unknown(String),
    /// The history cannot be read.
    #[error(transparent)]
    History(#[from] HistoryError),
    /// The env file cannot be read, so its values cannot be hidden.
    #[error("{0}")]
    Settings(String),
    /// Docker said no.
    #[error("Docker could not do it: {0}")]
    Docker(String),
}

/// Has the gateway leave a network that Compose is about to make anew. Gives what to add to a
/// failure of the `up` that follows, and what keeps the gateway out until that is over.
fn make_way(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
) -> Result<(String, Option<Held>), ActError> {
    let way = way::make(stack, machine).map_err(ActError::Docker)?;
    for network in way.left {
        person.show(&format!(
            "The gateway left the network {network}, which Compose may have to make anew."
        ));
    }
    for line in way.stayed {
        person.show(&line);
    }
    let repair = if way.near {
        format!("\n{}", way::repair(stack))
    } else {
        String::new()
    };
    Ok((repair, way.hold))
}

/// Does it, and shows the command.
///
/// # Errors
/// Why it was not done.
pub fn run(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
    action: &Action,
) -> Result<(), ActError> {
    if removal_started(stack, machine) {
        return Err(ActError::Removing);
    }
    let settings = probe::settings(stack, machine).map_err(ActError::Settings)?;
    let docker = |error: String| ActError::Docker(message_of(&settings, &error));
    if !matches!(action, Action::Stop { .. } | Action::StopAll) {
        let history = History::read(stack, machine)?;
        if let Some(open) = history.attempts.last().filter(|last| !last.settled()) {
            return Err(ActError::Unfinished(open.sentence()));
        }
    }
    let (verb, name) = match action {
        Action::StartAll => {
            let (repair, _hold) = make_way(stack, machine, person)?;
            person.show("> docker compose up -d");
            return compose::up(stack, machine)
                .map_err(|error| ActError::Docker(message_of(&settings, &error) + &repair));
        }
        Action::StopAll => {
            person.show("> docker compose stop");
            return compose::stop(stack, machine).map_err(docker);
        }
        Action::Start { name } => ("start", name),
        Action::Stop { name } => ("stop", name),
        Action::Restart { name } => ("restart", name),
    };
    // Only names Docker gave are passed on, so a request cannot reach a container of another stack.
    let containers = compose::containers(stack, machine).map_err(docker)?;
    if containers.iter().any(|container| container.name == *name) {
        person.show(&format!("> docker {verb} {name}"));
        return compose::control(machine, verb, name).map_err(docker);
    }
    let project = compose::project(stack, machine).map_err(docker)?;
    if verb == "start" && project.services.contains_key(name) {
        let (repair, _hold) = make_way(stack, machine, person)?;
        person.show(&format!("> docker compose up -d {name}"));
        return compose::up_one(stack, machine, name)
            .map_err(|error| ActError::Docker(message_of(&settings, &error) + &repair));
    }
    Err(ActError::Unknown(name.clone()))
}
