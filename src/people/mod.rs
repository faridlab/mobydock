//! The rules about people, as `docs/panel.md` says them: names, passwords, roles, who may manage
//! whom, waiting times, authenticator codes and tokens.
//!
//! Nothing here reads a database, a file or the clock. [`crate::store`] keeps the rows and applies
//! these rules inside its transactions.

mod bucket;
mod password;
mod text;
mod token;
mod totp;

use std::fmt;

use serde::Serialize;
use thiserror::Error;

pub(crate) use bucket::BucketKey;
pub(crate) use password::Caller;
pub(crate) use password::Place;
pub use password::{Busy, Cost, Gate, Hashed, NewPassword, Password, PasswordProblem};
pub(crate) use text::{is_plain, plain};
pub use token::{ApiKey, DeviceToken, LinkCode, SessionToken, TokenHash};
pub use totp::{AppCode, AuthenticatorSecret};

#[cfg(test)]
pub(crate) use totp::code_at;

/// Seconds in a day.
const DAY: u64 = 24 * 60 * 60;

/// A moment, in seconds since 1970. The caller says what time it is; nothing reads it here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct Moment(pub u64);

impl Moment {
    /// This many seconds later.
    #[must_use]
    pub const fn after(self, seconds: u64) -> Self {
        Self(self.0.saturating_add(seconds))
    }

    /// How many seconds lie between an earlier moment and this one.
    #[must_use]
    pub const fn since(self, earlier: Self) -> u64 {
        self.0.saturating_sub(earlier.0)
    }
}

/// What somebody may do. A later one may do all that an earlier one may.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Sees how the stacks are.
    Viewer,
    /// Also reads what programs wrote, and changes a stack.
    Operator,
    /// Also manages viewers and operators, and takes stacks off the list.
    Admin,
    /// Also manages admins and owners.
    Owner,
}

impl Role {
    /// Every role, the lowest first.
    pub const ALL: [Self; 4] = [Self::Viewer, Self::Operator, Self::Admin, Self::Owner];

    /// The word for it.
    #[must_use]
    pub const fn word(self) -> &'static str {
        match self {
            Self::Viewer => "viewer",
            Self::Operator => "operator",
            Self::Admin => "admin",
            Self::Owner => "owner",
        }
    }

    /// The role of this word.
    #[must_use]
    pub fn of(word: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|role| role.word() == word)
    }

    /// Whether somebody with this role may invite, change and remove somebody with that one. The
    /// same answer says which roles they may give.
    #[must_use]
    pub fn manages(self, other: Self) -> bool {
        match self {
            Self::Owner => true,
            Self::Admin => other <= Self::Operator,
            Self::Operator | Self::Viewer => false,
        }
    }
}

impl fmt::Display for Role {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.word())
    }
}

/// The number of a person. It is never given to another one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct PersonId(pub i64);

/// The number of a session. It is never given to another one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct SessionId(pub i64);

/// The number of a key. It is never given to another one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct KeyId(pub i64);

/// The longest name of a person.
const LONGEST_NAME: usize = 64;
/// The longest name of a key.
const LONGEST_KEY_NAME: usize = 64;

/// Why a text is not a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum NameProblem {
    /// Of a person.
    #[error("a name has 1 to {LONGEST_NAME} characters: a to z, 0 to 9, and . _ - + @")]
    Person,
    /// Of a key.
    #[error(
        "the name of a key has 1 to {LONGEST_KEY_NAME} characters, on one line, without invisible ones"
    )]
    Key,
}

/// The name a person signs in with. Capital letters count as small ones. Only a few characters are
/// allowed, so that two names that look the same are the same.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct Name(String);

impl Name {
    /// Reads a name.
    ///
    /// # Errors
    /// When it is not one.
    pub fn parse(text: &str) -> Result<Self, NameProblem> {
        let name = text.trim().to_ascii_lowercase();
        let allowed = |byte: u8| byte.is_ascii_alphanumeric() || b"._-+@".contains(&byte);
        if (1..=LONGEST_NAME).contains(&name.len()) && name.bytes().all(allowed) {
            Ok(Self(name))
        } else {
            Err(NameProblem::Person)
        }
    }

    /// The text.
    #[must_use]
    pub fn text(&self) -> &str {
        &self.0
    }

    /// What wrong tries are counted for. Any text has one, also one that is no name, so that it is
    /// treated as a name that nobody has.
    #[must_use]
    pub fn counted_as(typed: &str) -> String {
        typed
            .trim()
            .chars()
            .take(LONGEST_NAME + 1)
            .collect::<String>()
            .to_ascii_lowercase()
    }
}

impl fmt::Display for Name {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

/// The name of a key for programs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct KeyName(String);

impl KeyName {
    /// Reads the name of a key.
    ///
    /// # Errors
    /// When it is empty, too long, or has a character that is not seen or changes how the others
    /// are shown.
    pub fn parse(text: &str) -> Result<Self, NameProblem> {
        let name = text.trim();
        if (1..=LONGEST_KEY_NAME).contains(&name.chars().count()) && name.chars().all(is_plain) {
            Ok(Self(name.to_owned()))
        } else {
            Err(NameProblem::Key)
        }
    }

    /// The text.
    #[must_use]
    pub fn text(&self) -> &str {
        &self.0
    }
}

/// The highest role of a key: keys are for the stacks only.
pub const HIGHEST_KEY_ROLE: Role = Role::Operator;
/// How long a key lasts when nobody chose.
pub const KEY_DAYS: u16 = 90;
/// How long a key lasts at most.
pub const LONGEST_KEY_DAYS: u16 = 365;

/// The end of a key made now, or nothing when that many days is not allowed.
#[must_use]
pub fn key_end(now: Moment, days: Option<u16>) -> Option<Moment> {
    let days = days.unwrap_or(KEY_DAYS);
    (1..=LONGEST_KEY_DAYS)
        .contains(&days)
        .then(|| now.after(u64::from(days) * DAY))
}

/// A session ends after this long without use.
pub const SESSION_IDLE: u64 = 7 * DAY;
/// A session ends after this long in any case.
pub const SESSION_LONGEST: u64 = 30 * DAY;
/// How long after a sign-in or a confirmation the important acts ask for nothing.
pub const CONFIRMED_FOR: u64 = 10 * 60;
/// How old "last used" may be before it is written again. A session therefore ends between
/// [`SESSION_IDLE`] minus this, and [`SESSION_IDLE`], after its last use.
pub const SEEN_EVERY: u64 = 60 * 60;
/// How long an invitation works.
pub const INVITATION_FOR: u64 = 3 * DAY;
/// How long a reset link and the link for the first owner work.
pub const RESET_FOR: u64 = 30 * 60;

/// Whether a session made then and last used then still works.
#[must_use]
pub fn session_works(made: Moment, seen: Moment, now: Moment) -> bool {
    now.since(seen) < SESSION_IDLE && now.since(made) < SESSION_LONGEST
}

/// Whether an important act must ask for the password again.
#[must_use]
pub fn must_confirm(confirmed: Moment, now: Moment) -> bool {
    // A clock that went back cannot say how long ago it was.
    now < confirmed || now.since(confirmed) >= CONFIRMED_FOR
}

/// How many wrong tries cost no waiting, and how many end a session that is asked to confirm.
pub const FREE_TRIES: u32 = 5;
/// The longest wait between two tries.
const LONGEST_WAIT: u64 = 30;
/// A count of wrong tries is forgotten after this long without a try.
pub const TRIES_FORGOTTEN_AFTER: u64 = DAY;

/// How long after the last one the next try may come, when there were this many wrong ones: after
/// five, 1 second, then twice as long each time, at most 30.
#[must_use]
pub fn wait_after(wrong: u32) -> u64 {
    match wrong.checked_sub(FREE_TRIES) {
        None => 0,
        Some(more) => 1_u64
            .checked_shl(more)
            .map_or(LONGEST_WAIT, |wait| wait.min(LONGEST_WAIT)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn who_may_manage_whom_is_as_the_table_says() {
        for actor in Role::ALL {
            for other in Role::ALL {
                let expected = match actor {
                    Role::Owner => true,
                    Role::Admin => matches!(other, Role::Viewer | Role::Operator),
                    _ => false,
                };
                assert_eq!(actor.manages(other), expected, "{actor} about {other}");
            }
            assert_eq!(Role::of(actor.word()), Some(actor));
        }
        assert_eq!(Role::of("root"), None);
    }

    #[test]
    fn a_wait_begins_after_five_wrong_tries_and_doubles_up_to_thirty_seconds() {
        let waits: Vec<_> = (0..12).map(wait_after).collect();
        assert_eq!(waits, [0, 0, 0, 0, 0, 1, 2, 4, 8, 16, 30, 30]);
        assert_eq!(wait_after(u32::MAX), 30);
    }

    #[test]
    fn a_name_is_small_letters_and_a_few_signs() {
        assert_eq!(Name::parse(" Ann.Lee@x ").unwrap().text(), "ann.lee@x");
        for wrong in ["", "  ", "two words", "\u{430}nn", "a\nb", &"a".repeat(65)] {
            assert!(Name::parse(wrong).is_err(), "{wrong:?}");
        }
        assert!(KeyName::parse("CI of the shop").is_ok());
        assert!(KeyName::parse("a\nb").is_err());
    }

    #[test]
    fn a_session_and_a_key_end_in_time() {
        let now = Moment(100 * DAY);
        assert!(session_works(Moment(now.0 - SESSION_IDLE), now, now));
        assert!(!session_works(now, Moment(now.0 - SESSION_IDLE), now));
        assert!(!session_works(Moment(now.0 - SESSION_LONGEST), now, now));
        assert!(!must_confirm(Moment(now.0 - CONFIRMED_FOR + 1), now));
        assert!(must_confirm(Moment(now.0 - CONFIRMED_FOR), now));
        assert_eq!(key_end(now, None), Some(Moment(190 * DAY)));
        assert_eq!(key_end(now, Some(365)), Some(Moment(465 * DAY)));
        assert_eq!(key_end(now, Some(366)), None);
        assert_eq!(key_end(now, Some(0)), None);
    }
}
