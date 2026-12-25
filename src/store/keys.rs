//! Keys for programs: each has a name, a role, an end, and the person it belongs to.

use rusqlite::{params, Row};
use serde::Serialize;

use super::{AccessError, Change, Store, StoreError, What};
use crate::asker::Role;
use crate::people::{
    key_end, ApiKey, KeyId, KeyName, Moment, PersonId, SessionId, HIGHEST_KEY_ROLE, SEEN_EVERY,
};

/// A key, as it is listed. The key itself is not kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyInfo {
    /// Its number.
    pub id: KeyId,
    /// The person it belongs to.
    pub person: PersonId,
    /// Their name.
    pub person_name: String,
    /// Its name.
    pub name: String,
    /// Its role.
    pub role: Role,
    /// When it was made.
    pub made: Moment,
    /// When it ends.
    pub ends: Moment,
    /// When it was last used, within an hour.
    pub used: Option<Moment>,
}

/// Who sends a key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyHolder {
    /// The key.
    pub key: KeyId,
    /// The name of the key.
    pub name: String,
    /// The person it belongs to.
    pub person: PersonId,
    /// Their name.
    pub person_name: String,
    /// What the key may do.
    pub role: Role,
}

const KEYS: &str = "SELECT k.number, k.person, p.name, k.name, k.role, k.made, k.ends, k.used, \
                    p.role FROM keys k JOIN people p ON p.number = k.person";

/// A key and the role of its person.
fn key(row: &Row<'_>) -> rusqlite::Result<(KeyInfo, Role)> {
    let info = KeyInfo {
        id: row.get(0)?,
        person: row.get(1)?,
        person_name: row.get(2)?,
        name: row.get(3)?,
        role: row.get(4)?,
        made: row.get(5)?,
        ends: row.get(6)?,
        used: row.get(7)?,
    };
    Ok((info, row.get(8)?))
}

impl Change<'_> {
    /// Makes a key that belongs to the one who asks, and answers with it, this once. Without a
    /// number of days it lasts 90.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn make_key(
        &self,
        by: SessionId,
        name: &KeyName,
        role: Role,
        days: Option<u16>,
        now: Moment,
    ) -> Result<(KeyId, ApiKey, Moment), AccessError> {
        let asker = self.important(by, Role::Operator, now)?;
        if role > HIGHEST_KEY_ROLE || role > asker.role {
            return Err(AccessError::KeyRole);
        }
        let ends = key_end(now, days).ok_or(AccessError::KeyDays)?;
        let new = ApiKey::fresh()?;
        self.run("DELETE FROM keys WHERE ends <= ?1", [now])?;
        self.run(
            "INSERT INTO keys (person, name, role, hash, made, ends)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![asker.id, name.text(), role, new.hash().0, now, ends],
        )?;
        let id = KeyId(self.added());
        let about = format!("{role}: {}", name.text());
        self.record_of(
            now,
            Some(&asker.asker()),
            What::KeyMade,
            &about,
            &asker.name,
        )?;
        Ok((id, new, ends))
    }

    pub(super) fn keys_of(
        &self,
        person: PersonId,
        now: Moment,
    ) -> Result<Vec<KeyInfo>, StoreError> {
        let all = self.many(
            &format!("{KEYS} WHERE k.person = ?1 AND k.ends > ?2 ORDER BY k.number"),
            params![person, now],
            key,
        )?;
        Ok(all.into_iter().map(|(info, _)| info).collect())
    }

    /// The keys of the one who asks; for an admin or an owner also those of the people they manage.
    ///
    /// # Errors
    /// Why it is refused.
    pub fn keys(&self, by: SessionId, now: Moment) -> Result<Vec<KeyInfo>, AccessError> {
        let asker = self.asker(by, now)?;
        let all = self.many(
            &format!("{KEYS} WHERE k.ends > ?1 ORDER BY k.number"),
            [now],
            key,
        )?;
        Ok(all
            .into_iter()
            .filter(|(info, owner)| info.person == asker.id || asker.role.manages(*owner))
            .map(|(info, _)| info)
            .collect())
    }

    /// Ends a key. One's own without the password; that of somebody else is an important act.
    ///
    /// # Errors
    /// `NotFound` also for a key that the one who asks may not see.
    pub fn end_key(&self, by: SessionId, id: KeyId, now: Moment) -> Result<(), AccessError> {
        let asker = self.asker(by, now)?;
        let (info, _) = self
            .one(&format!("{KEYS} WHERE k.number = ?1"), [id], key)?
            .filter(|(info, owner)| info.person == asker.id || asker.role.manages(*owner))
            .ok_or(AccessError::NotFound)?;
        if info.person != asker.id {
            self.important(by, Role::Admin, now)?;
        }
        self.run("DELETE FROM keys WHERE number = ?1", [id])?;
        let about = format!("{}: {}", info.role, info.name);
        Ok(self.record_of(
            now,
            Some(&asker.asker()),
            What::KeyEnded,
            &about,
            &info.person_name,
        )?)
    }
}

impl Store {
    /// Who sends this key, when it still works. It writes "last used" at most once an hour for one
    /// key.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn key(&mut self, given: &ApiKey, now: Moment) -> Result<Option<KeyHolder>, StoreError> {
        // While an authenticator app is required, the keys of who has none get no answer.
        let answered = format!(
            "{KEYS} WHERE k.hash = ?1 AND (p.authenticator IS NOT NULL
                OR NOT (SELECT authenticator_required FROM panel))"
        );
        let found = self.read_one(&answered, [given.hash().0], key)?;
        let works = found.filter(|(info, owner)| info.ends > now && info.role <= *owner);
        let Some((info, _)) = works else {
            return Ok(None);
        };
        if info.used.is_none_or(|used| now.since(used) >= SEEN_EVERY) {
            self.change(|change| {
                change.run(
                    "UPDATE keys SET used = ?2 WHERE number = ?1",
                    params![info.id, now],
                )
            })?;
        }
        Ok(Some(KeyHolder {
            key: info.id,
            name: info.name,
            person: info.person,
            person_name: info.person_name,
            role: info.role,
        }))
    }
}
