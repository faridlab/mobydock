//! The key that lets a browser in: a new one at every start, in a file only its owner reads.

use std::fmt::Write as _;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::{Path, PathBuf};

use thiserror::Error;

/// Why there is no key.
#[derive(Debug, Error)]
#[error("cannot make the key in {path}: {source}")]
pub struct KeyError {
    path: PathBuf,
    source: io::Error,
}

/// The secret that lets a browser in.
pub struct Key(String);

impl Key {
    /// Makes a new key and writes it where only its owner can read it, in the place of an old one.
    /// A key that another program got while the page was not running is worth nothing after this.
    ///
    /// # Errors
    /// Why it could not be written.
    pub fn fresh(path: &Path) -> Result<Self, KeyError> {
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
            // Written beside it and moved over it: the file is new, with rights of its own, and never
            // half written. A link in its place is replaced, not followed.
            let beside = path.with_extension(format!("key.{}", std::process::id()));
            match std::fs::remove_file(&beside) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&beside)?;
            writeln!(file, "{key}")?;
            std::fs::rename(&beside, path)?;
            Ok(Self(key))
        };
        make().map_err(|source| KeyError {
            path: path.to_owned(),
            source,
        })
    }

    /// The key itself, for a program on this machine that proves it can read the file.
    pub(crate) fn text(&self) -> &str {
        &self.0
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
    use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _};

    use super::*;

    #[test]
    fn every_start_has_a_new_key_that_belongs_to_one_person() {
        let folder = std::env::temp_dir().join(format!("orcargo-key-{}", std::process::id()));
        let path = folder.join("web.key");
        drop(std::fs::remove_dir_all(&folder));
        let first = Key::fresh(&path).unwrap().link(1);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let second = Key::fresh(&path).unwrap().link(1);
        assert_ne!(first, second);
        assert_eq!(std::fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        assert!(second.ends_with(std::fs::read_to_string(&path).unwrap().trim()));
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
