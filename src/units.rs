//! Sizes and lengths of time as people write them in the settings file.

use std::time::Duration;

use serde::{Deserialize, Deserializer};
use thiserror::Error;

/// A size or length of time that cannot be read.
#[derive(Debug, Error, PartialEq, Eq)]
#[error("`{text}` is not a valid {kind}; write it like {example}")]
pub struct UnitError {
    text: String,
    kind: &'static str,
    example: &'static str,
}

fn parse(text: &str, units: &[(&str, u64)]) -> Option<u64> {
    let text = text.trim();
    let split = text.find(|c: char| !c.is_ascii_digit())?;
    let (number, unit) = text.split_at(split);
    let factor = units
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case(unit.trim()))?
        .1;
    number.parse::<u64>().ok()?.checked_mul(factor)
}

const SIZE_UNITS: [(&str, u64); 3] = [
    ("MB", 1_000_000),
    ("GB", 1_000_000_000),
    ("TB", 1_000_000_000_000),
];

const TIME_UNITS: [(&str, u64); 4] = [("s", 1), ("m", 60), ("h", 3_600), ("d", 86_400)];

/// A number of bytes, written like `500MB` or `10GB` (1 GB is 1,000,000,000 bytes).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Bytes(pub u64);

impl std::str::FromStr for Bytes {
    type Err = UnitError;

    fn from_str(text: &str) -> Result<Self, UnitError> {
        parse(text, &SIZE_UNITS).map(Self).ok_or_else(|| UnitError {
            text: text.to_owned(),
            kind: "size",
            example: "500MB or 10GB",
        })
    }
}

impl std::fmt::Display for Bytes {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let tenths = self.0 / 100_000_000;
        if tenths >= 10 {
            write!(f, "{}.{} GB", tenths / 10, tenths % 10)
        } else {
            write!(f, "{} MB", self.0 / 1_000_000)
        }
    }
}

impl<'de> Deserialize<'de> for Bytes {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}

/// A length of time, written like `90s`, `30m`, `26h` or `7d`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Length(pub Duration);

impl std::str::FromStr for Length {
    type Err = UnitError;

    fn from_str(text: &str) -> Result<Self, UnitError> {
        parse(text, &TIME_UNITS)
            .map(|seconds| Self(Duration::from_secs(seconds)))
            .ok_or_else(|| UnitError {
                text: text.to_owned(),
                kind: "length of time",
                example: "90s, 30m, 26h or 7d",
            })
    }
}

impl std::fmt::Display for Length {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let seconds = self.0.as_secs();
        let (number, unit) = match seconds {
            0..=119 => (seconds, "seconds"),
            120..=7_199 => (seconds / 60, "minutes"),
            7_200..=172_799 => (seconds / 3_600, "hours"),
            _ => (seconds / 86_400, "days"),
        };
        write!(f, "{number} {unit}")
    }
}

impl<'de> Deserialize<'de> for Length {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_sizes_and_times() {
        assert_eq!("10GB".parse(), Ok(Bytes(10_000_000_000)));
        assert_eq!("500 mb".parse(), Ok(Bytes(500_000_000)));
        assert_eq!("26h".parse(), Ok(Length(Duration::from_hours(26))));
    }

    #[test]
    fn the_schema_knows_the_same_units() {
        let schema: serde_json::Value = serde_json::from_str(crate::config::SCHEMA).unwrap();
        let pattern = |units: &[(&str, u64)]| {
            let either = |c: char| ['[', c.to_ascii_uppercase(), c.to_ascii_lowercase(), ']'];
            let units: Vec<String> = units
                .iter()
                .map(|(name, _)| name.chars().flat_map(either).collect())
                .collect();
            format!(r"^\s*[0-9]+\s*({})\s*$", units.join("|"))
        };
        assert_eq!(
            schema["definitions"]["size"]["pattern"],
            pattern(&SIZE_UNITS)
        );
        assert_eq!(
            schema["definitions"]["length"]["pattern"],
            pattern(&TIME_UNITS)
        );
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        for text in [
            "",
            "10",
            "GB",
            "-1GB",
            "10XB",
            "99999999999999999999GB",
            "18446744073709551615TB",
        ] {
            assert!(text.parse::<Bytes>().is_err(), "{text}");
        }
        assert!("1w".parse::<Length>().is_err());
    }

    #[test]
    fn shows_sizes_and_times() {
        assert_eq!(Bytes(12_340_000_000).to_string(), "12.3 GB");
        assert_eq!(Bytes(512_000_000).to_string(), "512 MB");
        assert_eq!(Length(Duration::from_hours(2)).to_string(), "2 hours");
    }
}
