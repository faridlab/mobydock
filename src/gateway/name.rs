//! A name under which visitors reach a stack, such as `shop.localhost`. A value of [`Name`] has been
//! checked: it can go into a configuration or a message as it is.

use crate::people::is_plain;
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
    /// A number address, or a name that could be read as one.
    #[error("`{0}` is a number address, or ends in a number; an address needs a name")]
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
    /// One part only, which no certificate authority serves and no DNS of the internet has.
    #[error("`{0}` has no dot: use a full name such as `shop.example.com`, or `{0}.localhost`")]
    Single(String),
}

/// A name of an address: lower case, without a dot at its end. One that ends in `.localhost` is for
/// this machine; every other one is public.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Name(String);

impl Name {
    /// Reads a name as a person writes it. Capital letters count as small ones, and a dot at the
    /// end says the same name.
    ///
    /// # Errors
    /// Why it cannot be the name of an address.
    pub fn parse(written: &str) -> Result<Self, NameError> {
        let text = written
            .strip_suffix('.')
            .unwrap_or(written)
            .to_ascii_lowercase();
        let owned = || written.to_owned();
        if text.is_empty() || text.len() > LONGEST {
            return Err(NameError::Length);
        }
        if text.contains('*') {
            return Err(NameError::Wildcard(owned()));
        }
        let number = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit());
        if text.trim_matches(['[', ']']).parse::<IpAddr>().is_ok()
            || text.rsplit('.').next().is_some_and(number)
        {
            return Err(NameError::Number(owned()));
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
        match text.as_str() {
            "localhost" => Err(NameError::Localhost),
            KEPT => Err(NameError::Kept),
            _ if !text.contains('.') => Err(NameError::Single(owned())),
            _ => Ok(Self(text)),
        }
    }

    /// The name as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Whether the name is only for this machine: it gets no certificate, and a public gateway does
    /// not serve it.
    #[must_use]
    pub fn is_local(&self) -> bool {
        self.0.ends_with(".localhost")
    }

    /// The name as it looks with its `xn--` parts read, so that a look-alike is noticed; nothing
    /// for a name without one.
    #[must_use]
    pub fn decoded(&self) -> Option<String> {
        let mut any = false;
        let parts: Vec<String> = self
            .0
            .split('.')
            .map(|part| match part.strip_prefix("xn--").and_then(punycode) {
                Some(read) => {
                    any = true;
                    read
                }
                None => part.to_owned(),
            })
            .collect();
        any.then(|| parts.join("."))
    }

    /// The name, with the letters behind `xn--` beside it.
    #[must_use]
    pub fn shown(&self) -> String {
        match self.decoded() {
            Some(read) => format!("{self} ({read})"),
            None => self.0.clone(),
        }
    }
}

/// Reads one part of a name from its `xn--` form (RFC 3492); nothing when it is not one.
fn punycode(text: &str) -> Option<String> {
    let (basic, rest) = text.rsplit_once('-').unwrap_or(("", text));
    let mut out: Vec<char> = basic.chars().collect();
    let mut digits = rest.chars().peekable();
    let (mut code, mut at, mut bias) = (128_u32, 0_u32, 72_u32);
    while digits.peek().is_some() {
        let (before, mut weight, mut step) = (at, 1_u32, 36_u32);
        loop {
            let c = digits.next()?;
            let digit = match c {
                'a'..='z' => u32::from(c) - u32::from('a'),
                '0'..='9' => u32::from(c) - u32::from('0') + 26,
                _ => return None,
            };
            at = at.checked_add(digit.checked_mul(weight)?)?;
            let limit = step.saturating_sub(bias).clamp(1, 26);
            if digit < limit {
                break;
            }
            weight = weight.checked_mul(36 - limit)?;
            step = step.checked_add(36)?;
        }
        let points = u32::try_from(out.len()).ok()?.checked_add(1)?;
        bias = adapted(at - before, points, before == 0);
        code = code.checked_add(at / points)?;
        at %= points;
        // Nothing that turns the writing direction or is not seen, which would make the reading lie about the name.
        let c = char::from_u32(code).filter(|c| is_plain(*c) && !c.is_whitespace())?;
        out.insert(usize::try_from(at).ok()?, c);
        at += 1;
    }
    Some(out.into_iter().collect())
}

fn adapted(delta: u32, points: u32, first: bool) -> u32 {
    let mut delta = delta / if first { 700 } else { 2 };
    delta += delta / points;
    let mut shift = 0;
    while delta > 455 {
        delta /= 35;
        shift += 36;
    }
    shift + 36 * delta / (delta + 38)
}

impl fmt::Display for Name {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.pad(&self.0)
    }
}

impl std::str::FromStr for Name {
    type Err = NameError;

    fn from_str(text: &str) -> Result<Self, NameError> {
        Self::parse(text)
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
    fn a_name_for_this_machine_is_taken_in_one_form() {
        for (written, kept) in [
            ("shop.localhost", "shop.localhost"),
            ("Shop.LocalHost.", "shop.localhost"),
            ("7.a-1.localhost", "7.a-1.localhost"),
        ] {
            assert_eq!(Name::parse(written).unwrap().as_str(), kept);
        }
    }

    #[test]
    fn what_cannot_be_an_address_is_refused_with_why() {
        let long = format!("{}.localhost", "a".repeat(64));
        let longer = format!("{}localhost", "a.".repeat(130));
        for (bad, word) in [
            ("", "1 to 253"),
            (".", "1 to 253"),
            (longer.as_str(), "1 to 253"),
            (long.as_str(), "not a name"),
            ("*.localhost", "`*`"),
            ("127.0.0.1", "number"),
            ("shop.localhost.1", "number"),
            ("::1", "number"),
            ("[::1]", "number"),
            ("localhost", "itself"),
            ("Orcargo.localhost.", "kept"),
            ("shop", "no dot"),
            ("shop.localhost..", "not a name"),
            (".localhost", "not a name"),
            ("-a.localhost", "not a name"),
            ("a-.localhost", "not a name"),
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

    #[test]
    fn a_name_is_for_this_machine_only_when_it_ends_in_localhost() {
        for (name, local) in [
            ("shop.localhost", true),
            ("Shop.Example.COM.", false),
            ("localhost.example.com", false),
        ] {
            assert_eq!(Name::parse(name).unwrap().is_local(), local, "{name}");
        }
    }

    #[test]
    fn a_name_with_other_letters_is_shown_with_them() {
        for (name, read) in [
            ("xn--bcher-kva.localhost", "bücher.localhost"),
            ("shop.xn--80ak6aa92e.localhost", "shop.аррӏе.localhost"),
        ] {
            let name = Name::parse(name).unwrap();
            assert_eq!(name.decoded().as_deref(), Some(read));
            assert!(name.shown().contains(read), "{}", name.shown());
        }
        // Nothing is read that turns the writing direction or is not seen: the plain name says more.
        for hidden in [
            "xn--ab-g4t.localhost",
            "xn--ab-g1t.localhost",
            "xn--ab-5da.localhost",
        ] {
            assert_eq!(Name::parse(hidden).unwrap().decoded(), None, "{hidden}");
        }
        // What is no such form stays as it is, and a plain name has nothing beside it.
        for plain in ["shop.localhost", "xn--999999999999.localhost"] {
            assert_eq!(Name::parse(plain).unwrap().decoded(), None, "{plain}");
        }
    }
}
