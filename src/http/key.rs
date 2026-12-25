//! The key that lets a browser in: made once, kept in a file only its owner reads.

use std::fmt::Write as _;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::path::{Path, PathBuf};

use thiserror::Error;

/// Why there is no key.
#[derive(Debug, Error)]
pub enum KeyError {
    /// The file cannot be used.
    #[error("cannot use the key in {path}: {source}")]
    File {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: io::Error,
    },
    /// Others on this machine can read it.
    #[error("others on this machine can read {0}; remove it, and the next start makes a new key")]
    Open(PathBuf),
    /// It holds something else.
    #[error("{0} holds no key; remove it, and the next start makes a new one")]
    Form(PathBuf),
}

/// The secret that lets a browser in.
pub struct Key(String);

impl Key {
    /// Reads the key, or makes one that only its owner can read. It stays the same after a restart, so
    /// a browser needs it once.
    ///
    /// # Errors
    /// Why there is no key that is safe to use.
    pub fn of(path: &Path) -> Result<Self, KeyError> {
        let at = |source| KeyError::File {
            path: path.to_owned(),
            source,
        };
        let mut file = match File::open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Self::make(path),
            Err(error) => return Err(at(error)),
        };
        if file.metadata().map_err(at)?.mode() & 0o077 != 0 {
            return Err(KeyError::Open(path.to_owned()));
        }
        let mut text = String::new();
        file.read_to_string(&mut text).map_err(at)?;
        let text = text.trim();
        if text.len() == 64 && text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            Ok(Self(text.to_owned()))
        } else {
            Err(KeyError::Form(path.to_owned()))
        }
    }

    fn make(path: &Path) -> Result<Self, KeyError> {
        let make = || {
            let mut bytes = [0; 32];
            File::open("/dev/urandom")?.read_exact(&mut bytes)?;
            let key = bytes.iter().fold(String::new(), |mut key, byte| {
                // Writing to a String cannot fail.
                let _: std::fmt::Result = write!(key, "{byte:02x}");
                key
            });
            if let Some(folder) = path.parent() {
                std::fs::create_dir_all(folder)?;
            }
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(path)?;
            writeln!(file, "{key}")?;
            Ok(Self(key))
        };
        make().map_err(|source| KeyError::File {
            path: path.to_owned(),
            source,
        })
    }

    /// The address that gives the key to a browser. What follows `#` is never sent over a connection.
    /// It says `127.0.0.1`: `localhost` can also mean `::1`, where another program may listen and would
    /// get the key.
    #[must_use]
    pub fn link(&self, port: u16) -> String {
        format!("http://127.0.0.1:{port}/#key={}", self.0)
    }

    /// Takes the same time for every wrong key of the right length.
    pub(crate) fn is(&self, given: &str) -> bool {
        given.len() == self.0.len()
            && given
                .bytes()
                .zip(self.0.bytes())
                .fold(0, |all, (a, b)| all | (a ^ b))
                == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_stays_the_same_and_belongs_to_one_person() {
        use std::os::unix::fs::PermissionsExt as _;
        let folder = std::env::temp_dir().join(format!("orcargo-key-{}", std::process::id()));
        let path = folder.join("web.key");
        drop(std::fs::remove_dir_all(&folder));
        let first = Key::of(&path).unwrap().link(1);
        assert_eq!(Key::of(&path).unwrap().link(1), first);
        assert_eq!(std::fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(matches!(Key::of(&path), Err(KeyError::Open(_))));
        std::fs::remove_file(&path).unwrap();
        assert_ne!(Key::of(&path).unwrap().link(1), first);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
