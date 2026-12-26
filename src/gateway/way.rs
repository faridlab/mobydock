//! A network that the gateway is in cannot be made anew: `docker compose up` stops the app, fails on
//! "has active endpoints", and the app stays stopped. So the gateway leaves such a network first, and
//! joins it again once Compose has made it. Nothing here needs the data folder.

use std::collections::BTreeSet;
use std::time::Duration;

use super::docker;
use crate::compose;
use crate::config::Stack;
use crate::lock;
use crate::machine::{Held, Machine};
use crate::probe::{self, message_of};

/// The networks that `up` would take away, from what a dry run says.
fn removed(dry_run: &str) -> BTreeSet<&str> {
    dry_run
        .lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            let what = words.next()?;
            let name = words.next()?;
            let does = words.next()?;
            (what == "Network" && does.starts_with("Remov")).then_some(name)
        })
        .collect()
}

/// The networks of a stack that Compose would make anew.
///
/// # Errors
/// What Docker says, without values of settings.
pub fn in_the_way(stack: &Stack, machine: &dyn Machine) -> Result<BTreeSet<String>, String> {
    let settings = probe::settings(stack, machine)?;
    let dry_run =
        compose::would_up(stack, machine).map_err(|error| message_of(&settings, &error))?;
    Ok(removed(&dry_run).into_iter().map(str::to_owned).collect())
}

/// The networks of a stack that the gateway is in.
///
/// # Errors
/// What Docker says.
pub fn joined_of(stack: &Stack, machine: &dyn Machine) -> Result<Vec<String>, String> {
    let joined = docker::joined(machine);
    if joined.is_empty() {
        return Ok(joined);
    }
    let settings = probe::settings(stack, machine)?;
    let project =
        compose::project(stack, machine).map_err(|error| message_of(&settings, &error))?;
    let its = docker::networks_of(machine, &project.name)?;
    Ok(joined.into_iter().filter(|one| its.contains(one)).collect())
}

/// What making way for an `up` came to.
#[derive(Default)]
pub struct Way {
    /// The networks the gateway left.
    pub left: Vec<String>,
    /// A network it could not leave, while nobody can say whether `up` makes it anew.
    pub stayed: Vec<String>,
    /// Whether the gateway is in a network of this stack, or was until now.
    pub near: bool,
    /// Keeps the gateway from joining a network of this stack. To be kept until the `up`, or the
    /// step, is over; between two steps the gateway may join, so health can be asked by a name.
    pub hold: Option<Held>,
}

/// How long to wait for a gateway that joins a network at this moment.
const JOINING: Duration = Duration::from_secs(10);

/// Leaves the networks that stand in the way of the next `up` of this stack. Where Compose cannot
/// say which those are, it tries to leave all of the stack's, and the gateway joins them again;
/// that never stops a change.
///
/// # Errors
/// When a network that `up` would make anew could not be left, so `up` must not run.
pub fn make(stack: &Stack, machine: &dyn Machine) -> Result<Way, String> {
    // Held before anything is looked at: else the gateway could join after that, and before `up`.
    // Where it cannot be held, a change runs as it does without it: that is rarely a harm, and
    // stopping here could leave the app stopped.
    let hold = machine.hold(&lock::step_file(stack), JOINING);
    let mut way = Way {
        hold: hold.unwrap_or_default(),
        ..Way::default()
    };
    // Without a gateway, or one that is in no network of another, this is one question.
    if docker::joined(machine).is_empty() {
        return Ok(way);
    }
    // Where the stack's networks cannot be told, its Compose file cannot be read, and `up` fails
    // before it stops anything.
    let Ok(joined) = joined_of(stack, machine) else {
        return Ok(way);
    };
    if joined.is_empty() {
        return Ok(way);
    }
    way.near = true;
    let changed = in_the_way(stack, machine);
    for network in joined {
        if changed.as_ref().is_ok_and(|all| !all.contains(&network)) {
            continue;
        }
        match docker::disconnect(machine, &network) {
            Ok(()) => way.left.push(network),
            Err(error) if changed.is_ok() => {
                return Err(format!(
                    "the gateway could not leave the network {network}, which Compose would have to make anew: {error}"
                ));
            }
            Err(error) => way.stayed.push(format!(
                "The gateway could not leave the network {network}: {error}"
            )),
        }
    }
    Ok(way)
}

/// How to repair a stack whose `up` failed on a network that the gateway was in: by then the
/// containers are cut off, and a second `up` fails too.
#[must_use]
pub fn repair(stack: &Stack) -> String {
    format!(
        "If the message says \"has active endpoints\" or \"is not connected to network\", run `docker compose down` and \
         then `docker compose up -d` in {}.",
        stack.folder.display()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_networks_that_would_be_removed_are_read_from_a_dry_run() {
        let dry_run = " Container shop-web-1 Stopping \n Network shop_default Removing \n \
            Network shop_default Removed \n Network shop_default Creating \n\
             DRY-RUN MODE -  Network shop_back  Removing\n Network shop_other Created\n";
        assert_eq!(
            removed(dry_run).into_iter().collect::<Vec<_>>(),
            ["shop_default"]
        );
        assert!(removed(" Container shop-web-1 Running \n").is_empty());
    }
}
