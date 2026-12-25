//! What happened to the panel: signing in, and every change to people, keys and the list of stacks.
//! Entries are only added. The oldest are removed when there are too many.

use rusqlite::params;
use serde::Serialize;

use super::{Change, Store, StoreError};
use crate::people::{Moment, Role};

/// How many entries about changes are kept.
const CHANGES_KEPT: u32 = 10_000;
/// How many about signing in and wrong tries. They are apart, because a stranger can cause them.
const SIGNING_KEPT: u32 = 2_000;

macro_rules! what {
    ($($(#[$doc:meta])* $name:ident = $word:literal,)*) => {
        /// What happened.
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
        #[serde(rename_all = "snake_case")]
        pub enum What {
            $($(#[$doc])* $name,)*
        }

        impl What {
            const fn word(self) -> &'static str {
                match self {
                    $(Self::$name => $word,)*
                }
            }

            fn of(word: &str) -> Option<Self> {
                match word {
                    $($word => Some(Self::$name),)*
                    _ => None,
                }
            }
        }
    };
}

what! {
    /// Somebody signed in.
    SignedIn = "signed_in",
    /// A wrong password or code, after five of them.
    WrongTry = "wrong_try",
    /// A right password and a wrong code.
    WrongCode = "wrong_code",
    /// Five wrong confirmations ended a session.
    SessionEnded = "session_ended",
    /// A link for the first owner was made.
    SetupLink = "setup_link",
    /// The first owner was made.
    FirstOwner = "first_owner",
    /// Somebody was invited.
    Invited = "invited",
    /// A link that sets a password was made.
    LinkMade = "link_made",
    /// Such a link was used.
    LinkUsed = "link_used",
    /// A role was changed.
    RoleChanged = "role_changed",
    /// A person was removed.
    Removed = "removed",
    /// The sessions and keys of a person were ended, or somebody ended their other sessions.
    SignedOut = "signed_out",
    /// A password was changed by its person.
    PasswordChanged = "password_changed",
    /// An authenticator app was set up.
    AuthenticatorSet = "authenticator_set",
    /// An authenticator app was taken away.
    AuthenticatorRemoved = "authenticator_removed",
    /// An authenticator app was made required, or no longer.
    AuthenticatorRequired = "authenticator_required",
    /// A key was made.
    KeyMade = "key_made",
    /// A key was ended.
    KeyEnded = "key_ended",
    /// A stack was added to the list.
    StackAdded = "stack_added",
    /// A stack was taken off the list.
    StackRemoved = "stack_removed",
}

impl What {
    const fn is_signing(self) -> bool {
        matches!(
            self,
            Self::SignedIn | Self::WrongTry | Self::WrongCode | Self::SessionEnded
        )
    }
}

/// One entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Activity {
    /// Its number; a later one is higher.
    pub number: i64,
    /// When.
    pub at: Moment,
    /// Who did it: the name of a person, or of the user of the terminal. Empty for somebody unknown.
    pub by: String,
    /// What.
    pub what: What,
    /// Whom or what it was about, as words.
    pub about: String,
}

impl Change<'_> {
    /// Writes down what happened.
    pub(crate) fn record(
        &self,
        at: Moment,
        by: &str,
        what: What,
        about: &str,
    ) -> Result<(), StoreError> {
        let kept = if what.is_signing() {
            SIGNING_KEPT
        } else {
            CHANGES_KEPT
        };
        self.record_keeping(kept, at, by, what, about)
    }

    fn record_keeping(
        &self,
        kept: u32,
        at: Moment,
        by: &str,
        what: What,
        about: &str,
    ) -> Result<(), StoreError> {
        let signing = what.is_signing();
        self.run(
            "INSERT INTO activity (at, signing, by, what, about) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![at, signing, by, what.word(), about],
        )?;
        self.run(
            "DELETE FROM activity WHERE signing = ?1 AND number <=
                (SELECT number FROM activity WHERE signing = ?1
                 ORDER BY number DESC LIMIT 1 OFFSET ?2)",
            params![signing, kept],
        )
        .map(drop)
    }
}

impl Store {
    /// What happened, newest first, as far as this role may see it (who is no admin sees only the
    /// entries about the list of stacks): at most `limit` entries, older
    /// than the number `before` when that is given.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn activity(
        &self,
        role: Role,
        before: Option<i64>,
        limit: u32,
    ) -> Result<Vec<Activity>, StoreError> {
        let people = role >= Role::Admin;
        self.read_many(
            "SELECT number, at, by, what, about FROM activity
             WHERE number < ?1 AND (?2 OR what IN ('stack_added', 'stack_removed'))
             ORDER BY number DESC LIMIT ?3",
            params![before.unwrap_or(i64::MAX), people, limit],
            |row| {
                let word: String = row.get(3)?;
                let what = What::of(&word).ok_or(rusqlite::Error::InvalidQuery)?;
                Ok(Activity {
                    number: row.get(0)?,
                    at: row.get(1)?,
                    by: row.get(2)?,
                    what,
                    about: row.get(4)?,
                })
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::Scratch;
    use super::*;

    #[test]
    fn the_oldest_are_removed_and_wrong_tries_do_not_push_out_changes() {
        let scratch = Scratch::new("activity-kept");
        let mut store = Store::create(&scratch.data()).unwrap();
        store
            .change(|change| {
                change.record_keeping(2, Moment(1), "ann", What::Invited, "bob")?;
                for at in 2..10 {
                    change.record_keeping(2, Moment(at), "", What::WrongTry, "ann")?;
                }
                change.record_keeping(2, Moment(10), "ann", What::StackRemoved, "shop")
            })
            .unwrap();
        let all = store.activity(Role::Owner, None, 100).unwrap();
        let at: Vec<_> = all.iter().map(|entry| entry.at.0).collect();
        assert_eq!(at, [10, 9, 8, 1]);
        let seen = store.activity(Role::Operator, None, 100).unwrap();
        assert_eq!(seen.len(), 1, "entries about people are for admins only");
        assert_eq!(seen[0].what, What::StackRemoved);
        let older = store.activity(Role::Admin, Some(all[1].number), 1).unwrap();
        assert_eq!(older, [all[2].clone()]);
    }
}
