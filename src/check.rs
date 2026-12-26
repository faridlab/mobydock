//! `orcargo check`: is this machine ready for the stack? It changes nothing.

use crate::compose::{self, Container, Port, Project};
use std::path::Path;

use crate::config::Stack;
use crate::gateway;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::report::{Finding, Outcome, Report};
use crate::settings::Settings;
use crate::units::Bytes;

/// As [`run`], and what the addresses of the stack need. `data` is the data folder, where the
/// gateway says who holds each name. These findings stop no update.
#[must_use]
pub fn run_with_names(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Report {
    let mut report = run(stack, machine);
    let mut names = gateway::findings(stack, machine, data);
    names.extend(gateway::running(stack, machine, data));
    names.extend(gateway::authorities(stack, machine, data));
    names.extend(gateway::certificates(stack, machine, data));
    let worst = names.iter().map(|finding| finding.outcome).max();
    report.outcome = worst.map_or(report.outcome, |worst| worst.max(report.outcome));
    report.findings.extend(names);
    report
}

/// Looks at everything the stack needs.
#[must_use]
pub fn run(stack: &Stack, machine: &dyn Machine) -> Report {
    let mut findings = Vec::new();
    let settings = match probe::settings(stack, machine) {
        Ok(settings) => {
            findings.extend(compare(stack, machine, &settings));
            settings
        }
        Err(error) => {
            findings.push(Finding::new("settings", Outcome::Fail, error));
            Settings::default()
        }
    };

    let engine = match probe::engine(machine) {
        Ok(engine) => {
            findings.push(Finding::new(
                "docker",
                Outcome::Ok,
                format!("version {}", engine.version),
            ));
            findings.push(memory(engine.memory, stack.settings.check.min_memory));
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

    match compose::project(stack, machine) {
        Ok(project) => {
            let number = project.services.len();
            findings.push(Finding::new(
                "compose file",
                Outcome::Ok,
                format!("valid, {number} services"),
            ));
            findings.extend(match compose::containers(stack, machine) {
                Ok(containers) => ports(&project, &containers, machine),
                Err(error) => vec![Finding::new(
                    "ports",
                    Outcome::Unknown,
                    message_of(&settings, &error),
                )],
            });
        }
        Err(error) => findings.push(Finding::new(
            "compose file",
            Outcome::Fail,
            message_of(&settings, &error),
        )),
    }

    for line in &stack.settings.check.commands {
        findings.push(probe::command(machine, &settings, line, line));
    }
    Report::new(
        "check",
        &stack.name,
        &stack.environment,
        Vec::new(),
        findings,
    )
}

fn memory(memory: Bytes, least: Option<Bytes>) -> Finding {
    match least {
        Some(least) if memory < least => Finding::new(
            "memory",
            Outcome::Fail,
            format!("{memory}; at least {least} is needed"),
        ),
        _ => Finding::new("memory", Outcome::Ok, memory.to_string()),
    }
}

/// The settings against the example. Only names are shown.
pub(crate) fn compare(stack: &Stack, machine: &dyn Machine, settings: &Settings) -> Vec<Finding> {
    const LABEL: &str = "settings";
    let Some(path) = &stack.settings.check.settings_example else {
        return Vec::new();
    };
    let example = match machine.read(&stack.path(path)) {
        Ok(text) => Settings::parse(&text),
        Err(error) => {
            let detail = format!("cannot read {}: {error}", path.display());
            return vec![Finding::new(LABEL, Outcome::Unknown, detail)];
        }
    };
    let difference = settings.compare(&example);
    let findings: Vec<Finding> = [
        (
            difference.placeholder,
            Outcome::Fail,
            "still to be filled in",
        ),
        (
            difference.missing,
            Outcome::Warn,
            "in the example, missing here",
        ),
        (
            difference.empty,
            Outcome::Warn,
            "empty here, filled in the example",
        ),
    ]
    .into_iter()
    .filter(|(names, _, _)| !names.is_empty())
    .map(|(names, outcome, words)| {
        Finding::new(LABEL, outcome, format!("{words}: {}", names.join(", ")))
    })
    .collect();
    if findings.is_empty() {
        let detail = format!("complete against {}", path.display());
        vec![Finding::new(LABEL, Outcome::Ok, detail)]
    } else {
        findings
    }
}

/// Every port the stack opens must be free, or already held by the stack itself.
fn ports(project: &Project, containers: &[Container], machine: &dyn Machine) -> Vec<Finding> {
    let mut findings: Vec<Finding> = Vec::new();
    for (service, port) in project
        .services
        .iter()
        .flat_map(|(name, service)| service.ports.iter().map(move |port| (name, port)))
    {
        let Some(published) = port.published.as_deref().filter(|text| !text.is_empty()) else {
            continue;
        };
        let finding = match published.parse::<u16>() {
            Ok(number) if port.protocol != "udp" => {
                one_port(service, number, port, containers, machine)
            }
            _ => Finding::new(
                format!("port {published}"),
                Outcome::Unknown,
                format!("for {service}: ranges and udp ports are not checked"),
            ),
        };
        // The same port on two addresses of the machine is one line.
        if !findings.contains(&finding) {
            findings.push(finding);
        }
    }
    findings
}

fn one_port(
    service: &str,
    number: u16,
    port: &Port,
    containers: &[Container],
    machine: &dyn Machine,
) -> Finding {
    let label = format!("port {number}");
    let host = match port.host_ip.as_deref() {
        None | Some("" | "0.0.0.0" | "::") => "127.0.0.1",
        Some(host) => host,
    };
    if containers
        .iter()
        .any(|container| container.publishes(number))
    {
        Finding::new(
            label,
            Outcome::Ok,
            format!("used by this stack, for {service}"),
        )
    } else if machine.port_in_use(host, number) {
        Finding::new(
            label,
            Outcome::Fail,
            format!("needed by {service}, but another program uses it"),
        )
    } else {
        Finding::new(label, Outcome::Ok, format!("free for {service}"))
    }
}
