//! What the panel owns: a data folder that only its owner can use, and one `SQLite` file in it.
//!
//! No command that looks at a stack or changes one opens this: an update and a rollback work
//! without it, also when it is broken. Several programs may have it open at the same time.
//!
//! Every write goes through [`Store::change`], one transaction that can read, decide and refuse.

mod access;
mod activity;
mod apps;
mod folder;
mod gateway;
mod keys;
mod links;
mod people;
mod rows;
#[cfg(test)]
mod rules_tests;
mod schema;
mod sign_in;
mod stacks;
mod terminal;
mod vault;

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rusqlite::config::DbConfig;
use rusqlite::{Connection, ErrorCode, OpenFlags, Transaction, TransactionBehavior};
use thiserror::Error;

pub use access::AccessError;
pub use activity::{Activity, What};
pub use folder::{data_folder, data_folder_here, FOLDER_VARIABLE};
pub use gateway::{Added, Certificate};
pub use keys::{KeyHolder, KeyInfo};
pub use links::{Invited, LinkKind, LinkLook, ResetLink};
pub use people::{Person, Stopped};
pub use sign_in::{Confirmed, PasswordChange, SessionInfo, SessionStart, SignIn, Signed, SignedIn};
pub use stacks::{Entry, Number};
pub use terminal::{reset_password, setup_link, take_back_panel, LinkError, Reset, ShownLink};
pub use vault::VaultError;

/// The name of the database in the data folder.
pub const DATABASE: &str = "orcargo.db";
/// The files that `SQLite` keeps beside it.
const BESIDE: [&str; 2] = ["orcargo.db-wal", "orcargo.db-shm"];
/// How long a program waits while another one writes.
const BUSY: Duration = Duration::from_secs(10);

/// Why the data folder or its database cannot be used.
#[derive(Debug, Error)]
pub enum StoreError {
    /// There is no place for the folder.
    #[error("this user has no home folder for the data; set {FOLDER_VARIABLE} to a folder")]
    NoHome,
    /// A file or folder cannot be used.
    #[error("cannot use {path}: {source}")]
    File {
        /// The file or folder.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// Another kind of thing is in the way.
    #[error("{path} is not a {wanted}")]
    Kind {
        /// The path.
        path: PathBuf,
        /// `folder` or `file`.
        wanted: &'static str,
    },
    /// Other accounts of the machine can use it.
    #[error(
        "other accounts can use {path} (rights {found:o}); it holds what only you may see. \
         Make it yours alone: chmod {wanted:o} {path}"
    )]
    Open {
        /// The file or folder.
        path: PathBuf,
        /// Its rights now.
        found: u32,
        /// The rights it needs.
        wanted: u32,
    },
    /// A newer Orcargo made it.
    #[error(
        "{path} was made by a newer orcargo (schema {found}; this one knows {known}). \
         Nothing in it was changed; use the newer orcargo"
    )]
    Newer {
        /// The database.
        path: PathBuf,
        /// The schema it has.
        found: i64,
        /// The newest schema this program knows.
        known: usize,
    },
    /// `SQLite` refused.
    #[error("cannot use the database {path}: {source}")]
    Database {
        /// The database.
        path: PathBuf,
        /// What went wrong.
        source: rusqlite::Error,
    },
}

/// The database of the panel, open.
#[derive(Debug)]
pub struct Store {
    folder: PathBuf,
    path: PathBuf,
    connection: Connection,
}

/// One transaction. What it reads cannot be changed by another program until it ends.
#[derive(Debug)]
pub struct Change<'a> {
    transaction: Transaction<'a>,
    path: &'a Path,
}

impl Change<'_> {
    fn error(&self, source: rusqlite::Error) -> StoreError {
        database(self.path)(source)
    }
}

fn database(path: &Path) -> impl FnOnce(rusqlite::Error) -> StoreError + '_ {
    move |source| StoreError::Database {
        path: path.to_owned(),
        source,
    }
}

impl Store {
    pub(crate) fn folder(&self) -> &Path {
        &self.folder
    }

    /// Opens the store in this folder, and makes what is missing.
    ///
    /// # Errors
    /// When others can use the folder or a file in it, when a newer program made the database, or
    /// when something cannot be read or written.
    pub fn create(folder: &Path) -> Result<Self, StoreError> {
        folder::make(folder)?;
        folder::make_private_file(&folder.join(DATABASE))?;
        Self::connect(folder)
    }

    /// Makes the data folder, private, and nothing in it.
    ///
    /// # Errors
    /// When it cannot be made, or others could change it.
    pub fn make_folder(folder: &Path) -> Result<(), StoreError> {
        folder::make(folder)
    }

    /// Opens the store when there is one, and makes nothing when there is none.
    ///
    /// # Errors
    /// As [`Store::create`].
    pub fn existing(folder: &Path) -> Result<Option<Self>, StoreError> {
        if !folder::check(folder)? || !folder::check_file(&folder.join(DATABASE))? {
            return Ok(None);
        }
        Self::connect(folder).map(Some)
    }

    fn connect(folder: &Path) -> Result<Self, StoreError> {
        for name in BESIDE {
            folder::check_file(&folder.join(name))?;
        }
        let path = folder.join(DATABASE);
        // Not made here: SQLite would give a new file rights that let others read it.
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let mut connection = Connection::open_with_flags(&path, flags).map_err(database(&path))?;
        connection.busy_timeout(BUSY).map_err(database(&path))?;
        // Closing moves the log of changes into the file. A newer schema must stay as it is.
        let keep = DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE;
        connection
            .set_db_config(keep, true)
            .map_err(database(&path))?;
        schema::refuse_newer(&connection, &path, schema::STEPS)?;
        connection
            .set_db_config(keep, false)
            .map_err(database(&path))?;
        use_log(&connection).map_err(database(&path))?;
        connection
            .pragma_update(None, "foreign_keys", true)
            .map_err(database(&path))?;
        schema::migrate(&mut connection, &path, schema::STEPS)?;
        Ok(Self {
            folder: folder.to_owned(),
            path,
            connection,
        })
    }

    /// Runs `work` as one transaction that holds the right to write from its start (`BEGIN
    /// IMMEDIATE`): what it reads is still so when it writes. It is kept when `work` returns `Ok`,
    /// and nothing of it stays when `work` refuses.
    ///
    /// # Errors
    /// What `work` returns, or that the database cannot be used.
    pub fn change<T, E: From<StoreError>>(
        &mut self,
        work: impl FnOnce(&Change<'_>) -> Result<T, E>,
    ) -> Result<T, E> {
        let change = Change {
            transaction: self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(database(&self.path))?,
            path: &self.path,
        };
        let done = work(&change)?;
        change.transaction.commit().map_err(database(&self.path))?;
        Ok(done)
    }
}

/// Writes go to a log beside the file (WAL), so one program can read while another writes. `SQLite`
/// does not wait by itself while another program switches this on, so this waits.
fn use_log(connection: &Connection) -> rusqlite::Result<()> {
    let end = Instant::now() + BUSY;
    loop {
        match connection.pragma_update_and_check(None, "journal_mode", "wal", |_| Ok(())) {
            Err(error)
                if error.sqlite_error_code() == Some(ErrorCode::DatabaseBusy)
                    && Instant::now() < end =>
            {
                std::thread::sleep(Duration::from_millis(20));
            }
            result => return result,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt as _;

    use super::*;

    /// An empty place for one test, removed when it ends.
    pub(super) struct Scratch(pub(super) PathBuf);

    impl Scratch {
        pub(super) fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("orcargo-store-{}-{name}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        pub(super) fn data(&self) -> PathBuf {
            self.0.join("data")
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.0).unwrap();
        }
    }

    pub(super) fn rights(path: &Path) -> u32 {
        std::fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    fn allow(path: &Path, mode: u32) {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    }

    fn add(store: &mut Store, folder: &str) -> Number {
        store
            .change(|change| change.add_stack(folder, "orcargo.yaml", "dev", "shop"))
            .unwrap()
            .unwrap()
    }

    #[test]
    fn the_folder_and_every_file_are_for_their_owner_only() {
        let scratch = Scratch::new("rights");
        let data = scratch.data();
        assert!(Store::existing(&data).unwrap().is_none());
        assert!(!data.exists(), "looking makes nothing");
        let mut store = Store::create(&data).unwrap();
        add(&mut store, "/srv/shop");
        assert_eq!(rights(&data), 0o700);
        for name in [DATABASE, BESIDE[0], BESIDE[1]] {
            assert_eq!(rights(&data.join(name)), 0o600, "{name}");
        }
        let mode: String = store
            .connection
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
    }

    #[test]
    fn what_others_can_read_is_refused() {
        let scratch = Scratch::new("open");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        add(&mut store, "/srv/shop");
        for name in ["", DATABASE, BESIDE[0], BESIDE[1]] {
            let path = if name.is_empty() {
                data.clone()
            } else {
                data.join(name)
            };
            let before = rights(&path);
            allow(&path, before | 0o044);
            for opened in [Store::create(&data).map(Some), Store::existing(&data)] {
                let error = opened.unwrap_err().to_string();
                assert!(error.contains("chmod"), "{name}: {error}");
            }
            assert_eq!(rights(&path), before | 0o044, "it is not changed quietly");
            allow(&path, before);
        }
        assert!(Store::existing(&data).unwrap().is_some());
    }

    #[test]
    fn a_newer_database_is_refused_and_not_touched() {
        let scratch = Scratch::new("newer");
        let data = scratch.data();
        let newer = Store::create(&data).unwrap();
        newer
            .connection
            .execute_batch("CREATE TABLE later (x); PRAGMA user_version = 99;")
            .unwrap();
        // As a newer program that still runs: its change is in the log, not yet in the file.
        let files = || [DATABASE, BESIDE[0]].map(|name| std::fs::read(data.join(name)).unwrap());
        let before = files();
        let error = Store::create(&data).unwrap_err().to_string();
        assert!(error.contains("schema 99"), "{error}");
        assert_eq!(files(), before);
    }

    #[test]
    fn something_else_in_the_place_is_refused() {
        let scratch = Scratch::new("garbage");
        let data = scratch.data();
        std::fs::write(&data, "not a folder").unwrap();
        assert!(matches!(Store::create(&data), Err(StoreError::Kind { .. })));
        std::fs::remove_file(&data).unwrap();
        drop(Store::create(&data).unwrap());
        std::fs::write(
            data.join(DATABASE),
            "not a database, much too plain".repeat(20),
        )
        .unwrap();
        let error = Store::create(&data).unwrap_err();
        assert!(matches!(error, StoreError::Database { .. }), "{error}");
    }

    #[test]
    fn a_number_is_given_once_also_after_the_last_one_is_removed() {
        let scratch = Scratch::new("numbers");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        let first = add(&mut store, "/srv/shop");
        let last = add(&mut store, "/srv/blog");
        store.change(|change| change.remove_stack(last)).unwrap();
        // Also for a program that opens the database later, and for the same folder again.
        let mut store = Store::create(&data).unwrap();
        let next = add(&mut store, "/srv/blog");
        assert_eq!((first, last, next), (Number(1), Number(2), Number(3)));
    }

    #[test]
    fn a_change_that_refuses_leaves_nothing_behind() {
        let scratch = Scratch::new("refuse");
        let mut store = Store::create(&scratch.data()).unwrap();
        let refused: Result<(), Box<dyn std::error::Error>> = store.change(|change| {
            change
                .add_stack("/srv/shop", "orcargo.yaml", "dev", "shop")?
                .unwrap();
            Err("no".into())
        });
        assert_eq!(refused.unwrap_err().to_string(), "no");
        assert_eq!(store.stacks().unwrap(), []);
    }

    #[test]
    fn what_a_change_reads_is_still_so_when_it_writes() {
        let scratch = Scratch::new("together");
        let data = scratch.data();
        // All begin at once, on a folder that is not there yet; each adds only to an empty list.
        std::thread::scope(|scope| {
            let threads: Vec<_> = (0..8)
                .map(|number| {
                    let data = &data;
                    scope.spawn(move || {
                        let mut store = Store::create(data).unwrap();
                        store
                            .change(|change| {
                                if change.stacks()?.is_empty() {
                                    std::thread::sleep(Duration::from_millis(5));
                                    let folder = format!("/srv/{number}");
                                    change
                                        .add_stack(&folder, "orcargo.yaml", "dev", "shop")?
                                        .unwrap();
                                }
                                Ok::<_, StoreError>(())
                            })
                            .unwrap();
                    })
                })
                .collect();
            for thread in threads {
                thread.join().unwrap();
            }
        });
        assert_eq!(Store::create(&data).unwrap().stacks().unwrap().len(), 1);
    }
}
