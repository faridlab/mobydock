//! `mobydock status`: how is the stack now? It changes nothing.

use std::collections::BTreeSet;
use std::time::Duration;

use crate::compose::{self, Container};
use crate::config::{BackupConfig, Stack};
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::report::{Finding, Outcome, Report, Service};
use crate::settings::Settings;
use crate::units::Length;

/// Looks at the services, the disk, the application and the last backup.
#[must_use]
pub fn run(stack: &Stack, machine: &dyn Machine) -> Report {
    let mut findings = Vec::new();
    // An unreadable env file is reported once; the messages below then have nothing to hide.
    let settings = probe::settings(stack, machine).unwrap_or_else(|error| {
        findings.push(Finding::new("settings", Outcome::Fail, error));
        Settings::default()
    });

    let mut services = Vec::new();
    let engine = match probe::engine(machine) {
        Ok(engine) => {
            match services_of(stack, machine) {
                Ok(found) if found.is_empty() => {
                    findings.push(Finding::new("services", Outcome::Fail, "none"));
                }
                Ok(found) => services = found,
                Err(error) => findings.push(Finding::new(
                    "services",
                    Outcome::Fail,
                    message_of(&settings, &error),
                )),
            }
            Some(engine)
        }
        Err(error) => {
            findings.push(Finding::new(
                "docker",
                Outcome::Fail,
                message_of(&settings, &error),
            ));
            None
        }
    };

    let least = stack.settings.check.min_free_disk;
    findings.push(probe::disk(stack, machine, engine.as_ref(), least));
    let health = &stack.settings.health;
    if let Some(url) = &health.url {
        findings.push(probe::address(machine, url));
    }
    if let Some(line) = &health.command {
        findings.push(probe::command(machine, &settings, "application", line));
    }
    if health.url.is_none() && health.command.is_none() {
        findings.push(Finding::new(
            "application",
            Outcome::Unknown,
            "no health address or command is set",
        ));
    }
    findings.push(match &stack.settings.backup {
        Some(backup) => last_backup(backup, machine, &settings),
        None => Finding::new("backup", Outcome::Unknown, "no backup command is set"),
    });
    Report::new(
        "status",
        &stack.name,
        &stack.environment,
        services,
        findings,
    )
}

fn services_of(stack: &Stack, machine: &dyn Machine) -> Result<Vec<Service>, String> {
    let project = compose::project(stack, machine)?;
    let containers = compose::containers(stack, machine)?;
    let mut finishing = project.finishing();
    finishing.extend(stack.settings.finishes.iter().map(String::as_str));

    let mut services: Vec<Service> = containers
        .iter()
        .map(|container| {
            let optional = !project.services.contains_key(&container.service);
            describe(container, optional, &finishing)
        })
        .collect();
    for name in project.services.keys() {
        if !containers
            .iter()
            .any(|container| container.service == *name)
        {
            services.push(Service {
                service: name.clone(),
                container: String::new(),
                version: "-".to_owned(),
                state: "not started".to_owned(),
                health: "-".to_owned(),
                since: String::new(),
                outcome: Outcome::Fail,
            });
        }
    }
    services.sort_by(|a, b| (&a.service, &a.container).cmp(&(&b.service, &b.container)));
    Ok(services)
}

/// `optional` is a service of a profile that is off, so Compose does not expect it to run.
fn describe(container: &Container, optional: bool, finishing: &BTreeSet<&str>) -> Service {
    let off = optional && container.state == "exited";
    let finished = container.state == "exited"
        && container.exit_code == 0
        && finishing.contains(container.service.as_str());
    let outcome = match (container.state.as_str(), container.health.as_str()) {
        _ if finished || (off && container.exit_code == 0) => Outcome::Ok,
        _ if off => Outcome::Warn,
        ("running", "healthy") => Outcome::Ok,
        ("running", "") => Outcome::Unknown,
        ("running", "starting") => Outcome::Warn,
        _ => Outcome::Fail,
    };
    let health = match container.health.as_str() {
        _ if finished => "finished",
        _ if off => "optional",
        _ if container.state != "running" => "-",
        "" => "no check",
        health => health,
    };
    Service {
        service: container.service.clone(),
        container: container.name.clone(),
        version: container.version().to_owned(),
        state: container.state.clone(),
        health: health.to_owned(),
        since: container.status.clone(),
        outcome,
    }
}

fn last_backup(backup: &BackupConfig, machine: &dyn Machine, settings: &Settings) -> Finding {
    const LABEL: &str = "backup";
    let fail = |detail: String| Finding::new(LABEL, Outcome::Fail, detail);
    let output = match machine.run(
        "sh",
        &["-c", &backup.last_backup_command],
        Duration::from_secs(60),
    ) {
        Ok(output) => output,
        Err(error) => return fail(error.to_string()),
    };
    if !output.success {
        return fail(format!(
            "the backup command failed: {}",
            message_of(settings, &output.stderr)
        ));
    }
    let Ok(made) = output.stdout.trim().parse::<u64>() else {
        return fail("the backup command must print a time in seconds since 1970".to_owned());
    };
    let Some(age) = machine.now().checked_sub(made) else {
        return fail("the last backup has a time in the future".to_owned());
    };
    let age = Length(Duration::from_secs(age));
    if age > backup.max_age {
        fail(format!(
            "{age} ago; it may be at most {} old",
            backup.max_age
        ))
    } else {
        Finding::new(LABEL, Outcome::Ok, format!("{age} ago"))
    }
}
