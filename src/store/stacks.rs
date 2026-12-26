//! The rows of the list of stacks.

use std::fmt;
use std::path::PathBuf;

use rusqlite::{params, Connection, OptionalExtension as _};
use serde::Serialize;

use super::{database, Change, Store, StoreError};

/// The number of a stack in the list. It stays the same for ever and is never given to another one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(transparent)]
pub struct Number(pub i64);

impl fmt::Display for Number {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

/// A stack as it was added.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    /// Its number.
    pub number: Number,
    /// The folder of its settings file.
    pub folder: PathBuf,
    /// The name of the settings file in that folder.
    pub file: String,
    /// The environment in the settings file.
    pub environment: String,
    /// The name the settings file gave it then.
    pub name: String,
}

fn all(connection: &Connection) -> rusqlite::Result<Vec<Entry>> {
    connection
        .prepare("SELECT number, folder, file, environment, name FROM stacks ORDER BY number")?
        .query_map([], |row| {
            Ok(Entry {
                number: Number(row.get(0)?),
                folder: row.get::<_, String>(1)?.into(),
                file: row.get(2)?,
                environment: row.get(3)?,
                name: row.get(4)?,
            })
        })?
        .collect()
}

impl Store {
    /// Every stack of the list, the first added first.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn stacks(&self) -> Result<Vec<Entry>, StoreError> {
        all(&self.connection).map_err(database(&self.path))
    }
}

impl Change<'_> {
    /// Every stack of the list, as this change sees it.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn stacks(&self) -> Result<Vec<Entry>, StoreError> {
        all(&self.transaction).map_err(|source| self.error(source))
    }

    /// Adds a stack. `Err` of the inner result is the number that has this folder and environment
    /// already.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn add_stack(
        &self,
        folder: &str,
        file: &str,
        environment: &str,
        name: &str,
    ) -> Result<Result<Number, Number>, StoreError> {
        let there = self
            .transaction
            .query_row(
                "SELECT number FROM stacks WHERE folder = ?1 AND environment = ?2",
                params![folder, environment],
                |row| row.get(0).map(Number),
            )
            .optional()
            .map_err(|source| self.error(source))?;
        if let Some(number) = there {
            return Ok(Err(number));
        }
        self.transaction
            .execute(
                "INSERT INTO stacks (folder, file, environment, name) VALUES (?1, ?2, ?3, ?4)",
                params![folder, file, environment, name],
            )
            .map_err(|source| self.error(source))?;
        Ok(Ok(Number(self.transaction.last_insert_rowid())))
    }

    /// Whether the list has a stack with this number.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn has_stack(&self, number: Number) -> Result<bool, StoreError> {
        self.transaction
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM stacks WHERE number = ?1)",
                [number.0],
                |row| row.get(0),
            )
            .map_err(|source| self.error(source))
    }

    /// Takes a stack from the list. Nothing of the stack itself is touched.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn remove_stack(&self, number: Number) -> Result<(), StoreError> {
        self.transaction
            .execute("DELETE FROM stacks WHERE number = ?1", [number.0])
            .map(drop)
            .map_err(|source| self.error(source))
    }
}
