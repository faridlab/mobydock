//! Finds the key of the sealed secrets: a file in the data folder, or a passphrase.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Write as _};
use std::os::unix::ffi::OsStringExt as _;
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::{Path, PathBuf};

use rusqlite::{params, OptionalExtension as _};
use thiserror::Error;
use zeroize::Zeroizing;

use super::{folder, Change, Store, StoreError};
use crate::secret::{self, Place, SealError, Secret, Vault, VARIABLE};

/// The name of the key file in the data folder.
const KEY_FILE: &str = "secret.key";
/// What the check value holds, and where it is kept.
const KNOWN: &[u8] = b"orcargo key check 1";
const CHECK: Place = Place::new("key_check", "sealed", 1);
/// How the key is found, as written in the database. The second name also fixes how the key is made
/// from the passphrase.
const FROM_FILE: &str = "file";
const FROM_PASSPHRASE: &str = "argon2id-1";

/// Why there is no key.
#[derive(Debug, Error)]
pub enum VaultError {
    /// The database cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// Sealing itself failed.
    #[error(transparent)]
    Seal(#[from] SealError),
    /// The variable is set and holds nothing.
    #[error("{VARIABLE} is set and empty; give a passphrase, or unset it")]
    EmptyPassphrase,
    /// The secrets were sealed with a passphrase, and there is none.
    #[error("the secrets are sealed with a passphrase; set {VARIABLE} to it")]
    PassphraseNeeded,
    /// The secrets were sealed with the key file, and a passphrase is given.
    #[error("the secrets are sealed with the key file, not with a passphrase; unset {VARIABLE}")]
    PassphraseNotUsed,
    /// The passphrase is another one.
    #[error("this is not the passphrase in {VARIABLE} that the secrets were sealed with")]
    WrongPassphrase,
    /// The key file is another one.
    #[error("{0} is not the key that the secrets were sealed with; put the right one back")]
    WrongKey(PathBuf),
    /// The key file is gone.
    #[error(
        "the key file {0} is gone, and without it the stored secrets cannot be opened. Put it back \
         from a backup; orcargo does not make a new one"
    )]
    KeyGone(PathBuf),
    /// A newer Orcargo sealed the secrets in a way this one does not know.
    #[error("the secrets were sealed by a newer orcargo; use that one")]
    Unknown,
}

impl Store {
    /// The key that seals and opens stored secrets: from the passphrase in `ORCARGO_SECRET` when
    /// that is set, else from the key file. The first call makes it. A wrong key or passphrase is
    /// told here, before anything is written.
    ///
    /// # Errors
    /// Why there is no key.
    pub fn vault(&mut self) -> Result<Vault, VaultError> {
        let passphrase = std::env::var_os(VARIABLE).map(|text| Secret::from(text.into_vec()));
        self.unlock(passphrase.as_ref())
    }

    fn unlock(&mut self, passphrase: Option<&Secret>) -> Result<Vault, VaultError> {
        if passphrase.is_some_and(|passphrase| passphrase.expose().is_empty()) {
            return Err(VaultError::EmptyPassphrase);
        }
        let key_file = self.folder.join(KEY_FILE);
        // One change, so two programs that begin together cannot make two keys.
        self.change(|change| find(change, key_file, passphrase))
    }
}

fn find(
    change: &Change<'_>,
    key_file: PathBuf,
    passphrase: Option<&Secret>,
) -> Result<Vault, VaultError> {
    let kept = change
        .transaction
        .query_row("SELECT source, salt, sealed FROM key_check", [], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Vec<u8>>(1)?,
                row.get::<_, Vec<u8>>(2)?,
            ))
        })
        .optional()
        .map_err(|source| change.error(source))?;
    let Some((source, salt, sealed)) = kept else {
        return first(change, &key_file, passphrase);
    };
    let (vault, wrong) = match (source.as_str(), passphrase) {
        (FROM_FILE, None) => (
            read_key(&key_file)?.ok_or_else(|| VaultError::KeyGone(key_file.clone()))?,
            VaultError::WrongKey(key_file),
        ),
        (FROM_PASSPHRASE, Some(passphrase)) => (
            Vault::derive(passphrase, &salt)?,
            VaultError::WrongPassphrase,
        ),
        (FROM_FILE, Some(_)) => return Err(VaultError::PassphraseNotUsed),
        (FROM_PASSPHRASE, None) => return Err(VaultError::PassphraseNeeded),
        _ => return Err(VaultError::Unknown),
    };
    match vault.open(CHECK, &sealed) {
        Ok(known) if known.expose() == KNOWN => Ok(vault),
        _ => Err(wrong),
    }
}

/// Makes the key for the first time, and writes down how it is found again.
fn first(
    change: &Change<'_>,
    key_file: &Path,
    passphrase: Option<&Secret>,
) -> Result<Vault, VaultError> {
    let (vault, source, salt) = if let Some(passphrase) = passphrase {
        let salt: [u8; secret::SALT] = secret::random()?;
        (
            Vault::derive(passphrase, &salt)?,
            FROM_PASSPHRASE,
            salt.to_vec(),
        )
    } else {
        (file_key(key_file)?, FROM_FILE, Vec::new())
    };
    let sealed = vault.seal(CHECK, &Secret::from(KNOWN.to_vec()))?;
    change
        .transaction
        .execute(
            "INSERT INTO key_check (one, source, salt, sealed) VALUES (1, ?1, ?2, ?3)",
            params![source, salt, sealed],
        )
        .map_err(|source| change.error(source))?;
    Ok(vault)
}

/// The key in the file, when there is one.
fn read_key(path: &Path) -> Result<Option<Vault>, VaultError> {
    if !folder::check_file(path)? {
        return Ok(None);
    }
    let bytes = Zeroizing::new(std::fs::read(path).map_err(folder::at(path))?);
    Vault::of(&bytes)
        .map(Some)
        .ok_or_else(|| VaultError::WrongKey(path.to_owned()))
}

/// The key of the file, which is made when there is none. A file that is there is never written
/// over: the whole new one gets its name in one step, and only when the name is free.
fn file_key(path: &Path) -> Result<Vault, VaultError> {
    if let Some(vault) = read_key(path)? {
        return Ok(vault);
    }
    let vault = Vault::random()?;
    let new = path.with_extension(format!("key.new-{}", std::process::id()));
    let write = || {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&new)?;
        file.write_all(vault.key())?;
        file.sync_all()
    };
    write().map_err(folder::at(&new))?;
    let named = std::fs::hard_link(&new, path);
    std::fs::remove_file(&new).map_err(folder::at(&new))?;
    match named {
        Ok(()) => Ok(vault),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => {
            read_key(path)?.ok_or_else(|| VaultError::KeyGone(path.to_owned()))
        }
        Err(error) => Err(folder::at(path)(error).into()),
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{rights, Scratch};
    use super::*;

    const PLACE: Place = Place::new("people", "code", 1);

    fn words(text: &str) -> Secret {
        Secret::from(text.as_bytes().to_vec())
    }

    #[test]
    fn the_key_file_is_made_once_and_for_its_owner_only() {
        let scratch = Scratch::new("key-file");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        let vault = store.unlock(None).unwrap();
        let sealed = vault.seal(PLACE, &words("topsecret")).unwrap();
        let file = data.join(KEY_FILE);
        assert_eq!(rights(&file), 0o600);
        let key = std::fs::read(&file).unwrap();
        let mut again = Store::create(&data).unwrap();
        let opened = again.unlock(None).unwrap().open(PLACE, &sealed).unwrap();
        assert_eq!(opened.expose(), b"topsecret");
        assert_eq!(std::fs::read(&file).unwrap(), key);
        let error = again.unlock(Some(&words("open sesame"))).unwrap_err();
        assert!(matches!(error, VaultError::PassphraseNotUsed), "{error}");
    }

    #[test]
    fn a_lost_or_wrong_key_file_is_told_and_never_replaced() {
        let scratch = Scratch::new("key-gone");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        store.unlock(None).unwrap();
        let file = data.join(KEY_FILE);
        std::fs::remove_file(&file).unwrap();
        let error = store.unlock(None).unwrap_err().to_string();
        assert!(error.contains("is gone"), "{error}");
        assert!(!file.exists());
        for bytes in [[7_u8; 32].as_slice(), b"short"] {
            folder::make_private_file(&file).unwrap();
            std::fs::write(&file, bytes).unwrap();
            let error = store.unlock(None).unwrap_err();
            assert!(matches!(error, VaultError::WrongKey(_)), "{error}");
            assert_eq!(std::fs::read(&file).unwrap(), bytes);
        }
    }

    #[test]
    fn a_wrong_passphrase_is_told_before_anything_is_written() {
        let scratch = Scratch::new("passphrase");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        let empty = store.unlock(Some(&words(""))).unwrap_err();
        assert!(matches!(empty, VaultError::EmptyPassphrase), "{empty}");
        let right = words("open sesame");
        let vault = store.unlock(Some(&right)).unwrap();
        let sealed = vault.seal(PLACE, &words("topsecret")).unwrap();
        assert!(!data.join(KEY_FILE).exists());
        let again = store.unlock(Some(&right)).unwrap();
        assert!(again.open(PLACE, &sealed).is_ok());
        let wrong = store.unlock(Some(&words("open says me"))).unwrap_err();
        assert!(matches!(wrong, VaultError::WrongPassphrase), "{wrong}");
        let none = store.unlock(None).unwrap_err();
        assert!(matches!(none, VaultError::PassphraseNeeded), "{none}");
        assert!(!data.join(KEY_FILE).exists());
    }

    #[test]
    fn the_files_of_the_database_hold_no_secret_as_text() {
        let scratch = Scratch::new("no-text");
        let data = scratch.data();
        let mut store = Store::create(&data).unwrap();
        let passphrase = "open sesame passphrase";
        let vault = store.unlock(Some(&words(passphrase))).unwrap();
        let secret = "a-very-plain-secret-to-look-for";
        let sealed = vault.seal(PLACE, &words(secret)).unwrap();
        store
            .connection
            .execute_batch("CREATE TABLE sealed_here (code BLOB)")
            .unwrap();
        store
            .connection
            .execute("INSERT INTO sealed_here VALUES (?1)", [&sealed])
            .unwrap();
        let holds = |bytes: &[u8], text: &[u8]| bytes.windows(text.len()).any(|at| at == text);
        let read = |name: &str| std::fs::read(data.join(name)).unwrap();
        let log = read("orcargo.db-wal");
        assert!(holds(&log, &sealed), "the row is in the log now");
        store
            .connection
            .query_row("PRAGMA wal_checkpoint(FULL)", [], |_| Ok(()))
            .unwrap();
        let file = read(super::super::DATABASE);
        assert!(holds(&file, &sealed), "and in the file after that");
        for bytes in [log, file, read("orcargo.db-wal")] {
            for text in [secret, passphrase] {
                assert!(!holds(&bytes, text.as_bytes()), "{text}");
            }
        }
    }

    #[test]
    fn programs_that_begin_together_get_one_key() {
        let scratch = Scratch::new("one-key");
        let data = scratch.data();
        drop(Store::create(&data).unwrap());
        let sealed: Vec<_> = std::thread::scope(|scope| {
            let threads: Vec<_> = (0..6)
                .map(|_| {
                    scope.spawn(|| {
                        let mut store = Store::create(&data).unwrap();
                        let vault = store.unlock(None).unwrap();
                        vault.seal(PLACE, &words("topsecret")).unwrap()
                    })
                })
                .collect();
            threads.into_iter().map(|t| t.join().unwrap()).collect()
        });
        let vault = Store::create(&data).unwrap().unlock(None).unwrap();
        assert!(sealed.iter().all(|value| vault.open(PLACE, value).is_ok()));
    }
}
