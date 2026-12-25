//! A network that the gateway is in cannot be made anew: `docker compose up` stops the app, fails on
//! "has active endpoints", and the app stays stopped. So the gateway leaves such a network first, and
//! joins it again once Compose has made it. Nothing here needs the data folder.

use std::collections::BTreeSet;

use super::docker;
use crate::compose;
use crate::config::Stack;
use crate::machine::Machine;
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

/// Leaves the networks that stand in the way of the next `up` of this stack. Where that cannot be
/// told, all of the stack's are left: the gateway joins them again. Gives the networks it left.
///
/// # Errors
/// When a network could not be left, so `up` must not run.
pub fn make(stack: &Stack, machine: &dyn Machine) -> Result<Vec<String>, String> {
    // Without a gateway, or one that is in no network of another, this is one question.
    if docker::joined(machine).is_empty() {
        return Ok(Vec::new());
    }
    // Where the stack's networks cannot be told, its Compose file cannot be read, and `up` fails
    // before it stops anything.
    let Ok(joined) = joined_of(stack, machine) else {
        return Ok(Vec::new());
    };
    if joined.is_empty() {
        return Ok(joined);
    }
    let changed = in_the_way(stack, machine);
    let leave: Vec<String> = joined
        .into_iter()
        .filter(|network| {
            changed
                .as_ref()
                .map_or(true, |changed| changed.contains(network))
        })
        .collect();
    for network in &leave {
        docker::disconnect(machine, network).map_err(|error| {
            format!("the gateway could not leave the network {network}, which Compose would have to make anew: {error}")
        })?;
    }
    Ok(leave)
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
