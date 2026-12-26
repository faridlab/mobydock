//! `orcargo status`: how is the stack now? It changes nothing.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::Duration;

use crate::compose::{self, Container};
use crate::config::{BackupConfig, Stack};
use crate::gateway;
use crate::history::History;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::report::{Finding, Outcome, Report, Service};
use crate::settings::Settings;
use crate::units::Length;

/// The label of a finding about all services together: they could not be read, or there are none.
pub const SERVICES: &str = "services";

/// What a quick look saw.
#[derive(Debug)]
pub struct Seen {
    /// Whether Docker answered; without it there are no services here.
    pub docker: bool,
    /// The services.
    pub services: Vec<Service>,
    /// The disk, the application and the last update.
    pub findings: Vec<Finding>,
}

/// Looks at the services, the disk, the application, the last backup and the last update.
#[must_use]
pub fn run(stack: &Stack, machine: &dyn Machine) -> Report {
    run_with_names(stack, machine, None)
}

/// The same, with the certificates of the addresses that the gateway of this data folder serves.
#[must_use]
pub fn run_with_names(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Report {
    let mut seen = quick(stack, machine);
    let settings = probe::settings(stack, machine).unwrap_or_default();
    seen.findings.extend(slow(stack, machine, &settings));
    seen.findings
        .extend(gateway::certificates(stack, machine, data));
    Report::new(
        "status",
        &stack.name,
        &stack.environment,
        seen.services,
        seen.findings,
    )
}

/// What can change from one minute to the next.
#[must_use]
pub fn quick(stack: &Stack, machine: &dyn Machine) -> Seen {
    let mut findings = Vec::new();
    // An unreadable env file is reported once; the messages below then have nothing to hide.
    let settings = probe::settings(stack, machine).unwrap_or_else(|error| {
        findings.push(Finding::new("settings", Outcome::Fail, error));
        Settings::default()
    });
    let engine = match probe::engine(machine) {
        Ok(engine) => Some(engine),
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
    // Without Docker there is one problem, not one for every question.
    let services = if engine.is_some() {
        let (services, found) = running(stack, machine, &settings);
        findings.extend(found);
        services
    } else {
        Vec::new()
    };
    findings.extend(last_update(stack, machine));
    Seen {
        docker: engine.is_some(),
        services,
        findings,
    }
}

/// What changes slowly: the last backup and the certificate.
#[must_use]
pub fn slow(stack: &Stack, machine: &dyn Machine, settings: &Settings) -> Vec<Finding> {
    let mut findings = vec![match &stack.settings.backup {
        Some(backup) => last_backup(backup, machine, settings),
        None => Finding::new("backup", Outcome::Unknown, "no backup command is set"),
    }];
    let health = &stack.settings.health;
    let url = health
        .url
        .as_deref()
        .filter(|url| url.starts_with("https://"));
    match &health.certificate {
        Some(certificate) => {
            let address = settings.get(&certificate.address_setting).unwrap_or("");
            findings.push(probe::certificate(machine, address));
        }
        None => findings.extend(url.map(|url| probe::certificate(machine, url))),
    }
    findings
}

/// The services and the application: what must be good before a new version counts as started.
#[must_use]
pub fn running(
    stack: &Stack,
    machine: &dyn Machine,
    settings: &Settings,
) -> (Vec<Service>, Vec<Finding>) {
    let mut findings = Vec::new();
    let services = services_of(stack, machine).unwrap_or_else(|error| {
        findings.push(Finding::new(
            SERVICES,
            Outcome::Fail,
            message_of(settings, &error),
        ));
        Vec::new()
    });
    if services.is_empty() && findings.is_empty() {
        findings.push(Finding::new(SERVICES, Outcome::Fail, "none"));
    }
    let health = &stack.settings.health;
    if let Some(url) = &health.url {
        findings.push(probe::address(machine, url));
    }
    if let Some(line) = &health.command {
        findings.push(probe::command(machine, settings, "application", line));
    }
    if health.url.is_none() && health.command.is_none() {
        findings.push(Finding::new(
            "application",
            Outcome::Unknown,
            "no health address or command is set",
        ));
    }
    (services, findings)
}

/// An update that did not end well is a problem until it is finished or taken back.
fn last_update(stack: &Stack, machine: &dyn Machine) -> Option<Finding> {
    const LABEL: &str = "last update";
    let history = match History::read(stack, machine) {
        Ok(history) => history,
        Err(error) => return Some(Finding::new(LABEL, Outcome::Unknown, error.to_string())),
    };
    let last = history.attempts.last()?;
    Some(Finding::new(
        LABEL,
        if last.settled() {
            Outcome::Ok
        } else {
            Outcome::Fail
        },
        last.sentence(),
    ))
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
                ports: Vec::new(),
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
        ports: container.ports().into_iter().collect(),
        outcome,
    }
}

fn last_backup(backup: &BackupConfig, machine: &dyn Machine, settings: &Settings) -> Finding {
    const LABEL: &str = "backup";
    let age = match backup_time(backup, machine, settings) {
        Ok(made) => machine.now().checked_sub(made),
        Err(error) => return Finding::new(LABEL, Outcome::Fail, error),
    };
    let Some(age) = age else {
        return Finding::new(
            LABEL,
            Outcome::Fail,
            "the last backup has a time in the future",
        );
    };
    let age = Length(Duration::from_secs(age));
    if age > backup.max_age {
        let detail = format!("{age} ago; it may be at most {} old", backup.max_age);
        Finding::new(LABEL, Outcome::Fail, detail)
    } else {
        Finding::new(LABEL, Outcome::Ok, format!("{age} ago"))
    }
}

/// When the last backup was made, in seconds since 1970.
///
/// # Errors
/// Why the time is not known.
pub fn backup_time(
    backup: &BackupConfig,
    machine: &dyn Machine,
    settings: &Settings,
) -> Result<u64, String> {
    let output = machine
        .run(
            "sh",
            &["-c", &backup.last_backup_command],
            Duration::from_mins(1),
        )
        .map_err(|error| error.to_string())?;
    if !output.success {
        return Err(format!(
            "the backup command failed: {}",
            message_of(settings, &output.stderr)
        ));
    }
    output
        .stdout
        .trim()
        .parse()
        .map_err(|_| "the backup command must print a time in seconds since 1970".to_owned())
}
