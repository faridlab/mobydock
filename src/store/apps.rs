//! The original documents of managed apps, sealed because Compose and dotenv can hold secrets.

use rusqlite::{params, Connection, OptionalExtension as _};

use super::{database, Change, Number, Store, StoreError};

fn managed(connection: &Connection, stack: Number) -> rusqlite::Result<bool> {
    connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM apps WHERE stack = ?1)",
        [stack.0],
        |row| row.get(0),
    )
}

fn variables(connection: &Connection, stack: Number) -> rusqlite::Result<Option<Vec<u8>>> {
    connection
        .query_row(
            "SELECT sealed FROM app_variables WHERE stack = ?1",
            [stack.0],
            |row| row.get(0),
        )
        .optional()
}

impl Store {
    pub(crate) fn managed_app(&self, stack: Number) -> Result<bool, StoreError> {
        managed(&self.connection, stack).map_err(database(&self.path))
    }

    pub(crate) fn app_variables(&self, stack: Number) -> Result<Option<Vec<u8>>, StoreError> {
        variables(&self.connection, stack).map_err(database(&self.path))
    }
}

impl Change<'_> {
    pub(crate) fn managed_app(&self, stack: Number) -> Result<bool, StoreError> {
        managed(&self.transaction, stack).map_err(|error| self.error(error))
    }

    pub(crate) fn app_variables(&self, stack: Number) -> Result<Option<Vec<u8>>, StoreError> {
        variables(&self.transaction, stack).map_err(|error| self.error(error))
    }

    pub(crate) fn keep_variables(&self, stack: Number, sealed: &[u8]) -> Result<(), StoreError> {
        self.transaction
            .execute(
                "INSERT INTO app_variables (stack, sealed) VALUES (?1, ?2)
             ON CONFLICT (stack) DO UPDATE SET sealed = excluded.sealed",
                params![stack.0, sealed],
            )
            .map_err(|error| self.error(error))?;
        Ok(())
    }

    pub(crate) fn keep_app(&self, stack: Number, files: &[u8]) -> Result<(), StoreError> {
        self.transaction
            .execute(
                "INSERT INTO apps (stack, files) VALUES (?1, ?2)",
                params![stack.0, files],
            )
            .map_err(|error| self.error(error))?;
        Ok(())
    }
}
