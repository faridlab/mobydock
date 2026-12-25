//! Text that other programs wrote, or a sentence that holds such text. A failed migration can name a
//! customer, so somebody who may only look gets none of it.
//!
//! The type leaves itself out while an answer for a viewer is written; [`shown_to`] is the one place
//! that says so. A field of this type in any answer is therefore covered without code of its own.

use std::cell::Cell;
use std::fmt;
use std::ops::Deref;

use serde::{Deserialize, Serialize, Serializer};

use crate::asker::Role;

/// What a viewer reads instead.
pub(crate) const HIDDEN: &str = "an operator can read why";

thread_local! {
    static HIDE: Cell<bool> = const { Cell::new(false) };
}

/// Text of a program. Writing it as JSON for a viewer gives [`HIDDEN`] in its place.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(transparent)]
pub struct ProgramText(String);

impl ProgramText {
    /// The text itself, for a terminal, a file or a message.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The text itself, owned.
    #[must_use]
    pub fn into_string(self) -> String {
        self.0
    }
}

impl From<String> for ProgramText {
    fn from(text: String) -> Self {
        Self(text)
    }
}

impl From<&str> for ProgramText {
    fn from(text: &str) -> Self {
        Self(text.to_owned())
    }
}

impl Deref for ProgramText {
    type Target = str;

    fn deref(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for ProgramText {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.pad(&self.0)
    }
}

impl PartialEq<str> for ProgramText {
    fn eq(&self, other: &str) -> bool {
        self.0 == other
    }
}

impl PartialEq<&str> for ProgramText {
    fn eq(&self, other: &&str) -> bool {
        self.0 == *other
    }
}

impl Serialize for ProgramText {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(if HIDE.get() { HIDDEN } else { &self.0 })
    }
}

/// Makes an answer for somebody of this role. What `make` writes as JSON holds no text of programs
/// for a viewer.
pub(crate) fn shown_to<T>(role: Role, make: impl FnOnce() -> T) -> T {
    // Put back also when `make` panics: the thread is used again.
    struct Before(bool);
    impl Drop for Before {
        fn drop(&mut self) {
            HIDE.set(self.0);
        }
    }
    let _before = Before(HIDE.replace(role < Role::Operator));
    make()
}
