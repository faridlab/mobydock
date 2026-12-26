//! People and their roles: who asks, and the changes to others.
//!
//! Each change here is meant for one [`Store::change`](super::Store::change): it reads the session and
//! the role of the one who asks again, in the same transaction that writes.

use rusqlite::{params, Row};
use serde::Serialize;

use super::{AccessError, Change, Number, StoreError, What};
use crate::asker::Asker;
use crate::asker::Role;
use crate::people::{must_confirm, session_works, Moment, PersonId, SessionId};

/// A person, as the page lists them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Person {
    /// Their number.
    pub id: PersonId,
    /// Their name.
    pub name: String,
    /// Their role.
    pub role: Role,
    /// Whether they set up an authenticator app.
    pub authenticator: bool,
    /// Whether they were invited and never had a password.
    pub invited: bool,
    /// Whether their password was taken away, and they wait for a link.
    pub shut_out: bool,
    /// When they last used the panel, within an hour.
    pub seen: Option<Moment>,
}

// Who never signed in was never here: a password is always chosen with a sign-in.
const PERSON: &str = "SELECT number, name, role, authenticator IS NOT NULL, \
                      password_hash IS NULL AND seen IS NULL, \
                      password_hash IS NULL AND seen IS NOT NULL, seen FROM people";

fn person(row: &Row<'_>) -> rusqlite::Result<Person> {
    Ok(Person {
        id: row.get(0)?,
        name: row.get(1)?,
        role: row.get(2)?,
        authenticator: row.get(3)?,
        invited: row.get(4)?,
        shut_out: row.get(5)?,
        seen: row.get(6)?,
    })
}

impl Member {
    /// As the activity and the files of a change name them.
    pub(super) fn asker(&self) -> Asker {
        person_asking(self.id, &self.name)
    }
}

/// A person who signed in, as the one who did something.
pub(super) fn person_asking(id: PersonId, name: &str) -> Asker {
    Asker::Person {
        id: id.0,
        name: name.to_owned(),
    }
}

impl Person {
    /// Whether they have a password to sign in with.
    pub(super) fn has_password(&self) -> bool {
        !self.invited && !self.shut_out
    }
}

/// What a required authenticator app stops until it is set up.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Stopped {
    /// People who have a password and no authenticator app: they can do nothing but set it up.
    pub people: u32,
    /// Their keys, which get no answer until then.
    pub keys: u32,
}

/// The one who asks, as the database has them now.
pub(super) struct Member {
    pub(super) id: PersonId,
    pub(super) name: String,
    pub(super) role: Role,
    pub(super) confirmed: Moment,
}

impl Change<'_> {
    pub(super) fn authenticator_required(&self) -> Result<bool, AccessError> {
        let required = self.one("SELECT authenticator_required FROM panel", [], |row| {
            row.get(0)
        })?;
        Ok(required.unwrap_or(false))
    }

    /// The person of this session, also one who still has to set up an authenticator app.
    pub(super) fn session_of(&self, by: SessionId, now: Moment) -> Result<Member, AccessError> {
        let found = self.one(
            "SELECT p.number, p.name, p.role, s.confirmed, s.made, s.seen
             FROM sessions s JOIN people p ON p.number = s.person WHERE s.number = ?1",
            [by],
            |row| {
                let asker = Member {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    role: row.get(2)?,
                    confirmed: row.get(3)?,
                };
                Ok((asker, row.get(4)?, row.get(5)?))
            },
        )?;
        match found {
            Some((asker, made, seen)) if session_works(made, seen, now) => Ok(asker),
            _ => Err(AccessError::SignedOut),
        }
    }

    /// The one who asks, who may do what their role allows.
    pub(super) fn asker(&self, by: SessionId, now: Moment) -> Result<Member, AccessError> {
        let asker = self.session_of(by, now)?;
        if self.authenticator_required()? && !self.has_authenticator(asker.id)? {
            return Err(AccessError::NeedsAuthenticator);
        }
        Ok(asker)
    }

    pub(super) fn has_authenticator(&self, person: PersonId) -> Result<bool, AccessError> {
        let found = self.one(
            "SELECT authenticator IS NOT NULL FROM people WHERE number = ?1",
            [person],
            |row| row.get(0),
        )?;
        Ok(found.unwrap_or(false))
    }

    /// The one who asks, for an important act: with a password that was given just now.
    pub(super) fn important(
        &self,
        by: SessionId,
        lowest: Role,
        now: Moment,
    ) -> Result<Member, AccessError> {
        let asker = self.asker(by, now)?;
        if asker.role < lowest {
            return Err(AccessError::NotAllowed);
        }
        if must_confirm(asker.confirmed, now) {
            return Err(AccessError::NeedsConfirm);
        }
        Ok(asker)
    }

    pub(super) fn person(&self, id: PersonId) -> Result<Option<Person>, AccessError> {
        Ok(self.one(&format!("{PERSON} WHERE number = ?1"), [id], person)?)
    }

    /// An important act about another person, whom the one who asks may manage.
    pub(super) fn about(
        &self,
        by: SessionId,
        id: PersonId,
        now: Moment,
    ) -> Result<(Member, Person), AccessError> {
        let asker = self.important(by, Role::Admin, now)?;
        let other = self.person(id)?.ok_or(AccessError::NotFound)?;
        if other.id == asker.id {
            return Err(AccessError::Yourself);
        }
        if !asker.role.manages(other.role) {
            return Err(AccessError::NotAllowed);
        }
        Ok((asker, other))
    }

    /// Takes away everything that lets somebody in: their password and authenticator app, their
    /// sessions, known browsers and keys, the links they made, and those the page made for them.
    pub(super) fn take_access(&self, id: PersonId) -> Result<(), StoreError> {
        self.run(
            "UPDATE people SET password_hash = NULL, password_salt = NULL, password_memory = NULL,
                    password_passes = NULL, password_lanes = NULL, authenticator = NULL,
                    authenticator_new = NULL WHERE number = ?1",
            [id],
        )?;
        for sql in [
            "DELETE FROM sessions WHERE person = ?1",
            "DELETE FROM devices WHERE person = ?1",
            "DELETE FROM keys WHERE person = ?1",
            "DELETE FROM links WHERE maker = ?1",
            // Those for them too, but for one of the terminal, which nothing on the page ends.
            "DELETE FROM links WHERE person = ?1 AND maker IS NOT NULL",
        ] {
            self.run(sql, [id])?;
        }
        Ok(())
    }

    /// Whether there is an owner with a password.
    pub(super) fn has_an_owner(&self) -> Result<bool, StoreError> {
        Ok(self
            .one(
                "SELECT 1 FROM people WHERE role = ?1 AND password_hash IS NOT NULL",
                [Role::Owner],
                |_| Ok(()),
            )?
            .is_some())
    }

    /// Refuses, and so undoes, a change to an owner that leaves no owner who can sign in. After a
    /// reset in the terminal there may be none; other changes still work then.
    fn keep_an_owner(&self, changed: &Person) -> Result<(), AccessError> {
        if changed.role != Role::Owner || !changed.has_password() || self.has_an_owner()? {
            Ok(())
        } else {
            Err(AccessError::LastOwner)
        }
    }

    /// Everybody, for an admin or an owner.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn people(&self, by: SessionId, now: Moment) -> Result<Vec<Person>, AccessError> {
        if self.asker(by, now)?.role < Role::Admin {
            return Err(AccessError::NotAllowed);
        }
        Ok(self.many(&format!("{PERSON} ORDER BY name"), [], person)?)
    }

    /// Gives somebody another role. Keys above the new role end.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn set_role(
        &self,
        by: SessionId,
        id: PersonId,
        role: Role,
        now: Moment,
    ) -> Result<(), AccessError> {
        let (asker, other) = self.about(by, id, now)?;
        if !asker.role.manages(role) {
            return Err(AccessError::NotAllowed);
        }
        self.run(
            "UPDATE people SET role = ?2 WHERE number = ?1",
            params![id, role],
        )?;
        self.run(
            "DELETE FROM keys WHERE person = ?1 AND role > ?2",
            params![id, role],
        )?;
        self.keep_an_owner(&other)?;
        let about = format!("{}: {} to {role}", other.name, other.role);
        Ok(self.record(now, Some(&asker.asker()), What::RoleChanged, &about)?)
    }

    /// Removes somebody, with their sessions, keys and links, also the links they made.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn remove_person(
        &self,
        by: SessionId,
        id: PersonId,
        now: Moment,
    ) -> Result<(), AccessError> {
        let (asker, other) = self.about(by, id, now)?;
        self.run("DELETE FROM people WHERE number = ?1", [id])?;
        self.keep_an_owner(&other)?;
        Ok(self.record(now, Some(&asker.asker()), What::Removed, &other.name)?)
    }

    /// Shuts somebody out at once, for an account in wrong hands: their password, authenticator app,
    /// sessions, keys and the links they made end. A new link then lets the real person in.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn shut_out(&self, by: SessionId, id: PersonId, now: Moment) -> Result<(), AccessError> {
        let (asker, other) = self.about(by, id, now)?;
        self.take_access(id)?;
        self.keep_an_owner(&other)?;
        Ok(self.record(now, Some(&asker.asker()), What::ShutOut, &other.name)?)
    }

    /// The one who asks, as the page shows them to themselves. Also for who has to set up an
    /// authenticator app.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn me(&self, by: SessionId, now: Moment) -> Result<(Person, bool), AccessError> {
        let asker = self.session_of(by, now)?;
        let me = self.person(asker.id)?.ok_or(AccessError::SignedOut)?;
        let must_set_up = self.authenticator_required()? && !me.authenticator;
        Ok((me, must_set_up))
    }

    /// The settings of the panel, for an admin or an owner: whether an authenticator app is
    /// required, and what requiring one stops now.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn settings(&self, by: SessionId, now: Moment) -> Result<(bool, Stopped), AccessError> {
        let stopped = self.without_authenticator(by, now)?;
        Ok((self.authenticator_required()?, stopped))
    }

    /// What a required authenticator app would stop now, so that the page can say it before an owner
    /// switches it on. It changes nothing.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn without_authenticator(
        &self,
        by: SessionId,
        now: Moment,
    ) -> Result<Stopped, AccessError> {
        if self.asker(by, now)?.role < Role::Admin {
            return Err(AccessError::NotAllowed);
        }
        self.stopped(now)
    }

    fn stopped(&self, now: Moment) -> Result<Stopped, AccessError> {
        let found = self.one(
            "SELECT
                (SELECT count(*) FROM people
                 WHERE authenticator IS NULL AND password_hash IS NOT NULL),
                (SELECT count(*) FROM keys k JOIN people p ON p.number = k.person
                 WHERE p.authenticator IS NULL AND k.ends > ?1)",
            [now],
            |row| {
                Ok(Stopped {
                    people: row.get(0)?,
                    keys: row.get(1)?,
                })
            },
        )?;
        Ok(found.unwrap_or_default())
    }

    /// Makes an authenticator app required for everybody, or no longer. For owners. Answers with
    /// what is stopped by it now.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn require_authenticator(
        &self,
        by: SessionId,
        required: bool,
        now: Moment,
    ) -> Result<Stopped, AccessError> {
        let asker = self.important(by, Role::Owner, now)?;
        // Who has none could then only set one up, also the one who switches it on.
        if required && !self.has_authenticator(asker.id)? {
            return Err(AccessError::OwnAuthenticatorFirst);
        }
        self.run("UPDATE panel SET authenticator_required = ?1", [required])?;
        let about = if required { "on" } else { "off" };
        self.record(
            now,
            Some(&asker.asker()),
            What::AuthenticatorRequired,
            about,
        )?;
        if required {
            self.stopped(now)
        } else {
            Ok(Stopped::default())
        }
    }

    /// Whether the one of this session may add, give and remove addresses of stacks now: an admin
    /// or an owner who gave their password a short while ago. It decides what the internet can
    /// reach, so it is an important act.
    ///
    /// # Errors
    /// Why not.
    pub fn may_change_addresses(&self, by: SessionId, now: Moment) -> Result<(), AccessError> {
        self.important(by, Role::Admin, now).map(drop)
    }

    pub(crate) fn may_create_app(&self, by: SessionId, now: Moment) -> Result<(), AccessError> {
        self.important(by, Role::Owner, now).map(drop)
    }

    pub(crate) fn may_edit_app(&self, by: SessionId, now: Moment) -> Result<Asker, AccessError> {
        Ok(self.important(by, Role::Owner, now)?.asker())
    }

    /// Takes a stack off the list, for an admin or an owner. Nothing of the stack is touched.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn take_off(&self, by: SessionId, number: Number, now: Moment) -> Result<(), AccessError> {
        let asker = self.important(by, Role::Admin, now)?;
        let stack = self
            .stacks()?
            .into_iter()
            .find(|stack| stack.number == number)
            .ok_or(AccessError::NotFound)?;
        self.remove_stack(number)?;
        let about = format!("{number}: {} {}", stack.name, stack.environment);
        Ok(self.record(now, Some(&asker.asker()), What::StackRemoved, &about)?)
    }
}
