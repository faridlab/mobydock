//! What happened to the panel: signing in, and every change to people, keys and the list of stacks.
//! Entries are only added. The oldest are removed when there are too many.

use rusqlite::{params, Row};
use serde::Serialize;

use super::{Change, Store, StoreError};
use crate::asker::Asker;
use crate::asker::Role;
use crate::people::{plain, Moment};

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
    /// The terminal shut everybody out and made one name the owner.
    TakenBack = "taken_back",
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
    /// An app variable was set or taken out.
    AppVariable = "app_variable",
    /// An address was added.
    AddressAdded = "address_added",
    /// An added address was taken away.
    AddressRemoved = "address_removed",
    /// A free name was given to a stack.
    NameGiven = "name_given",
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
    /// Who did it; nothing for somebody unknown.
    pub by: Option<Asker>,
    /// What.
    pub what: What,
    /// Whom or what it was about, as words.
    pub about: String,
    /// Whose it is, when that is another thing than `about`: the person of a key. Empty otherwise.
    /// Apart, so that the name of a key cannot pass for a person.
    pub person: String,
}

/// The same asker, with every text cleaned.
fn cleaned(by: &Asker) -> Asker {
    match by {
        Asker::Terminal { user } => Asker::Terminal { user: plain(user) },
        Asker::WebKey => Asker::WebKey,
        Asker::Person { id, name } => Asker::Person {
            id: *id,
            name: plain(name),
        },
        Asker::Key {
            id,
            name,
            person_id,
            person,
        } => Asker::Key {
            id: *id,
            name: plain(name),
            person_id: *person_id,
            person: plain(person),
        },
    }
}

impl Change<'_> {
    /// Writes down what happened.
    pub(crate) fn record(
        &self,
        at: Moment,
        by: Option<&Asker>,
        what: What,
        about: &str,
    ) -> Result<(), StoreError> {
        self.record_of(at, by, what, about, "")
    }

    /// The same, about something that belongs to a person.
    pub(super) fn record_of(
        &self,
        at: Moment,
        by: Option<&Asker>,
        what: What,
        about: &str,
        person: &str,
    ) -> Result<(), StoreError> {
        let (kind, kept) = what.kind();
        // Names of stacks come from settings files, so every text is cleaned here.
        let by = by.map(|by| serde_json::to_string(&cleaned(by))).transpose();
        // A struct of text and numbers is always written.
        let by = by
            .map_err(|source| self.error(rusqlite::Error::ToSqlConversionFailure(source.into())))?;
        self.run(
            "INSERT INTO activity (at, kind, by, what, about, person)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![at, kind, by, what.word(), plain(about), plain(person)],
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
    /// Like [`Store::activity`], by the time of each entry: those before this moment and number,
    /// newest first. A clock that went back does not disturb the pages then.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn activity_older(
        &self,
        role: Role,
        older: Option<(Moment, i64)>,
        limit: u32,
    ) -> Result<Vec<Activity>, StoreError> {
        let people = role >= Role::Admin;
        let (at, number) = older.unwrap_or((Moment(i64::MAX.unsigned_abs()), i64::MAX));
        self.read_many(
            "SELECT number, at, by, what, about, person FROM activity
             WHERE (at < ?1 OR (at = ?1 AND number < ?2))
                 AND (?3 OR what IN ('stack_added', 'stack_removed', 'address_added', 'address_removed', 'name_given'))
             ORDER BY at DESC, number DESC LIMIT ?4",
            params![at, number, people, limit],
            entry,
        )
    }

    /// What happened, newest first, as far as this role may see it (who is no admin sees only the
    /// entries about the list of stacks and the addresses): at most `limit` entries, older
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
             WHERE number < ?1 AND (?2 OR what IN ('stack_added', 'stack_removed', 'address_added', 'address_removed', 'name_given'))
             ORDER BY number DESC LIMIT ?3",
            params![before.unwrap_or(i64::MAX), people, limit],
            entry,
        )
    }
}

fn entry(row: &Row<'_>) -> rusqlite::Result<Activity> {
    let word: String = row.get(3)?;
    let what = What::of(&word).ok_or(rusqlite::Error::InvalidQuery)?;
    Ok(Activity {
        number: row.get(0)?,
        at: row.get(1)?,
        by: row
            .get::<_, Option<String>>(2)?
            .map(|by| serde_json::from_str::<Asker>(&by))
            .transpose()
            .map_err(|_| rusqlite::Error::InvalidQuery)?,
        what,
        about: row.get(4)?,
        person: row.get(5)?,
    })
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
                change.record(Moment(1), None, What::Invited, "bob")?;
                change.record(Moment(2), None, What::SignedIn, "ann")?;
                change.record(Moment(3), None, What::WrongCode, "ann")?;
                change.record(Moment(4), None, What::SessionEnded, "ann")?;
                for at in 0..=u64::from(WRONG_TRIES_KEPT) {
                    change.record(Moment(100 + at), None, What::WrongTry, "ann")?;
                }
                change.record(Moment(5), None, What::StackRemoved, "shop\u{202e}")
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
