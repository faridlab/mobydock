//! Short ways to read and write rows, and how the types of the rules are kept in them.

use rusqlite::types::{Assign, FromSql, FromSqlError, FromSqlResult, ToSql, ValueRef};
use rusqlite::{Connection, OptionalExtension as _, Params, Row};

use super::{database, Change, Store, StoreError};
use crate::asker::Role;
use crate::people::{KeyId, Moment, PersonId, SessionId};

fn one<T>(
    connection: &Connection,
    sql: &str,
    params: impl Params,
    row: impl FnOnce(&Row<'_>) -> rusqlite::Result<T>,
) -> rusqlite::Result<Option<T>> {
    connection.query_row(sql, params, row).optional()
}

fn many<T>(
    connection: &Connection,
    sql: &str,
    params: impl Params,
    row: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> rusqlite::Result<Vec<T>> {
    connection.prepare(sql)?.query_map(params, row)?.collect()
}

impl Change<'_> {
    /// Writes, and says how many rows.
    pub(super) fn run(&self, sql: &str, params: impl Params) -> Result<usize, StoreError> {
        self.transaction
            .execute(sql, params)
            .map_err(|source| self.error(source))
    }

    /// The first row, when there is one.
    pub(super) fn one<T>(
        &self,
        sql: &str,
        params: impl Params,
        row: impl FnOnce(&Row<'_>) -> rusqlite::Result<T>,
    ) -> Result<Option<T>, StoreError> {
        one(&self.transaction, sql, params, row).map_err(|source| self.error(source))
    }

    /// Every row.
    pub(super) fn many<T>(
        &self,
        sql: &str,
        params: impl Params,
        row: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>, StoreError> {
        many(&self.transaction, sql, params, row).map_err(|source| self.error(source))
    }

    /// The number of the row that was added last.
    pub(super) fn added(&self) -> i64 {
        self.transaction.last_insert_rowid()
    }
}

/// Reading without the right to write, so that it waits for nobody.
impl Store {
    pub(super) fn read_one<T>(
        &self,
        sql: &str,
        params: impl Params,
        row: impl FnOnce(&Row<'_>) -> rusqlite::Result<T>,
    ) -> Result<Option<T>, StoreError> {
        one(&self.connection, sql, params, row).map_err(database(&self.path))
    }

    pub(super) fn read_many<T>(
        &self,
        sql: &str,
        params: impl Params,
        row: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>, StoreError> {
        many(&self.connection, sql, params, row).map_err(database(&self.path))
    }
}

macro_rules! number {
    ($name:ident) => {
        impl ToSql for $name {
            fn to_sql(&self, assign: Assign<'_>) -> rusqlite::Result<()> {
                self.0.to_sql(assign)
            }
        }

        impl FromSql for $name {
            fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
                i64::column_result(value).map($name)
            }
        }
    };
}

number!(PersonId);
number!(SessionId);
number!(KeyId);

impl ToSql for Moment {
    fn to_sql(&self, assign: Assign<'_>) -> rusqlite::Result<()> {
        // The column holds less than a `u64`; no real moment is beyond it.
        i64::try_from(self.0).unwrap_or(i64::MAX).to_sql(assign)
    }
}

impl FromSql for Moment {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        let seconds = i64::column_result(value)?;
        u64::try_from(seconds)
            .map(Moment)
            .map_err(|_| FromSqlError::OutOfRange(seconds))
    }
}

impl ToSql for Role {
    fn to_sql(&self, assign: Assign<'_>) -> rusqlite::Result<()> {
        let number: i64 = match self {
            Role::Viewer => 0,
            Role::Operator => 1,
            Role::Admin => 2,
            Role::Owner => 3,
        };
        number.to_sql(assign)
    }
}

impl FromSql for Role {
    fn column_result(value: ValueRef<'_>) -> FromSqlResult<Self> {
        let number = i64::column_result(value)?;
        usize::try_from(number)
            .ok()
            .and_then(|number| Role::ALL.get(number).copied())
            .ok_or(FromSqlError::OutOfRange(number))
    }
}
