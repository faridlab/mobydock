//! The tables, step by step. A step that has been in a release is never changed; a change is a new
//! step at the end. The database counts the steps it has had.

use std::path::Path;

use rusqlite::{Connection, TransactionBehavior};

use super::{database, StoreError};

pub(super) const STEPS: &[&str] = &[
    "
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
",
    "
    -- Roles are 0 viewer, 1 operator, 2 admin, 3 owner. Moments are seconds since 1970.
    CREATE TABLE people (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        role INTEGER NOT NULL CHECK (role BETWEEN 0 AND 3),
        -- No password: invited, and the link is not used yet.
        password_hash BLOB,
        password_salt BLOB,
        password_memory INTEGER,
        password_passes INTEGER,
        password_lanes INTEGER,
        -- The secrets of an authenticator app, sealed: the one in use, and one being set up.
        authenticator BLOB,
        authenticator_new BLOB,
        authenticator_step INTEGER NOT NULL DEFAULT 0,
        seen INTEGER
    ) STRICT;
    CREATE TABLE sessions (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        hash BLOB NOT NULL UNIQUE,
        person INTEGER NOT NULL REFERENCES people ON DELETE CASCADE,
        made INTEGER NOT NULL,
        seen INTEGER NOT NULL,
        confirmed INTEGER NOT NULL,
        -- Confirmations that were wrong, and those whose password is being computed.
        wrong INTEGER NOT NULL DEFAULT 0,
        trying INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    -- Browsers that signed in once, each with its own count of wrong tries.
    CREATE TABLE devices (
        hash BLOB PRIMARY KEY,
        person INTEGER NOT NULL REFERENCES people ON DELETE CASCADE,
        made INTEGER NOT NULL,
        wrong INTEGER NOT NULL DEFAULT 0,
        last INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    -- Wrong tries of names that were typed, whether somebody has them or not. No name is kept: each
    -- is counted in one of 65,536 buckets, chosen with a key that is sealed in `panel`.
    CREATE TABLE tries (
        bucket INTEGER PRIMARY KEY CHECK (bucket BETWEEN 0 AND 65535),
        wrong INTEGER NOT NULL,
        last INTEGER NOT NULL
    ) STRICT;
    -- Links that work once. No person: the first owner. No maker: made in the terminal.
    CREATE TABLE links (
        hash BLOB PRIMARY KEY,
        person INTEGER REFERENCES people ON DELETE CASCADE,
        maker INTEGER REFERENCES people ON DELETE CASCADE,
        ends INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE keys (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        person INTEGER NOT NULL REFERENCES people ON DELETE CASCADE,
        name TEXT NOT NULL,
        role INTEGER NOT NULL CHECK (role BETWEEN 0 AND 1),
        hash BLOB NOT NULL UNIQUE,
        made INTEGER NOT NULL,
        ends INTEGER NOT NULL,
        used INTEGER
    ) STRICT;
    -- The settings of the panel that are changed on the page.
    CREATE TABLE panel (
        one INTEGER PRIMARY KEY CHECK (one = 1),
        authenticator_required INTEGER NOT NULL,
        tries_key BLOB
    ) STRICT;
    INSERT INTO panel VALUES (1, 0, NULL);
    CREATE TABLE activity (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        -- 0 changes, 1 signing in, 2 wrong tries: each has its own limit, so that what strangers
        -- cause cannot push out the rest.
        kind INTEGER NOT NULL,
        -- Who did it, as JSON; none for somebody unknown.
        by TEXT,
        what TEXT NOT NULL,
        about TEXT NOT NULL,
        -- Whose key, when it is about one.
        person TEXT NOT NULL
    ) STRICT;
    CREATE INDEX activity_kept ON activity (kind, number);
",
    "
    -- Addresses that a person added; those of a settings file stay in that file.
    CREATE TABLE addresses (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        stack INTEGER NOT NULL REFERENCES stacks ON DELETE CASCADE,
        service TEXT NOT NULL,
        port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535)
    ) STRICT;
    -- Who holds each name, and the containers it led to when they were last seen (JSON). No stack:
    -- the name became free, and waits for a person to say who gets it.
    CREATE TABLE names (
        name TEXT PRIMARY KEY,
        stack INTEGER REFERENCES stacks ON DELETE SET NULL,
        service TEXT NOT NULL,
        port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
        upstreams TEXT NOT NULL
    ) STRICT;
    -- Public names on their way to a certificate. `told`: a person said that the name leads here.
    -- `given`: when the name was first given to Caddy, which stays so.
    CREATE TABLE certificates (
        name TEXT PRIMARY KEY,
        told INTEGER NOT NULL DEFAULT 0,
        given INTEGER
    ) STRICT;
",
    "
    CREATE TABLE apps (
        stack INTEGER PRIMARY KEY REFERENCES stacks ON DELETE CASCADE,
        files BLOB NOT NULL
    ) STRICT;
",
    "
    CREATE TABLE app_variables (
        stack INTEGER PRIMARY KEY REFERENCES apps(stack) ON DELETE CASCADE,
        sealed BLOB NOT NULL
    ) STRICT;
",
];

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
    fn a_database_with_stacks_and_a_key_gets_the_tables_of_the_people() {
        let path = Path::new("memory");
        let mut connection = Connection::open_in_memory().unwrap();
        migrate(&mut connection, path, &STEPS[..1]).unwrap();
        connection
            .execute_batch(
                "INSERT INTO stacks (folder, file, environment, name)
                    VALUES ('/srv/shop', 'orcargo.yaml', 'dev', 'shop');
                 INSERT INTO key_check VALUES (1, 'file', x'', x'01');",
            )
            .unwrap();
        migrate(&mut connection, path, &STEPS[..2]).unwrap();
        for (table, rows) in [("stacks", 1), ("key_check", 1), ("people", 0), ("panel", 1)] {
            assert_eq!(count(&connection, table).unwrap(), rows, "{table}");
        }
        // The program before this step leaves such a database alone.
        let error = migrate(&mut connection, path, &STEPS[..1]).unwrap_err();
        assert!(
            matches!(error, StoreError::Newer { found: 2, .. }),
            "{error}"
        );
    }

    #[test]
    fn a_database_of_the_release_with_people_gets_the_tables_of_the_gateway() {
        let path = Path::new("memory");
        let mut connection = Connection::open_in_memory().unwrap();
        migrate(&mut connection, path, &STEPS[..2]).unwrap();
        connection
            .execute_batch(
                "INSERT INTO stacks (folder, file, environment, name)
                    VALUES ('/srv/shop', 'orcargo.yaml', 'dev', 'shop');
                 INSERT INTO people (name, role) VALUES ('ann', 3);
                 INSERT INTO activity (at, kind, what, about, person)
                    VALUES (1, 0, 'stack_added', '1: shop dev', '');",
            )
            .unwrap();
        migrate(&mut connection, path, &STEPS[..3]).unwrap();
        for (table, rows) in [
            ("stacks", 1),
            ("people", 1),
            ("activity", 1),
            ("addresses", 0),
            ("names", 0),
        ] {
            assert_eq!(count(&connection, table).unwrap(), rows, "{table}");
        }
        // There is no way back: the release before leaves such a database alone.
        let error = migrate(&mut connection, path, &STEPS[..2]).unwrap_err();
        assert!(
            matches!(error, StoreError::Newer { found: 3, .. }),
            "{error}"
        );
        migrate(&mut connection, path, STEPS).unwrap();
        assert_eq!(count(&connection, "stacks").unwrap(), 1);
        assert_eq!(count(&connection, "apps").unwrap(), 0);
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
