//! The original documents of managed apps, sealed because Compose and dotenv can hold secrets.

use rusqlite::params;

use super::{Change, Number, StoreError};

impl Change<'_> {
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
