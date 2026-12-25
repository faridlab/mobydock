//! The version of a stack, and its place in the env file.

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::settings::Settings;

/// Why a version cannot be used or found.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum VersionError {
    /// Not the form of an image tag.
    #[error("`{0}` is not a version; use letters, digits, dots, dashes and underscores")]
    Form(String),
    /// The setting is not in the env file.
    #[error("the env file has no `{0}`")]
    Missing(String),
    /// The setting holds something else.
    #[error("`{0}` must hold a version, or an image with its version, and no digest")]
    Value(String),
    /// The setting is there more than once or in a form that cannot be changed safely.
    #[error("`{0}` must be on one line of its own in the env file, once")]
    Place(String),
}

/// A version, in the form of an image tag. It is safe to put in a file or a command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Version(String);

impl std::fmt::Display for Version {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::str::FromStr for Version {
    type Err = VersionError;

    fn from_str(text: &str) -> Result<Self, VersionError> {
        let first = text.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_');
        let rest = text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'));
        if first && rest && text.len() <= 128 {
            Ok(Self(text.to_owned()))
        } else {
            Err(VersionError::Form(text.to_owned()))
        }
    }
}

impl TryFrom<String> for Version {
    type Error = VersionError;

    fn try_from(text: String) -> Result<Self, VersionError> {
        text.parse()
    }
}

/// Splits `registry:5000/shop:1.4.0` before its version; a value without an image is all version.
fn split(value: &str) -> Option<(&str, &str)> {
    if value.contains('@') {
        return None;
    }
    let name = value.rfind('/').map_or(0, |slash| slash + 1);
    match value.get(name..)?.find(':') {
        Some(colon) => value.split_at_checked(name + colon + 1),
        None if name == 0 => Some(("", value)),
        None => None,
    }
}

/// The version the env file names.
///
/// # Errors
/// When the setting is missing or holds something else.
pub fn current(settings: &Settings, name: &str) -> Result<Version, VersionError> {
    let value = settings
        .get(name)
        .ok_or_else(|| VersionError::Missing(name.to_owned()))?;
    split(value)
        .and_then(|(_, version)| version.parse().ok())
        .ok_or_else(|| VersionError::Value(name.to_owned()))
}

/// The text of the env file with another version. Nothing else in it changes.
///
/// # Errors
/// When the setting is missing, holds something else, or is there more than once.
pub fn with(text: &str, name: &str, version: &Version) -> Result<String, VersionError> {
    let old = current(&Settings::parse(text), name)?.0;
    let mut places = 0;
    let mut new = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let start = line.trim_start();
        let start = start.strip_prefix("export ").unwrap_or(start);
        let ours = start
            .split_once('=')
            .is_some_and(|(found, _)| found.trim_end() == name);
        if !ours {
            new.push_str(line);
            continue;
        }
        places += 1;
        let value = line.find('=').map_or(line.len(), |equals| equals + 1);
        let (before, value) = line.split_at(value);
        // The version is the end of the value; a comment after it can hold the same text.
        let end = value.find(" #").unwrap_or(value.len());
        let (value, comment) = value.split_at(end);
        let place = value
            .rfind(old.as_str())
            .ok_or_else(|| VersionError::Place(name.to_owned()))?;
        new.push_str(before);
        new.push_str(value.get(..place).unwrap_or_default());
        new.push_str(&version.0);
        new.push_str(value.get(place + old.len()..).unwrap_or_default());
        new.push_str(comment);
    }
    // Read it back: the file must now say the new version, whatever its form was.
    if places == 1 && current(&Settings::parse(&new), name).as_ref() == Ok(version) {
        Ok(new)
    } else {
        Err(VersionError::Place(name.to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version(text: &str) -> Version {
        text.parse().unwrap()
    }

    #[test]
    fn refuses_what_could_harm_a_file_or_a_command() {
        for text in [
            "",
            "1.0 2",
            "1.0;rm",
            "$(x)",
            "a/b",
            "1:2",
            "-x",
            ".x",
            "1\n2",
            &"1".repeat(129),
        ] {
            assert!(text.parse::<Version>().is_err(), "{text}");
        }
        assert!(serde_json::from_str::<Version>("\"1;rm\"").is_err());
    }

    #[test]
    fn changes_the_version_and_nothing_else() {
        for (old, new) in [
            ("I=reg:5000/a/shop:1.4.0", "I=reg:5000/a/shop:1.5.0"),
            ("I=shop1.4.0:1.4.0\n", "I=shop1.4.0:1.5.0\n"),
            (
                "I=\"shop:1.4.0\" # was 1.4.0\r\n",
                "I=\"shop:1.5.0\" # was 1.4.0\r\n",
            ),
            ("export I = 1.4.0", "export I = 1.5.0"),
            (
                "# I=shop:1.4.0\nA=1.4.0\nI=shop:1.4.0\nB=2",
                "# I=shop:1.4.0\nA=1.4.0\nI=shop:1.5.0\nB=2",
            ),
        ] {
            assert_eq!(with(old, "I", &version("1.5.0")).unwrap(), new);
        }
    }

    #[test]
    fn refuses_a_setting_it_cannot_change_safely() {
        for text in [
            "",
            "J=1",
            "I=",
            "I=a/shop",
            "I=shop:1@sha256:ab",
            "I=shop:${V}",
            "I=1.0\nI=1.1",
        ] {
            assert!(with(text, "I", &version("2")).is_err(), "{text}");
        }
    }
}
