//! The tables, step by step. A step that has been in a release is never changed; a change is a new
//! step at the end. The database counts the steps it has had.

use std::path::Path;

use rusqlite::{Connection, TransactionBehavior};

use super::{database, StoreError};

pub(super) const STEPS: &[&str] = &["
    CREATE TABLE stacks (
        -- AUTOINCREMENT: the number of a removed stack is never given to another one.
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        folder TEXT NOT NULL,
        file TEXT NOT NULL,
        environment TEXT NOT NULL,
        name TEXT NOT NULL,
        UNIQUE (folder, environment)
    ) STRICT;
    -- How the key of the sealed secrets is found, and a sealed value that tells whether it is right.
    CREATE TABLE key_check (
        one INTEGER PRIMARY KEY CHECK (one = 1),
        source TEXT NOT NULL,
        salt BLOB NOT NULL,
        sealed BLOB NOT NULL
    ) STRICT;
"];

fn version(connection: &Connection) -> rusqlite::Result<i64> {
    connection.pragma_query_value(None, "user_version", |row| row.get(0))
}

/// How many of the steps the database has had, when this program knows them all.
fn had(connection: &Connection, path: &Path, steps: &[&str]) -> Result<usize, StoreError> {
    let found = version(connection).map_err(database(path))?;
    usize::try_from(found)
        .ok()
        .filter(|had| *had <= steps.len())
        .ok_or_else(|| StoreError::Newer {
            path: path.to_owned(),
            found,
            known: steps.len(),
        })
}

pub(super) fn refuse_newer(
    connection: &Connection,
    path: &Path,
    steps: &[&str],
) -> Result<(), StoreError> {
    had(connection, path, steps).map(drop)
}

/// Takes every step the database has not had, each one whole or not at all.
pub(super) fn migrate(
    connection: &mut Connection,
    path: &Path,
    steps: &[&str],
) -> Result<(), StoreError> {
    // Most of the time there is nothing to do, and then nobody has to wait for the right to write.
    while had(connection, path, steps)? < steps.len() {
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database(path))?;
        // Another program may have taken the step while this one waited.
        let done = had(&transaction, path, steps)?;
        let Some(step) = steps.get(done) else { break };
        let next = version(&transaction)
            .map_err(database(path))?
            .saturating_add(1);
        transaction.execute_batch(step).map_err(database(path))?;
        transaction
            .pragma_update(None, "user_version", next)
            .map_err(database(path))?;
        transaction.commit().map_err(database(path))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &[&str] = &["CREATE TABLE a (x); INSERT INTO a VALUES (1);"];

    fn count(connection: &Connection, table: &str) -> rusqlite::Result<i64> {
        connection.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
            row.get(0)
        })
    }

    #[test]
    fn a_database_of_an_earlier_program_gets_the_new_steps_and_keeps_its_rows() {
        let path = Path::new("memory");
        let mut connection = Connection::open_in_memory().unwrap();
        migrate(&mut connection, path, OLD).unwrap();
        let new = [OLD[0], "CREATE TABLE b (y);"];
        migrate(&mut connection, path, &new).unwrap();
        migrate(&mut connection, path, &new).unwrap();
        assert_eq!(version(&connection).unwrap(), 2);
        assert_eq!(count(&connection, "a").unwrap(), 1);
        assert_eq!(count(&connection, "b").unwrap(), 0);
        // The earlier program now finds a newer database, and leaves it alone.
        let error = migrate(&mut connection, path, OLD).unwrap_err();
        assert!(
            matches!(error, StoreError::Newer { found: 2, .. }),
            "{error}"
        );
    }

    #[test]
    fn a_step_that_fails_leaves_nothing_of_itself() {
        let path = Path::new("memory");
        let mut connection = Connection::open_in_memory().unwrap();
        let broken = [
            OLD[0],
            "CREATE TABLE b (y); INSERT INTO nowhere VALUES (1);",
        ];
        migrate(&mut connection, path, &broken).unwrap_err();
        assert_eq!(version(&connection).unwrap(), 1);
        assert!(count(&connection, "b").is_err());
        assert_eq!(count(&connection, "a").unwrap(), 1);
    }
}
