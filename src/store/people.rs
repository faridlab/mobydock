//! People and their roles: who asks, and the changes to others.
//!
//! Each change here is meant for one [`Store::change`](super::Store::change): it reads the session and
//! the role of the one who asks again, in the same transaction that writes.

use rusqlite::{params, Row};
use serde::Serialize;

use super::{AccessError, Change, Number, What};
use crate::people::{must_confirm, session_works, Moment, PersonId, Role, SessionId};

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
    /// Whether they were invited and have no password yet.
    pub invited: bool,
    /// When they last used the panel, within an hour.
    pub seen: Option<Moment>,
}

const PERSON: &str =
    "SELECT number, name, role, authenticator IS NOT NULL, password_hash IS NULL, \
                      seen FROM people";

fn person(row: &Row<'_>) -> rusqlite::Result<Person> {
    Ok(Person {
        id: row.get(0)?,
        name: row.get(1)?,
        role: row.get(2)?,
        authenticator: row.get(3)?,
        invited: row.get(4)?,
        seen: row.get(5)?,
    })
}

/// The one who asks, as the database has them now.
pub(super) struct Asker {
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
    pub(super) fn session_of(&self, by: SessionId, now: Moment) -> Result<Asker, AccessError> {
        let found = self.one(
            "SELECT p.number, p.name, p.role, s.confirmed, s.made, s.seen
             FROM sessions s JOIN people p ON p.number = s.person WHERE s.number = ?1",
            [by],
            |row| {
                let asker = Asker {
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
    pub(super) fn asker(&self, by: SessionId, now: Moment) -> Result<Asker, AccessError> {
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
    ) -> Result<Asker, AccessError> {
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
    ) -> Result<(Asker, Person), AccessError> {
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

    /// Refuses, and so undoes, a change that leaves no owner who can sign in.
    fn keep_an_owner(&self) -> Result<(), AccessError> {
        let owner = self.one(
            "SELECT 1 FROM people WHERE role = ?1 AND password_hash IS NOT NULL",
            [Role::Owner],
            |_| Ok(()),
        )?;
        owner.ok_or(AccessError::LastOwner)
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
        self.keep_an_owner()?;
        let about = format!("{}: {} to {role}", other.name, other.role);
        Ok(self.record(now, &asker.name, What::RoleChanged, &about)?)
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
        self.keep_an_owner()?;
        Ok(self.record(now, &asker.name, What::Removed, &other.name)?)
    }

    /// Ends every session and key of somebody at once, for an account in wrong hands.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn sign_out_person(
        &self,
        by: SessionId,
        id: PersonId,
        now: Moment,
    ) -> Result<(), AccessError> {
        let (asker, other) = self.about(by, id, now)?;
        self.run("DELETE FROM sessions WHERE person = ?1", [id])?;
        self.run("DELETE FROM keys WHERE person = ?1", [id])?;
        Ok(self.record(now, &asker.name, What::SignedOut, &other.name)?)
    }

    /// Makes an authenticator app required for everybody, or no longer. For owners.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn require_authenticator(
        &self,
        by: SessionId,
        required: bool,
        now: Moment,
    ) -> Result<(), AccessError> {
        let asker = self.important(by, Role::Owner, now)?;
        self.run("UPDATE panel SET authenticator_required = ?1", [required])?;
        let about = if required { "on" } else { "off" };
        Ok(self.record(now, &asker.name, What::AuthenticatorRequired, about)?)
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
        Ok(self.record(now, &asker.name, What::StackRemoved, &about)?)
    }
}
