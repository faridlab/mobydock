//! The rows of the gateway: the addresses a person added, who holds each name, and which public
//! names were given to Caddy.

use std::collections::BTreeMap;
use std::num::NonZeroU16;

use rusqlite::types::Type;
use rusqlite::{params, Connection, OptionalExtension as _, Row};

use super::{database, Change, Number, Store, StoreError};
use crate::gateway::name::Name;
use crate::gateway::plan::Held;

/// An address that a person added.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Added {
    /// Its number, which is never given to another one.
    pub number: i64,
    /// The name.
    pub name: Name,
    /// The stack.
    pub stack: Number,
    /// The service of its Compose file.
    pub service: String,
    /// The port inside its containers.
    pub port: NonZeroU16,
}

/// A public name on its way to a certificate.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Certificate {
    /// Whether a person said that the name leads here.
    pub told: bool,
    /// When it was first given to Caddy, in seconds since 1970.
    pub given: Option<u64>,
}

fn certificates(connection: &Connection) -> rusqlite::Result<BTreeMap<Name, Certificate>> {
    connection
        .prepare("SELECT name, told, given FROM certificates")?
        .query_map([], |row| {
            let certificate = Certificate {
                told: row.get(1)?,
                given: row
                    .get::<_, Option<i64>>(2)?
                    .map(|at| at.max(0).unsigned_abs()),
            };
            Ok((name(row, 0)?, certificate))
        })?
        .collect()
}

/// A value that this program did not write, such as a name it refuses.
fn odd(column: usize, why: impl Into<Box<dyn std::error::Error + Send + Sync>>) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(column, Type::Text, why.into())
}

fn name(row: &Row<'_>, column: usize) -> rusqlite::Result<Name> {
    Name::parse(&row.get::<_, String>(column)?).map_err(|error| odd(column, error))
}

fn added(connection: &Connection) -> rusqlite::Result<Vec<Added>> {
    connection
        .prepare("SELECT number, name, stack, service, port FROM addresses ORDER BY number")?
        .query_map([], |row| {
            Ok(Added {
                number: row.get(0)?,
                name: name(row, 1)?,
                stack: Number(row.get(2)?),
                service: row.get(3)?,
                port: row.get(4)?,
            })
        })?
        .collect()
}

fn held(connection: &Connection) -> rusqlite::Result<Vec<Held>> {
    connection
        .prepare("SELECT name, stack, service, port, upstreams FROM names ORDER BY name")?
        .query_map([], |row| {
            Ok(Held {
                name: name(row, 0)?,
                stack: row.get::<_, Option<i64>>(1)?.map(Number),
                service: row.get(2)?,
                port: row.get(3)?,
                upstreams: serde_json::from_str(&row.get::<_, String>(4)?)
                    .map_err(|error| odd(4, error))?,
            })
        })?
        .collect()
}

impl Store {
    /// The addresses a person added, the first one first.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn added_addresses(&self) -> Result<Vec<Added>, StoreError> {
        added(&self.connection).map_err(database(&self.path))
    }

    /// Who holds each name.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn held_names(&self) -> Result<Vec<Held>, StoreError> {
        held(&self.connection).map_err(database(&self.path))
    }

    /// The public names that a person spoke for or that were given to Caddy.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn certificates(&self) -> Result<BTreeMap<Name, Certificate>, StoreError> {
        certificates(&self.connection).map_err(database(&self.path))
    }
}

impl Change<'_> {
    /// Adds an address. Gives nothing when the name was added already.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn add_address(
        &self,
        name: &Name,
        stack: Number,
        service: &str,
        port: NonZeroU16,
    ) -> Result<Option<i64>, StoreError> {
        let number = self
            .transaction
            .query_row(
                "INSERT INTO addresses (name, stack, service, port) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (name) DO NOTHING RETURNING number",
                params![name.as_str(), stack.0, service, port],
                |row| row.get(0),
            )
            .optional();
        number.map_err(|source| self.error(source))
    }

    /// Takes an added address away.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn remove_address(&self, name: &Name) -> Result<(), StoreError> {
        self.transaction
            .execute("DELETE FROM addresses WHERE name = ?1", [name.as_str()])
            .map(drop)
            .map_err(|source| self.error(source))
    }

    /// Keeps that a person says the name leads here.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn tell_leads_here(&self, name: &Name) -> Result<(), StoreError> {
        self.transaction
            .execute(
                "INSERT INTO certificates (name, told) VALUES (?1, 1)
                 ON CONFLICT (name) DO UPDATE SET told = 1",
                [name.as_str()],
            )
            .map(drop)
            .map_err(|source| self.error(source))
    }

    /// Keeps when a name was first given to Caddy.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn give_certificate(&self, name: &Name, now: u64) -> Result<(), StoreError> {
        let now = i64::try_from(now).unwrap_or(i64::MAX);
        self.transaction
            .execute(
                "INSERT INTO certificates (name, given) VALUES (?1, ?2)
                 ON CONFLICT (name) DO UPDATE SET given = COALESCE(given, ?2)",
                params![name.as_str(), now],
            )
            .map(drop)
            .map_err(|source| self.error(source))
    }

    /// Writes who holds each name, in the place of what was there. A name of a stack that was taken
    /// off the list meanwhile is kept as free.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn hold_names(&self, all: &[Held]) -> Result<(), StoreError> {
        let write = || -> rusqlite::Result<()> {
            self.transaction.execute("DELETE FROM names", [])?;
            for one in all {
                let upstreams = serde_json::to_string(&one.upstreams)
                    .map_err(|error| rusqlite::Error::ToSqlConversionFailure(error.into()))?;
                self.transaction.execute(
                    "INSERT INTO names (name, stack, service, port, upstreams)
                     VALUES (?1, (SELECT number FROM stacks WHERE number = ?2), ?3, ?4, ?5)",
                    params![
                        one.name.as_str(),
                        one.stack.map(|stack| stack.0),
                        one.service,
                        one.port,
                        upstreams
                    ],
                )?;
            }
            Ok(())
        };
        write().map_err(|source| self.error(source))
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::Scratch;
    use super::*;
    use crate::gateway::plan::Upstream;

    fn held_of(name: &Name, stack: Number) -> Held {
        Held {
            name: name.clone(),
            stack: Some(stack),
            service: "web".to_owned(),
            port: NonZeroU16::new(80).unwrap(),
            upstreams: vec![Upstream {
                container: "abc".to_owned(),
                address: std::net::Ipv4Addr::new(172, 20, 0, 2),
                network: "shop_default".to_owned(),
            }],
        }
    }

    #[test]
    fn a_name_is_added_once_and_becomes_free_with_its_stack() {
        let scratch = Scratch::new("addresses");
        let mut store = Store::create(&scratch.data()).unwrap();
        let name = Name::parse("shop.localhost").unwrap();
        let port = NonZeroU16::new(80).unwrap();
        let stack = store
            .change(|change| change.add_stack("/srv/shop", "orcargo.yaml", "dev", "shop"))
            .unwrap()
            .unwrap();
        let first = store
            .change(|change| change.add_address(&name, stack, "web", port))
            .unwrap();
        assert!(first.is_some());
        let again = store
            .change(|change| change.add_address(&name, stack, "api", port))
            .unwrap();
        assert_eq!(again, None);
        let held = [held_of(&name, stack)];
        store.change(|change| change.hold_names(&held)).unwrap();
        assert_eq!(store.held_names().unwrap(), held);
        assert_eq!(store.added_addresses().unwrap()[0].service, "web");
        store.change(|change| change.remove_stack(stack)).unwrap();
        assert_eq!(store.added_addresses().unwrap(), []);
        assert_eq!(store.held_names().unwrap()[0].stack, None);
        // One whose stack is gone meanwhile is kept as free, not an error.
        store.change(|change| change.hold_names(&held)).unwrap();
        assert_eq!(store.held_names().unwrap()[0].stack, None);
    }
}
