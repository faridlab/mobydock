//! What a command found, for people and for programs.

use std::fmt::Write as _;

use serde::Serialize;

use crate::text::ProgramText;

/// How one thing stands. The order is from best to worst.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    /// Looked at, and good.
    Ok,
    /// Could not be looked at. Never the same as good.
    Unknown,
    /// Works, but deserves attention.
    Warn,
    /// Must be fixed.
    Fail,
}

impl Outcome {
    fn mark(self) -> &'static str {
        match self {
            Self::Ok => "ok  ",
            Self::Unknown => "?   ",
            Self::Warn => "warn",
            Self::Fail => "FAIL",
        }
    }
}

/// One thing that was looked at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Finding {
    /// What was looked at.
    pub label: String,
    /// How it stands.
    pub outcome: Outcome,
    /// What was seen, or what to do.
    pub detail: ProgramText,
}

impl Finding {
    /// A new finding.
    pub fn new(label: impl Into<String>, outcome: Outcome, detail: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            outcome,
            detail: detail.into().into(),
        }
    }
}

/// One container of a service, or a service without one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Service {
    /// The name in the Compose file.
    pub service: String,
    /// The container, empty when there is none.
    pub container: String,
    /// The version part of the image.
    pub version: String,
    /// What Docker says: `running`, `exited` and so on.
    pub state: String,
    /// `healthy`, `unhealthy`, `starting`, or `no check`.
    pub health: String,
    /// How long it has been so, in Docker's words.
    pub since: String,
    /// The ports of the machine it holds.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ports: Vec<u16>,
    /// How it stands.
    pub outcome: Outcome,
}

/// The result of a command.
#[derive(Debug, Serialize)]
pub struct Report {
    /// The version of this format; it changes when a field changes its meaning or goes away.
    pub format: u32,
    /// The command.
    pub command: &'static str,
    /// The name of the stack.
    pub name: String,
    /// The name of the environment.
    pub environment: String,
    /// The worst of everything below.
    pub outcome: Outcome,
    /// The services; only `status` fills it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub services: Vec<Service>,
    /// Everything else.
    pub findings: Vec<Finding>,
}

impl Report {
    /// A report whose outcome is the worst one in it.
    #[must_use]
    pub fn new(
        command: &'static str,
        name: &str,
        environment: &str,
        services: Vec<Service>,
        findings: Vec<Finding>,
    ) -> Self {
        let outcome = services
            .iter()
            .map(|service| service.outcome)
            .chain(findings.iter().map(|finding| finding.outcome))
            .max()
            .unwrap_or(Outcome::Unknown);
        Self {
            format: 1,
            command,
            name: name.to_owned(),
            environment: environment.to_owned(),
            outcome,
            services,
            findings,
        }
    }

    /// The report as text for a terminal.
    #[must_use]
    pub fn text(&self) -> String {
        let mut rows: Vec<Vec<&str>> = Vec::new();
        for service in &self.services {
            let name = if service.container.is_empty() {
                &service.service
            } else {
                &service.container
            };
            rows.push(vec![
                service.outcome.mark(),
                name,
                &service.version,
                &service.state,
                &service.health,
                &service.since,
            ]);
        }
        // `config` has no name when the file cannot be read, and no environment when it looks at all.
        let title = format!("{}  {}", self.name, self.environment);
        let title = title.trim();
        let mut text = String::new();
        if !title.is_empty() {
            text = format!("{title}\n\n");
        }
        text.push_str(&table(&rows));
        if !rows.is_empty() {
            text.push('\n');
        }
        let rows: Vec<Vec<&str>> = self
            .findings
            .iter()
            .map(|finding| vec![finding.outcome.mark(), &finding.label, &finding.detail])
            .collect();
        text.push_str(&table(&rows));
        text.push('\n');
        text.push_str(&self.summary());
        text.push('\n');
        text
    }

    fn summary(&self) -> String {
        let count = |outcome| {
            self.services
                .iter()
                .filter(|s| s.outcome == outcome)
                .count()
                + self
                    .findings
                    .iter()
                    .filter(|f| f.outcome == outcome)
                    .count()
        };
        let mut parts = Vec::new();
        for (outcome, words) in [
            (Outcome::Fail, "to fix"),
            (Outcome::Warn, "to look at"),
            (Outcome::Unknown, "not checked"),
        ] {
            let number = count(outcome);
            if number > 0 {
                parts.push(format!("{number} {words}"));
            }
        }
        if parts.is_empty() {
            "Everything is good.".to_owned()
        } else {
            format!("{}.", parts.join(", "))
        }
    }
}

/// Lines the columns up; the last column keeps its own width.
fn table(rows: &[Vec<&str>]) -> String {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(0);
    let widths: Vec<usize> = (0..columns)
        .map(|column| {
            rows.iter()
                .filter_map(|row| row.get(column))
                .map(|cell| cell.chars().count())
                .max()
                .unwrap_or(0)
        })
        .collect();
    let mut text = String::new();
    for row in rows {
        let mut line = String::from("  ");
        for (cell, width) in row.iter().zip(&widths) {
            // Writing to a String cannot fail.
            let _: std::fmt::Result = write!(line, "{cell:<width$}  ");
        }
        text.push_str(line.trim_end());
        text.push('\n');
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_worst_finding_decides() {
        let report = |outcomes: &[Outcome]| {
            let findings = outcomes
                .iter()
                .map(|outcome| Finding::new("x", *outcome, ""))
                .collect();
            Report::new("check", "shop", "dev", Vec::new(), findings).outcome
        };
        assert_eq!(report(&[Outcome::Ok, Outcome::Unknown]), Outcome::Unknown);
        assert_eq!(report(&[Outcome::Fail, Outcome::Warn]), Outcome::Fail);
        assert_eq!(report(&[]), Outcome::Unknown);
    }

    #[test]
    fn what_was_not_checked_is_said() {
        let findings = vec![
            Finding::new("disk", Outcome::Ok, "41% used"),
            Finding::new("backup", Outcome::Unknown, "not set up"),
        ];
        let text = Report::new("status", "shop", "dev", Vec::new(), findings).text();
        assert!(text.contains("  ok    disk    41% used\n"), "{text}");
        assert!(text.ends_with("1 not checked.\n"), "{text}");
    }
}
