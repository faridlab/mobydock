//! `orcargo config`: is the settings file itself right? It needs no Docker and no env file.

use std::path::Path;

use crate::config::{self, ConfigError};
use crate::report::{Finding, Outcome, Report};

const FILE: &str = "file";

/// Looks at the text of a settings file: every environment in it, or only the one asked for.
///
/// What is wrong with the file is a finding of the report, not an error.
///
/// # Errors
/// When the environment asked for is not in the file, so there is nothing to look at.
pub fn run(path: &Path, text: &str, asked: Option<&str>) -> Result<Report, ConfigError> {
    let report = |name: &str, findings| {
        let environment = asked.unwrap_or_default();
        Report::new("config", name, environment, Vec::new(), findings)
    };
    let settings = match config::parse(text, path) {
        Ok(settings) => settings,
        Err(error) => {
            let finding = Finding::new(FILE, Outcome::Fail, message(&error));
            return Ok(report("", vec![finding]));
        }
    };
    let names: Vec<&str> = settings.environments().map(|(name, _)| name).collect();
    if let Some(asked) = asked {
        if !names.contains(&asked) {
            return Err(ConfigError::UnknownEnvironment {
                asked: asked.to_owned(),
                known: names.join(", "),
            });
        }
    }
    let mut findings = vec![if names.is_empty() {
        let detail = format!("{} names no environment", path.display());
        Finding::new(FILE, Outcome::Fail, detail)
    } else {
        Finding::new(FILE, Outcome::Ok, path.display().to_string())
    }];
    findings.extend(
        settings
            .environments()
            .filter(|(name, _)| asked.is_none_or(|asked| asked == *name))
            .map(|(name, environment)| match environment.verify(name) {
                Ok(()) => Finding::new(name, Outcome::Ok, "valid"),
                Err(error) => Finding::new(name, Outcome::Fail, error.to_string()),
            }),
    );
    Ok(report(&settings.name, findings))
}

/// The message on one line, with the line and column. The piece of the file that other commands show
/// around a mistake is left out, so that a program can read the answer.
fn message(error: &ConfigError) -> String {
    match error {
        ConfigError::Parse { path, source } => {
            format!(
                "{} is not valid: {}",
                path.display(),
                source.without_snippet()
            )
        }
        other => other.to_string(),
    }
}
