//! Signing in, sessions, and what a person does with their own account.
//!
//! Computing a password takes long, so it happens between two transactions, never inside one: the
//! try is counted first, then the password is computed, then the answer is written. Every function
//! here that takes a [`Gate`] blocks its thread.

use rusqlite::params;
use serde::Serialize;

use super::{AccessError, Change, KeyInfo, Store, StoreError, What};
use crate::people::{
    must_confirm, session_works, wait_after, AppCode, AuthenticatorSecret, Cost, DeviceToken, Gate,
    Hashed, Moment, Name, NewPassword, Password, PersonId, Place, Role, SessionId, SessionToken,
    TokenHash, FREE_TRIES, SEEN_EVERY, SESSION_IDLE, SESSION_LONGEST, TRIES_FORGOTTEN_AFTER,
};
use crate::secret::{self, Vault};

/// How many names have a count of wrong tries at most.
const MOST_NAMES: u32 = 10_000;
/// How many browsers of one person are known at most.
const MOST_DEVICES: u32 = 10;

/// What somebody gives to sign in.
#[derive(Debug, Clone, Copy)]
pub struct SignIn<'a> {
    /// The name, as typed.
    pub name: &'a str,
    /// The password.
    pub password: &'a Password,
    /// The code of the authenticator app, when the person has one.
    pub code: Option<&'a AppCode>,
    /// What this browser got the last time.
    pub device: Option<&'a DeviceToken>,
}

/// A new session.
#[derive(Debug)]
pub struct SessionStart {
    /// What the browser sends from now on.
    pub token: SessionToken,
    /// What it keeps for the next sign-in.
    pub device: DeviceToken,
}

/// How a sign-in ended that was not refused.
#[derive(Debug)]
pub enum SignedIn {
    /// Signed in.
    Session(SessionStart),
    /// The password is right, and the code of the authenticator app is missing.
    NeedsCode,
}

/// How a confirmation ended that was not refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Confirmed {
    /// Important acts are allowed for some minutes.
    Yes,
    /// The password is right, and the code of the authenticator app is missing.
    NeedsCode,
}

/// Who sends a session token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Signed {
    /// The session.
    pub session: SessionId,
    /// The person.
    pub person: PersonId,
    /// Their name.
    pub name: String,
    /// Their role now.
    pub role: Role,
    /// Whether they set up an authenticator app.
    pub authenticator: bool,
    /// Whether they may do nothing but set one up.
    pub must_set_up: bool,
}

/// One session of a person, as they see it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SessionInfo {
    /// Its number.
    pub id: SessionId,
    /// When it began.
    pub made: Moment,
    /// When it was last used, within an hour.
    pub seen: Moment,
    /// Whether it is the one that asks.
    pub current: bool,
}

/// Where the wrong tries of one sign-in are counted.
#[derive(Debug, Clone, Copy)]
enum Counter<'a> {
    Name(&'a str),
    Device(TokenHash),
}

/// A password of the database, and where it is.
struct Kept {
    person: PersonId,
    name: String,
    hashed: Option<Hashed>,
}

impl Change<'_> {
    fn kept(&self, name: &str) -> Result<Option<Kept>, StoreError> {
        self.one(
            "SELECT number, name, password_hash, password_salt, password_memory, password_passes,
                    password_lanes FROM people WHERE name = ?1",
            [name],
            |row| {
                let hashed = match row.get::<_, Option<Vec<u8>>>(2)? {
                    Some(hash) => Some(Hashed {
                        hash,
                        salt: row.get(3)?,
                        cost: Cost {
                            memory_kib: row.get(4)?,
                            passes: row.get(5)?,
                            lanes: row.get(6)?,
                        },
                    }),
                    None => None,
                };
                Ok(Kept {
                    person: row.get(0)?,
                    name: row.get(1)?,
                    hashed,
                })
            },
        )
    }

    pub(super) fn set_password(&self, person: PersonId, kept: &Hashed) -> Result<(), StoreError> {
        let cost = kept.cost;
        self.run(
            "UPDATE people SET password_hash = ?2, password_salt = ?3, password_memory = ?4,
                    password_passes = ?5, password_lanes = ?6 WHERE number = ?1",
            params![
                person,
                kept.hash,
                kept.salt,
                cost.memory_kib,
                cost.passes,
                cost.lanes
            ],
        )
        .map(drop)
    }

    /// Counts one try before it is checked, so that tries at the same moment do not pass. Refuses
    /// when it comes too soon after the wrong ones. Says how many there are with this one.
    fn count(&self, counter: Counter<'_>, now: Moment) -> Result<Result<u32, u64>, StoreError> {
        let found = match counter {
            Counter::Name(name) => self.one(
                "SELECT wrong, last FROM tries WHERE name = ?1",
                [name],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?,
            Counter::Device(hash) => self.one(
                "SELECT wrong, last FROM devices WHERE hash = ?1",
                [hash.0],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?,
        };
        let (wrong, last): (u32, Moment) = found.unwrap_or((0, Moment(0)));
        let wrong = if now.since(last) >= TRIES_FORGOTTEN_AFTER {
            0
        } else {
            wrong
        };
        let next = last.after(wait_after(wrong));
        if wait_after(wrong) > 0 && now < next {
            return Ok(Err(next.since(now)));
        }
        let wrong = wrong.saturating_add(1);
        match counter {
            Counter::Name(name) => {
                self.run(
                    "INSERT INTO tries (name, wrong, last) VALUES (?1, ?2, ?3)
                     ON CONFLICT (name) DO UPDATE SET wrong = ?2, last = ?3",
                    params![name, wrong, now],
                )?;
                self.forget_old_tries(MOST_NAMES, name, now)?;
            }
            Counter::Device(hash) => {
                self.run(
                    "UPDATE devices SET wrong = ?2, last = ?3 WHERE hash = ?1",
                    params![hash.0, wrong, now],
                )?;
            }
        }
        Ok(Ok(wrong))
    }

    /// Removes counts that expired, and the smallest ones when there are too many. A name that
    /// somebody has is treated no differently, so this tells nothing about who exists.
    pub(super) fn forget_old_tries(
        &self,
        most: u32,
        keep: &str,
        now: Moment,
    ) -> Result<(), StoreError> {
        self.run(
            "DELETE FROM tries WHERE last <= ?1",
            [Moment(now.0.saturating_sub(TRIES_FORGOTTEN_AFTER))],
        )?;
        self.run(
            "DELETE FROM tries WHERE name IN
                (SELECT name FROM tries WHERE name != ?1
                 ORDER BY wrong DESC, last DESC LIMIT -1 OFFSET ?2)",
            params![keep, most.saturating_sub(1)],
        )
        .map(drop)
    }

    /// The right password without a code is not a wrong try.
    fn take_back(&self, counter: Counter<'_>) -> Result<(), StoreError> {
        match counter {
            Counter::Name(name) => self.run(
                "UPDATE tries SET wrong = max(wrong - 1, 0) WHERE name = ?1",
                [name],
            ),
            Counter::Device(hash) => self.run(
                "UPDATE devices SET wrong = max(wrong - 1, 0) WHERE hash = ?1",
                [hash.0],
            ),
        }
        .map(drop)
    }

    /// Whether the code of the authenticator app fits; when it does, no code of this step or an
    /// earlier one counts again. `column` holds the secret.
    fn code_fits(
        &self,
        vault: &Vault,
        person: PersonId,
        column: &'static str,
        code: &AppCode,
        now: Moment,
    ) -> Result<bool, AccessError> {
        let Some((secret, last)) = self.authenticator(vault, person, column)? else {
            return Ok(false);
        };
        let Some(step) = secret.accepts(code, now, last) else {
            return Ok(false);
        };
        self.run(
            "UPDATE people SET authenticator_step = ?2 WHERE number = ?1",
            params![person, i64::try_from(step).unwrap_or(i64::MAX)],
        )?;
        Ok(true)
    }

    /// The secret in this column, opened, and the last step that counted.
    fn authenticator(
        &self,
        vault: &Vault,
        person: PersonId,
        column: &'static str,
    ) -> Result<Option<(AuthenticatorSecret, u64)>, AccessError> {
        let sql = format!("SELECT {column}, authenticator_step FROM people WHERE number = ?1");
        let found = self.one(&sql, [person], |row| {
            Ok((row.get::<_, Option<Vec<u8>>>(0)?, row.get::<_, i64>(1)?))
        })?;
        let Some((Some(sealed), last)) = found else {
            return Ok(None);
        };
        let secret = vault.open(place(column, person), &sealed)?;
        Ok(Some((
            secret.into(),
            // A step that cannot be read lets no code count.
            u64::try_from(last).unwrap_or(u64::MAX),
        )))
    }

    /// A new session and a new token for the browser, in place of the one it gave.
    pub(super) fn begin_session(
        &self,
        person: PersonId,
        replaces: Option<&DeviceToken>,
        now: Moment,
    ) -> Result<SessionStart, AccessError> {
        let start = SessionStart {
            token: SessionToken::fresh()?,
            device: DeviceToken::fresh()?,
        };
        self.run(
            "DELETE FROM sessions WHERE seen <= ?1 OR made <= ?2",
            params![
                Moment(now.0.saturating_sub(SESSION_IDLE)),
                Moment(now.0.saturating_sub(SESSION_LONGEST))
            ],
        )?;
        self.run(
            "INSERT INTO sessions (hash, person, made, seen, confirmed) VALUES (?1, ?2, ?3, ?3, ?3)",
            params![start.token.hash().0, person, now],
        )?;
        if let Some(old) = replaces {
            self.run(
                "DELETE FROM devices WHERE hash = ?1 AND person = ?2",
                params![old.hash().0, person],
            )?;
        }
        self.run(
            "INSERT INTO devices (hash, person, made) VALUES (?1, ?2, ?3)",
            params![start.device.hash().0, person, now],
        )?;
        self.run(
            "DELETE FROM devices WHERE hash IN
                (SELECT hash FROM devices WHERE person = ?1
                 ORDER BY made DESC, rowid DESC LIMIT -1 OFFSET ?2)",
            params![person, MOST_DEVICES],
        )?;
        self.run(
            "UPDATE people SET seen = ?2 WHERE number = ?1",
            params![person, now],
        )?;
        Ok(start)
    }

    /// Ends every session of a person but this one.
    fn end_other_sessions(&self, person: PersonId, but: SessionId) -> Result<(), StoreError> {
        self.run(
            "DELETE FROM sessions WHERE person = ?1 AND number != ?2",
            params![person, but],
        )
        .map(drop)
    }

    /// The sessions of the one who asks.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn sessions(&self, by: SessionId, now: Moment) -> Result<Vec<SessionInfo>, AccessError> {
        let asker = self.session_of(by, now)?;
        let all = self.many(
            "SELECT number, made, seen FROM sessions WHERE person = ?1 ORDER BY number",
            [asker.id],
            |row| {
                let id = row.get(0)?;
                Ok(SessionInfo {
                    id,
                    made: row.get(1)?,
                    seen: row.get(2)?,
                    current: id == by,
                })
            },
        )?;
        Ok(all
            .into_iter()
            .filter(|one| session_works(one.made, one.seen, now))
            .collect())
    }

    /// Ends the session that asks.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn sign_out(&self, by: SessionId, now: Moment) -> Result<(), AccessError> {
        self.session_of(by, now)?;
        self.run("DELETE FROM sessions WHERE number = ?1", [by])?;
        Ok(())
    }

    /// Ends every other session of the one who asks. It never asks for the password.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn sign_out_others(&self, by: SessionId, now: Moment) -> Result<(), AccessError> {
        let asker = self.asker(by, now)?;
        self.end_other_sessions(asker.id, by)?;
        Ok(self.record(now, &asker.name, What::SignedOut, &asker.name)?)
    }

    /// Ends every session, for a panel that cannot know who had its port while it was down.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn end_all_sessions(&self) -> Result<(), StoreError> {
        self.run("DELETE FROM sessions", []).map(drop)
    }

    /// Begins setting up an authenticator app: a new secret, shown this once. Nothing changes until
    /// [`Change::finish_authenticator`] gets a code of it.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn begin_authenticator(
        &self,
        by: SessionId,
        vault: &Vault,
        now: Moment,
    ) -> Result<AuthenticatorSecret, AccessError> {
        let asker = self.session_of(by, now)?;
        if must_confirm(asker.confirmed, now) {
            return Err(AccessError::NeedsConfirm);
        }
        let new = AuthenticatorSecret::fresh()?;
        let sealed = vault.seal(place("authenticator_new", asker.id), new.secret())?;
        self.run(
            "UPDATE people SET authenticator_new = ?2 WHERE number = ?1",
            params![asker.id, sealed],
        )?;
        Ok(new)
    }

    /// Takes the new secret into use when the code is one of it. Other sessions end.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn finish_authenticator(
        &self,
        by: SessionId,
        vault: &Vault,
        code: &AppCode,
        now: Moment,
    ) -> Result<(), AccessError> {
        let asker = self.session_of(by, now)?;
        if must_confirm(asker.confirmed, now) {
            return Err(AccessError::NeedsConfirm);
        }
        let (new, _) = self
            .authenticator(vault, asker.id, "authenticator_new")?
            .ok_or(AccessError::NotBegun)?;
        if !self.code_fits(vault, asker.id, "authenticator_new", code, now)? {
            return Err(AccessError::WrongCode);
        }
        let sealed = vault.seal(place("authenticator", asker.id), new.secret())?;
        self.run(
            "UPDATE people SET authenticator = ?2, authenticator_new = NULL WHERE number = ?1",
            params![asker.id, sealed],
        )?;
        self.end_other_sessions(asker.id, by)?;
        Ok(self.record(now, &asker.name, What::AuthenticatorSet, &asker.name)?)
    }

    /// Takes away the authenticator app of the one who asks. Other sessions end.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn remove_authenticator(&self, by: SessionId, now: Moment) -> Result<(), AccessError> {
        let asker = self.important(by, Role::Viewer, now)?;
        if self.authenticator_required()? {
            return Err(AccessError::AuthenticatorRequired);
        }
        self.run(
            "UPDATE people SET authenticator = NULL, authenticator_new = NULL WHERE number = ?1",
            [asker.id],
        )?;
        self.end_other_sessions(asker.id, by)?;
        Ok(self.record(now, &asker.name, What::AuthenticatorRemoved, &asker.name)?)
    }
}

/// Where the secret of an authenticator app is sealed.
fn place(column: &'static str, person: PersonId) -> secret::Place {
    secret::Place::new("people", column, person.0)
}

/// What a session knows after its password was checked.
struct Tried {
    person: PersonId,
    name: String,
    /// How many wrong ones there are with this one.
    tries: u32,
    /// The password of the database that was right, or nothing.
    right: Option<Vec<u8>>,
}

impl Store {
    /// Signs in with a name and a password, and with the code of the authenticator app when the
    /// person has one.
    ///
    /// # Errors
    /// `Wrong`, `Wait` or `Busy`, or what could not be done.
    pub fn sign_in(
        &mut self,
        gate: &Gate,
        vault: &Vault,
        ask: SignIn<'_>,
        now: Moment,
    ) -> Result<SignedIn, AccessError> {
        // Taken first: nobody is counted who cannot be served.
        let turn = gate.enter()?;
        let name = Name::counted_as(ask.name);
        let device = ask.device.map(DeviceToken::hash);
        let first = self.change(|change| {
            let kept = change.kept(&name)?;
            let known = match (&kept, device) {
                (Some(kept), Some(hash)) => change
                    .one(
                        "SELECT 1 FROM devices WHERE hash = ?1 AND person = ?2",
                        params![hash.0, kept.person],
                        |_| Ok(()),
                    )?
                    .map(|()| hash),
                _ => None,
            };
            let counter = known.map_or(Counter::Name(&name), Counter::Device);
            let count = change.count(counter, now)?;
            Ok::<_, AccessError>(count.map(|tries| (kept, known, tries)))
        })?;
        let (kept, known, tries) = first.map_err(AccessError::Wait)?;
        let hashed = kept.as_ref().and_then(|kept| kept.hashed.as_ref());
        let right = turn.is(ask.password, hashed)?;
        drop(turn);
        let counter = known.map_or(Counter::Name(&name), Counter::Device);
        // A refusal is returned from inside as `Ok`, so that what was written about it stays.
        self.change(|change| {
            // The person, unless they are gone or their password changed while it was computed.
            let now_kept = change.kept(&name)?;
            let same = now_kept.filter(|now_kept| {
                right
                    && now_kept.hashed.as_ref().map(|hashed| &hashed.hash)
                        == hashed.map(|hashed| &hashed.hash)
            });
            let Some(person) = same else {
                if tries > FREE_TRIES {
                    let about = kept.as_ref().map_or("a name nobody has", |k| &k.name);
                    change.record(now, "", What::WrongTry, about)?;
                }
                return Ok(Err(AccessError::Wrong));
            };
            if change.has_authenticator(person.person)? {
                let Some(code) = ask.code else {
                    change.take_back(counter)?;
                    return Ok(Ok(SignedIn::NeedsCode));
                };
                if !change.code_fits(vault, person.person, "authenticator", code, now)? {
                    change.record(now, "", What::WrongCode, &person.name)?;
                    return Ok(Err(AccessError::Wrong));
                }
            }
            match counter {
                Counter::Name(name) => change.run("DELETE FROM tries WHERE name = ?1", [name])?,
                Counter::Device(_) => 0,
            };
            let start = change.begin_session(person.person, ask.device, now)?;
            change.record(now, &person.name, What::SignedIn, &person.name)?;
            Ok::<_, AccessError>(Ok(SignedIn::Session(start)))
        })?
    }

    /// Who sends this token, when the session still works. It writes "last used" at most once an
    /// hour for one session.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn session(
        &mut self,
        token: &SessionToken,
        now: Moment,
    ) -> Result<Option<Signed>, StoreError> {
        let found = self.read_one(
            "SELECT s.number, p.number, p.name, p.role, p.authenticator IS NOT NULL,
                    (SELECT authenticator_required FROM panel), s.made, s.seen
             FROM sessions s JOIN people p ON p.number = s.person WHERE s.hash = ?1",
            [token.hash().0],
            |row| {
                let authenticator = row.get(4)?;
                let signed = Signed {
                    session: row.get(0)?,
                    person: row.get(1)?,
                    name: row.get(2)?,
                    role: row.get(3)?,
                    authenticator,
                    must_set_up: row.get::<_, bool>(5)? && !authenticator,
                };
                Ok((signed, row.get(6)?, row.get(7)?))
            },
        )?;
        let Some((signed, made, seen)) = found else {
            return Ok(None);
        };
        if !session_works(made, seen, now) {
            return Ok(None);
        }
        if now.since(seen) >= SEEN_EVERY {
            self.change(|change| {
                change.run(
                    "UPDATE sessions SET seen = ?2 WHERE number = ?1",
                    params![signed.session, now],
                )?;
                change.run(
                    "UPDATE people SET seen = ?2 WHERE number = ?1",
                    params![signed.person, now],
                )
            })?;
        }
        Ok(Some(signed))
    }

    /// Checks the password of the person of a session, counted on that session.
    fn try_password(
        &mut self,
        turn: &Place<'_>,
        by: SessionId,
        password: &Password,
        now: Moment,
    ) -> Result<Tried, AccessError> {
        let counted = self.change(|change| {
            let asker = change.session_of(by, now)?;
            let tries: Option<u32> = change.one(
                "UPDATE sessions SET wrong = wrong + 1 WHERE number = ?1 RETURNING wrong",
                [by],
                |row| row.get(0),
            )?;
            let tries = tries.ok_or(AccessError::SignedOut)?;
            if tries > FREE_TRIES {
                change.run("DELETE FROM sessions WHERE number = ?1", [by])?;
                return Ok::<_, AccessError>(None);
            }
            let kept = change.kept(&asker.name)?.ok_or(AccessError::SignedOut)?;
            Ok(Some((kept, tries)))
        })?;
        let (kept, tries) = counted.ok_or(AccessError::SignedOut)?;
        let right = turn.is(password, kept.hashed.as_ref())?;
        Ok(Tried {
            person: kept.person,
            name: kept.name,
            tries,
            right: kept.hashed.filter(|_| right).map(|hashed| hashed.hash),
        })
    }

    /// Gives the password again, and the code when there is one, before an important act. Five wrong
    /// ones end the session.
    ///
    /// # Errors
    /// `Wrong`, `SignedOut` or `Busy`, or what could not be done.
    pub fn confirm(
        &mut self,
        gate: &Gate,
        vault: &Vault,
        by: SessionId,
        password: &Password,
        code: Option<&AppCode>,
        now: Moment,
    ) -> Result<Confirmed, AccessError> {
        let turn = gate.enter()?;
        let tried = self.try_password(&turn, by, password, now)?;
        drop(turn);
        self.change(|change| {
            change.session_of(by, now)?;
            let mut right = tried.right.is_some();
            if right && change.has_authenticator(tried.person)? {
                let Some(code) = code else {
                    change.run(
                        "UPDATE sessions SET wrong = max(wrong - 1, 0) WHERE number = ?1",
                        [by],
                    )?;
                    return Ok(Ok(Confirmed::NeedsCode));
                };
                right = change.code_fits(vault, tried.person, "authenticator", code, now)?;
                if !right {
                    change.record(now, "", What::WrongCode, &tried.name)?;
                }
            }
            if !right {
                change.end_after_five(by, &tried, now)?;
                return Ok(Err(AccessError::Wrong));
            }
            change.run(
                "UPDATE sessions SET wrong = 0, confirmed = ?2 WHERE number = ?1",
                params![by, now],
            )?;
            Ok::<_, AccessError>(Ok(Confirmed::Yes))
        })?
    }

    /// Changes the password of the person of this session, with the old one. Their other sessions
    /// end. Answers with their keys, which stay; the page offers to end them.
    ///
    /// # Errors
    /// `Wrong`, `SignedOut`, `NeedsAuthenticator` or `Busy`, or what could not be done.
    pub fn change_password(
        &mut self,
        gate: &Gate,
        by: SessionId,
        old: &Password,
        new: &NewPassword,
        now: Moment,
    ) -> Result<Vec<KeyInfo>, AccessError> {
        let turn = gate.enter()?;
        self.change(|change| change.asker(by, now).map(drop))?;
        let tried = self.try_password(&turn, by, old, now)?;
        let Some(old_hash) = &tried.right else {
            self.change(|change| change.end_after_five(by, &tried, now))?;
            return Err(AccessError::Wrong);
        };
        let hashed = turn.hash(new)?;
        drop(turn);
        self.change(|change| {
            change.asker(by, now)?;
            let kept = change.kept(&tried.name)?.and_then(|kept| kept.hashed);
            if kept.map(|kept| kept.hash).as_ref() != Some(old_hash) {
                return Err(AccessError::Wrong);
            }
            change.set_password(tried.person, &hashed)?;
            change.run("UPDATE sessions SET wrong = 0 WHERE number = ?1", [by])?;
            change.end_other_sessions(tried.person, by)?;
            change.run("DELETE FROM links WHERE person = ?1", [tried.person])?;
            change.record(now, &tried.name, What::PasswordChanged, &tried.name)?;
            Ok(change.keys_of(tried.person, now)?)
        })
    }
}

impl Change<'_> {
    fn end_after_five(&self, by: SessionId, tried: &Tried, now: Moment) -> Result<(), StoreError> {
        if tried.tries < FREE_TRIES {
            return Ok(());
        }
        self.run("DELETE FROM sessions WHERE number = ?1", [by])?;
        self.record(now, "", What::SessionEnded, &tried.name)
    }
}
