//! What happened to the panel: signing in, and every change to people, keys and the list of stacks.
//! Entries are only added. The oldest are removed when there are too many.

use rusqlite::params;
use serde::Serialize;

use super::{Change, Store, StoreError};
use crate::people::{plain, Moment, Role};

/// How many entries about changes are kept.
const CHANGES_KEPT: u32 = 10_000;
/// How many about signing in, and how many about wrong tries. Wrong tries are apart, because a
/// stranger can cause them.
const SIGNING_KEPT: u32 = 2_000;
const WRONG_TRIES_KEPT: u32 = 2_000;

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
    /// Somebody ended their other sessions.
    SignedOut = "signed_out",
    /// Somebody's password, sessions, keys and links were ended.
    ShutOut = "shut_out",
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
    /// The number of its kind, and how many of that kind are kept.
    const fn kind(self) -> (u8, u32) {
        match self {
            Self::SignedIn | Self::WrongCode | Self::SessionEnded => (1, SIGNING_KEPT),
            Self::WrongTry => (2, WRONG_TRIES_KEPT),
            _ => (0, CHANGES_KEPT),
        }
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
    /// Whose it is, when that is another thing than `about`: the person of a key. Empty otherwise.
    /// Apart, so that the name of a key cannot pass for a person.
    pub person: String,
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
        self.record_of(at, by, what, about, "")
    }

    /// The same, about something that belongs to a person.
    pub(super) fn record_of(
        &self,
        at: Moment,
        by: &str,
        what: What,
        about: &str,
        person: &str,
    ) -> Result<(), StoreError> {
        let (kind, kept) = what.kind();
        // Names of stacks come from settings files, so every text is cleaned here.
        self.run(
            "INSERT INTO activity (at, kind, by, what, about, person)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                at,
                kind,
                plain(by),
                what.word(),
                plain(about),
                plain(person)
            ],
        )?;
        self.keep_newest(kind, kept)
    }

    /// Removes the oldest of a kind beyond the number that is kept.
    fn keep_newest(&self, kind: u8, kept: u32) -> Result<(), StoreError> {
        self.run(
            "DELETE FROM activity WHERE kind = ?1 AND number <=
                (SELECT number FROM activity WHERE kind = ?1
                 ORDER BY number DESC LIMIT 1 OFFSET ?2)",
            params![kind, kept],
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
            "SELECT number, at, by, what, about, person FROM activity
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
                    person: row.get(5)?,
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
    fn the_oldest_are_removed_and_what_strangers_cause_pushes_out_nothing_else() {
        let scratch = Scratch::new("activity-kept");
        let mut store = Store::create(&scratch.data()).unwrap();
        let kept = [CHANGES_KEPT, SIGNING_KEPT, WRONG_TRIES_KEPT];
        assert_eq!(kept, [10_000, 2_000, 2_000]);
        store
            .change(|change| {
                change.record(Moment(1), "ann", What::Invited, "bob")?;
                change.record(Moment(2), "ann", What::SignedIn, "ann")?;
                change.record(Moment(3), "", What::WrongCode, "ann")?;
                change.record(Moment(4), "", What::SessionEnded, "ann")?;
                for at in 0..=u64::from(WRONG_TRIES_KEPT) {
                    change.record(Moment(100 + at), "", What::WrongTry, "ann")?;
                }
                change.record(Moment(5), "ann", What::StackRemoved, "shop\u{202e}")
            })
            .unwrap();
        let all = store.activity(Role::Owner, None, 10_000).unwrap();
        let count = |what| all.iter().filter(|entry| entry.what == what).count();
        assert_eq!(count(What::WrongTry), 2_000);
        for what in [
            What::Invited,
            What::SignedIn,
            What::WrongCode,
            What::SessionEnded,
        ] {
            assert_eq!(count(what), 1, "{what:?}");
        }
        let seen = store.activity(Role::Operator, None, 100).unwrap();
        assert_eq!(seen.len(), 1, "entries about people are for admins only");
        assert_eq!(seen[0].about, "shop\u{fffd}");
        let older = store.activity(Role::Admin, Some(all[1].number), 1).unwrap();
        assert_eq!(older, [all[2].clone()]);
    }
}
