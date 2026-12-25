//! Links that work once: for the first owner, for an invitation and for a reset.
//!
//! Only the hash of a code is stored. Nothing of a person changes until their link is used, and then
//! all of it in one transaction.

use rusqlite::params;
use serde::Serialize;

use super::people::person_asking;
use super::{AccessError, Change, SessionStart, Store, StoreError, What};
use crate::asker::Asker;
use crate::asker::Role;
use crate::people::{
    Gate, LinkCode, Moment, Name, NewPassword, PersonId, SessionId, Standing, INVITATION_FOR,
    RESET_FOR,
};

/// What a link does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    /// Makes the first owner.
    FirstOwner,
    /// Gives an invited person a password.
    Invitation,
    /// Gives a person a new password.
    Reset,
}

/// Whose link a code is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkLook {
    /// What it does.
    pub kind: LinkKind,
    /// The name of the person; none for the first owner, who chooses it.
    pub name: Option<String>,
    /// The role the person has, or gets.
    pub role: Role,
}

/// A person who was invited, and the code of their link.
#[derive(Debug)]
pub struct Invited {
    /// Their number.
    pub person: PersonId,
    /// The code of the link, to show once.
    pub code: LinkCode,
}

/// A reset link made in the terminal.
#[derive(Debug)]
pub struct ResetLink {
    /// The code of the link, to show once.
    pub code: LinkCode,
    /// Whether no owner can sign in until a link is used.
    pub no_owner_can_sign_in: bool,
    /// The names of the other owners who can still sign in. When one of them is not to be trusted,
    /// [`Change::take_back_panel`] shuts them out.
    pub other_owners: Vec<String>,
}

/// A link that works.
struct Link {
    look: LinkLook,
    person: Option<PersonId>,
    /// Whether it was made in the terminal.
    terminal: bool,
}

impl Change<'_> {
    /// Stores a new link, which ends the older ones for the same person. One made on the page ends
    /// only those made on the page: what was made in the terminal is not undone from there.
    fn link(
        &self,
        person: Option<PersonId>,
        maker: Option<PersonId>,
        ends: Moment,
    ) -> Result<LinkCode, AccessError> {
        let code = LinkCode::fresh()?;
        self.end_links(person, maker.is_none())?;
        self.run(
            "INSERT INTO links (hash, person, maker, ends) VALUES (?1, ?2, ?3, ?4)",
            params![code.hash().0, person, maker, ends],
        )?;
        Ok(code)
    }

    /// Ends the links for a person, also those of the terminal when asked.
    fn end_links(&self, person: Option<PersonId>, terminal: bool) -> Result<(), StoreError> {
        self.run(
            "DELETE FROM links WHERE person IS ?1 AND (?2 OR maker IS NOT NULL)",
            params![person, terminal],
        )
        .map(drop)
    }

    fn has_people(&self) -> Result<bool, StoreError> {
        Ok(self.one("SELECT 1 FROM people", [], |_| Ok(()))?.is_some())
    }

    /// The link of this code, when it still works.
    fn working(&self, code: &LinkCode, now: Moment) -> Result<Link, AccessError> {
        let found = self.one(
            "SELECT person, maker FROM links WHERE hash = ?1 AND ends > ?2",
            params![code.hash().0, now],
            |row| Ok((row.get::<_, Option<PersonId>>(0)?, row.get(1)?)),
        )?;
        let (person, maker): (_, Option<PersonId>) = found.ok_or(AccessError::Link)?;
        let Some(id) = person else {
            if self.has_people()? {
                return Err(AccessError::Link);
            }
            let look = LinkLook {
                kind: LinkKind::FirstOwner,
                name: None,
                role: Role::Owner,
            };
            return Ok(Link {
                look,
                person,
                terminal: true,
            });
        };
        let other = self.person(id)?.ok_or(AccessError::Link)?;
        // Who made it must still be allowed to manage this person.
        if let Some(maker) = maker {
            let may = self
                .person(maker)?
                .is_some_and(|maker| maker.role.manages(other.role));
            if !may {
                return Err(AccessError::Link);
            }
        }
        let kind = if other.invited {
            LinkKind::Invitation
        } else {
            LinkKind::Reset
        };
        let look = LinkLook {
            kind,
            name: Some(other.name),
            role: other.role,
        };
        Ok(Link {
            look,
            person,
            terminal: maker.is_none(),
        })
    }

    /// Whose link this is.
    ///
    /// # Errors
    /// `Link` when it does not work.
    pub fn look(&self, code: &LinkCode, now: Moment) -> Result<LinkLook, AccessError> {
        Ok(self.working(code, now)?.look)
    }

    /// Makes the link for the first owner, which works once, for 30 minutes, while there are no
    /// people. A new one ends the old one.
    ///
    /// # Errors
    /// `NotFirst` when there are people.
    pub fn first_owner_link(
        &self,
        by: Option<&Asker>,
        now: Moment,
    ) -> Result<LinkCode, AccessError> {
        if self.has_people()? {
            return Err(AccessError::NotFirst);
        }
        let code = self.link(None, None, now.after(RESET_FOR))?;
        self.record(now, by, What::SetupLink, "the first owner")?;
        Ok(code)
    }

    /// A reset in the terminal of the machine, for somebody who is locked out or whose account is in
    /// wrong hands. It takes effect at once, so that whoever is in cannot undo it: the password,
    /// authenticator app, sessions, keys and the links they made end now, and the link lets them
    /// choose a new password.
    ///
    /// This may leave no owner who can sign in until the link is used; the terminal can always make
    /// another.
    ///
    /// # Errors
    /// `NotFound` when nobody has this name.
    pub fn reset_link(
        &self,
        by: Option<&Asker>,
        name: &Name,
        now: Moment,
    ) -> Result<ResetLink, AccessError> {
        let person = self.numbered(name)?;
        self.take_access(person)?;
        let code = self.link(Some(person), None, now.after(RESET_FOR))?;
        self.record(now, by, What::LinkMade, name.text())?;
        self.reset_made(code, person)
    }

    /// The way of the terminal that always works, whatever was done on the page: this name is an
    /// owner, made when nobody has it; everybody is shut out, as by [`Change::reset_link`]; every
    /// link ends; and the one that is made lets this name choose a password. The others stay in the
    /// list, and get back in with new links.
    ///
    /// # Errors
    /// When it cannot be done.
    pub fn take_back_panel(
        &self,
        by: Option<&Asker>,
        name: &Name,
        now: Moment,
    ) -> Result<ResetLink, AccessError> {
        self.run(
            "INSERT INTO people (name, role) VALUES (?1, ?2)
             ON CONFLICT (name) DO UPDATE SET role = excluded.role",
            params![name.text(), Role::Owner],
        )?;
        let person = self.numbered(name)?;
        for other in self.many("SELECT number FROM people", [], |row| row.get(0))? {
            self.take_access(other)?;
        }
        self.run("DELETE FROM links", [])?;
        let code = self.link(Some(person), None, now.after(RESET_FOR))?;
        self.record(now, by, What::TakenBack, name.text())?;
        self.reset_made(code, person)
    }

    fn numbered(&self, name: &Name) -> Result<PersonId, AccessError> {
        self.one(
            "SELECT number FROM people WHERE name = ?1",
            [name.text()],
            |row| row.get(0),
        )?
        .ok_or(AccessError::NotFound)
    }

    fn reset_made(&self, code: LinkCode, person: PersonId) -> Result<ResetLink, AccessError> {
        let other_owners = self.many(
            "SELECT name FROM people
             WHERE role = ?1 AND password_hash IS NOT NULL AND number != ?2 ORDER BY name",
            params![Role::Owner, person],
            |row| row.get(0),
        )?;
        Ok(ResetLink {
            code,
            no_owner_can_sign_in: !self.has_an_owner()?,
            other_owners,
        })
    }

    /// Until when a link of the terminal for the one who asks works, when there is one. Using
    /// another link leaves it, so the page says so.
    ///
    /// # Errors
    /// `SignedOut`, or what could not be read.
    pub fn terminal_link(&self, by: SessionId, now: Moment) -> Result<Option<Moment>, AccessError> {
        let asker = self.session_of(by, now)?;
        Ok(self.one(
            "SELECT ends FROM links WHERE person = ?1 AND maker IS NULL AND ends > ?2",
            params![asker.id, now],
            |row| row.get(0),
        )?)
    }

    /// Invites somebody with a role that the one who asks may give.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn invite(
        &self,
        by: SessionId,
        name: &Name,
        role: Role,
        now: Moment,
    ) -> Result<Invited, AccessError> {
        let asker = self.important(by, Role::Admin, now)?;
        if !asker.role.manages(role) {
            return Err(AccessError::NotAllowed);
        }
        let added = self.run(
            "INSERT INTO people (name, role) VALUES (?1, ?2) ON CONFLICT (name) DO NOTHING",
            params![name.text(), role],
        )?;
        if added == 0 {
            return Err(AccessError::NameTaken);
        }
        let person = PersonId(self.added());
        let code = self.link(Some(person), Some(asker.id), now.after(INVITATION_FOR))?;
        let about = format!("{name} as {role}");
        self.record(now, Some(&asker.asker()), What::Invited, &about)?;
        Ok(Invited { person, code })
    }

    /// A new link for somebody: a reset, or another invitation for who never used theirs. Nothing
    /// changes for them until they use it.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn new_link(
        &self,
        by: SessionId,
        person: PersonId,
        now: Moment,
    ) -> Result<LinkCode, AccessError> {
        let (asker, other) = self.about(by, person, now)?;
        let lasts = if other.invited {
            INVITATION_FOR
        } else {
            RESET_FOR
        };
        let code = self.link(Some(person), Some(asker.id), now.after(lasts))?;
        self.record(now, Some(&asker.asker()), What::LinkMade, &other.name)?;
        Ok(code)
    }
}

impl Store {
    /// Whether a link with this code waits to be used, and whose it is (nobody's for the first
    /// owner), for the server that must tell its holder from a stranger. It changes nothing, and
    /// whether the link still works is judged when it is used.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn link_waits(
        &self,
        code: &LinkCode,
        now: Moment,
    ) -> Result<Option<Option<PersonId>>, StoreError> {
        self.read_one(
            "SELECT person FROM links WHERE hash = ?1 AND ends > ?2",
            params![code.hash().0, now],
            |row| row.get(0),
        )
    }

    /// Whether anybody is there yet; the page shows another sign-in when not.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn has_people(&self) -> Result<bool, StoreError> {
        Ok(self
            .read_one("SELECT 1 FROM people", [], |_| Ok(()))?
            .is_some())
    }

    /// Makes the first owner with the code of the link, and signs them in. Blocks the thread.
    ///
    /// # Errors
    /// `Link` when the code does not work, or `Busy`.
    pub fn first_owner(
        &mut self,
        gate: &Gate,
        code: &LinkCode,
        name: &Name,
        password: &NewPassword,
        now: Moment,
    ) -> Result<SessionStart, AccessError> {
        // Looked at first, so that nothing is computed for a code that does not work.
        self.change(|change| match change.working(code, now)?.person {
            None => Ok::<_, AccessError>(()),
            Some(_) => Err(AccessError::Link),
        })?;
        let turn = gate.enter(Standing::Known(None))?;
        let hashed = turn.hash(password)?;
        drop(turn);
        self.change(|change| {
            if change.working(code, now)?.person.is_some() {
                return Err(AccessError::Link);
            }
            change.run(
                "INSERT INTO people (name, role) VALUES (?1, ?2)",
                params![name.text(), Role::Owner],
            )?;
            let person = PersonId(change.added());
            change.set_password(person, &hashed)?;
            change.run("DELETE FROM links", [])?;
            change.record(
                now,
                Some(&person_asking(person, name.text())),
                What::FirstOwner,
                name.text(),
            )?;
            change.begin_session(person, None, now)
        })
    }

    /// Sets the password of the person of an invitation or a reset, and signs them in. Their
    /// authenticator app, all their sessions and keys, and the links they made end with it. Blocks
    /// the thread.
    ///
    /// # Errors
    /// `Link` when the code does not work, or `Busy`.
    pub fn use_link(
        &mut self,
        gate: &Gate,
        code: &LinkCode,
        password: &NewPassword,
        now: Moment,
    ) -> Result<SessionStart, AccessError> {
        // Looked at first, so that nothing is computed for a code that does not work.
        let person =
            self.change(|change| change.working(code, now)?.person.ok_or(AccessError::Link))?;
        let turn = gate.enter(Standing::Known(Some(person)))?;
        let hashed = turn.hash(password)?;
        drop(turn);
        self.change(|change| {
            let link = change.working(code, now)?;
            let (Some(person), Some(name)) = (link.person, link.look.name) else {
                return Err(AccessError::Link);
            };
            change.take_access(person)?;
            change.set_password(person, &hashed)?;
            // A link of the terminal is not among what was taken away, so it must end here.
            change.end_links(Some(person), link.terminal)?;
            change.record(
                now,
                Some(&person_asking(person, &name)),
                What::LinkUsed,
                &name,
            )?;
            change.begin_session(person, None, now)
        })
    }
}
