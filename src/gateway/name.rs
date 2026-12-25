//! A name under which visitors reach a stack, such as `shop.localhost`. A value of [`Name`] has been
//! checked: it can go into a configuration or a message as it is.

use std::fmt;
use std::net::IpAddr;

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// The longest a name can be, and the longest one part of it, as DNS has it.
const LONGEST: usize = 253;
const LONGEST_PART: usize = 63;
/// Kept for the panel itself.
const KEPT: &str = "orcargo.localhost";

/// Why a text is not a name an address can have.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum NameError {
    /// Nothing, or too much.
    #[error("a name has 1 to 253 characters")]
    Length,
    /// `*` stands for many names.
    #[error("`{0}`: a name with `*` is not supported")]
    Wildcard(String),
    /// Upper case.
    #[error("`{0}`: write a name in lower case")]
    Upper(String),
    /// A number address.
    #[error("`{0}` is a number address; an address needs a name")]
    Number(String),
    /// Something else than letters, digits and `-` in its parts.
    #[error(
        "`{0}` is not a name: its parts, between dots, have the letters a to z, digits and `-`, 1 to 63 of them, and \
         do not start or end with `-`. Other letters are written as `xn--`"
    )]
    Characters(String),
    /// The machine itself.
    #[error("`localhost` itself cannot be an address; choose one such as `shop.localhost`")]
    Localhost,
    /// Ours.
    #[error("`{KEPT}` is kept for Orcargo itself")]
    Kept,
    /// A name the whole internet could reach.
    #[error("`{0}` does not end in `.localhost`: public names come later")]
    Public(String),
}

/// A name for this machine: lower case, ending in `.localhost`.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Name(String);

impl Name {
    /// Reads a name as a person writes it.
    ///
    /// # Errors
    /// Why it cannot be the name of an address.
    pub fn parse(text: &str) -> Result<Self, NameError> {
        let owned = || text.to_owned();
        if text.is_empty() || text.len() > LONGEST {
            return Err(NameError::Length);
        }
        if text.contains('*') {
            return Err(NameError::Wildcard(owned()));
        }
        if text.trim_matches(['[', ']']).parse::<IpAddr>().is_ok() {
            return Err(NameError::Number(owned()));
        }
        if text.chars().any(|c| c.is_ascii_uppercase()) {
            return Err(NameError::Upper(owned()));
        }
        let part = |part: &str| {
            !part.is_empty()
                && part.len() <= LONGEST_PART
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        };
        if !text.split('.').all(part) {
            return Err(NameError::Characters(owned()));
        }
        match text {
            "localhost" => Err(NameError::Localhost),
            KEPT => Err(NameError::Kept),
            _ if !text.ends_with(".localhost") => Err(NameError::Public(owned())),
            _ => Ok(Self(owned())),
        }
    }

    /// The name as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Name {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.pad(&self.0)
    }
}

impl TryFrom<String> for Name {
    type Error = NameError;

    fn try_from(text: String) -> Result<Self, NameError> {
        Self::parse(&text)
    }
}

impl From<Name> for String {
    fn from(name: Name) -> Self {
        name.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_for_this_machine_is_taken() {
        for good in ["shop.localhost", "a-1.xn--bcher-kva.localhost"] {
            assert_eq!(Name::parse(good).unwrap().as_str(), good);
        }
    }

    #[test]
    fn what_cannot_be_an_address_is_refused_with_why() {
        let long = format!("{}.localhost", "a".repeat(64));
        let longer = format!("{}localhost", "a.".repeat(130));
        for (bad, word) in [
            ("", "1 to 253"),
            (longer.as_str(), "1 to 253"),
            (long.as_str(), "not a name"),
            ("*.localhost", "`*`"),
            ("Shop.localhost", "lower case"),
            ("127.0.0.1", "number address"),
            ("::1", "number address"),
            ("[::1]", "number address"),
            ("localhost", "itself"),
            ("orcargo.localhost", "kept"),
            ("shop.example.com", "public names come later"),
            ("shop", "public names come later"),
            ("shop.localhost.", "not a name"),
            (".localhost", "not a name"),
            ("-a.localhost", "not a name"),
            ("a_b.localhost", "not a name"),
            ("a b.localhost", "not a name"),
            ("a\".localhost", "not a name"),
            ("{env.HOME}.localhost", "not a name"),
            ("a\n.localhost", "not a name"),
            ("a.localhost:80", "not a name"),
            ("bücher.localhost", "not a name"),
        ] {
            let error = Name::parse(bad).unwrap_err().to_string();
            assert!(error.contains(word), "{bad:?}: {error}");
        }
    }
}
