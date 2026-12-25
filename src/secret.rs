//! Stored secrets: sealed with an authenticated cipher, so the database holds nothing that can be
//! read without the key, and a sealed value opens only in the place it was made for.
//!
//! This module does no work on files. [`crate::store::Store::vault`] finds the key.

use std::fmt;

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead as _, KeyInit as _, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use thiserror::Error;
use zeroize::Zeroizing;

/// The variable that holds a passphrase. No program that Orcargo starts gets it.
pub const VARIABLE: &str = "ORCARGO_SECRET";

/// The first byte of every sealed value: how it was sealed.
const FORMAT: u8 = 1;
const KEY: usize = 32;
const NONCE: usize = 24;
pub(crate) const SALT: usize = 16;
/// Argon2id as OWASP proposes it. Written down here, because the defaults of a crate may change, and
/// another cost gives another key.
const MEMORY_KIB: u32 = 19 * 1024;
const PASSES: u32 = 2;
const LANES: u32 = 1;

/// Why a value cannot be sealed or opened.
#[derive(Debug, Error)]
pub enum SealError {
    /// The system gave no random bytes.
    #[error("the system gave no random bytes: {0}")]
    Random(getrandom::Error),
    /// The key could not be made from the passphrase.
    #[error("cannot make a key from the passphrase: {0}")]
    Passphrase(argon2::Error),
    /// The value is too long for the cipher.
    #[error("the value cannot be sealed")]
    Seal,
    /// Another key, another place, or the bytes were changed.
    #[error("a stored secret does not open: the key is another one, or the database was changed")]
    Open,
}

/// A secret as plain bytes. It is never shown, and it is wiped from memory when dropped.
pub struct Secret(Zeroizing<Vec<u8>>);

impl Secret {
    /// The secret itself, to use it. Do not write it anywhere.
    #[must_use]
    pub fn expose(&self) -> &[u8] {
        &self.0
    }
}

impl From<Vec<u8>> for Secret {
    fn from(bytes: Vec<u8>) -> Self {
        Self(Zeroizing::new(bytes))
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Secret([hidden])")
    }
}

/// Where a sealed value is kept. It opens only with the same place, so a value that was copied to
/// another row does not pass for that row's.
#[derive(Debug, Clone, Copy)]
pub struct Place {
    table: &'static str,
    column: &'static str,
    row: i64,
}

impl Place {
    /// The row with this number in this table and column.
    #[must_use]
    pub const fn new(table: &'static str, column: &'static str, row: i64) -> Self {
        Self { table, column, row }
    }

    /// The bytes that go into the seal. Every name has its end marked, so two places never give the
    /// same bytes; a name of the program has no zero byte.
    fn bytes(self) -> Vec<u8> {
        let mut bytes = vec![FORMAT];
        for name in [self.table, self.column] {
            bytes.extend_from_slice(name.as_bytes());
            bytes.push(0);
        }
        bytes.extend_from_slice(&self.row.to_be_bytes());
        bytes
    }
}

/// Fills an array with random bytes of the system.
pub(crate) fn random<const N: usize>() -> Result<[u8; N], SealError> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(SealError::Random)?;
    Ok(bytes)
}

/// The key that seals and opens. It comes from [`crate::store::Store::vault`].
pub struct Vault(Zeroizing<[u8; KEY]>);

impl fmt::Debug for Vault {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Vault([hidden])")
    }
}

impl Vault {
    /// A new key of random bytes.
    pub(crate) fn random() -> Result<Self, SealError> {
        random().map(|key| Self(Zeroizing::new(key)))
    }

    /// The key that was kept in a file; `None` when these are not the bytes of a key.
    pub(crate) fn of(bytes: &[u8]) -> Option<Self> {
        <[u8; KEY]>::try_from(bytes)
            .ok()
            .map(|key| Self(Zeroizing::new(key)))
    }

    /// The key that a passphrase and a salt give, with Argon2id.
    pub(crate) fn derive(passphrase: &Secret, salt: &[u8]) -> Result<Self, SealError> {
        let params =
            Params::new(MEMORY_KIB, PASSES, LANES, Some(KEY)).map_err(SealError::Passphrase)?;
        let mut key = Zeroizing::new([0; KEY]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(passphrase.expose(), salt, key.as_mut_slice())
            .map_err(SealError::Passphrase)?;
        Ok(Self(key))
    }

    /// The key itself, to keep it in the key file.
    pub(crate) fn key(&self) -> &[u8] {
        self.0.as_slice()
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new((&*self.0).into())
    }

    /// Seals a secret for a place, with a new random nonce each time.
    ///
    /// # Errors
    /// When the system gives no random bytes.
    pub fn seal(&self, place: Place, secret: &Secret) -> Result<Vec<u8>, SealError> {
        let nonce: [u8; NONCE] = random()?;
        let sealed = self
            .cipher()
            .encrypt(
                &XNonce::from(nonce),
                Payload {
                    msg: secret.expose(),
                    aad: &place.bytes(),
                },
            )
            .map_err(|_| SealError::Seal)?;
        let mut bytes = vec![FORMAT];
        bytes.extend_from_slice(&nonce);
        bytes.extend_from_slice(&sealed);
        Ok(bytes)
    }

    /// Opens what was sealed for this place.
    ///
    /// # Errors
    /// `Open` when the key or the place is another one, or the bytes were changed.
    pub fn open(&self, place: Place, sealed: &[u8]) -> Result<Secret, SealError> {
        let (nonce, sealed) = sealed
            .split_first()
            .filter(|(format, _)| **format == FORMAT)
            .and_then(|(_, rest)| rest.split_first_chunk::<NONCE>())
            .ok_or(SealError::Open)?;
        self.cipher()
            .decrypt(
                &XNonce::from(*nonce),
                Payload {
                    msg: sealed,
                    aad: &place.bytes(),
                },
            )
            .map(Secret::from)
            .map_err(|_| SealError::Open)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLACE: Place = Place::new("people", "code", 7);

    fn secret() -> Secret {
        Secret::from(b"topsecret".to_vec())
    }

    #[test]
    fn a_value_opens_in_its_own_place_only() {
        let vault = Vault::random().unwrap();
        let sealed = vault.seal(PLACE, &secret()).unwrap();
        assert_eq!(vault.open(PLACE, &sealed).unwrap().expose(), b"topsecret");
        for place in [
            Place::new("people", "code", 8),
            Place::new("people", "name", 7),
            Place::new("stacks", "code", 7),
            Place::new("peoplecode", "", 7),
        ] {
            assert!(matches!(vault.open(place, &sealed), Err(SealError::Open)));
        }
        let other = Vault::random().unwrap();
        assert!(other.open(PLACE, &sealed).is_err());
    }

    #[test]
    fn every_seal_is_new_and_a_changed_byte_is_noticed() {
        let vault = Vault::random().unwrap();
        let sealed = vault.seal(PLACE, &secret()).unwrap();
        assert_ne!(sealed, vault.seal(PLACE, &secret()).unwrap());
        for at in 0..sealed.len() {
            let mut changed = sealed.clone();
            changed[at] ^= 1;
            assert!(vault.open(PLACE, &changed).is_err(), "byte {at}");
        }
        for short in [0, 1, NONCE, NONCE + 1] {
            assert!(vault.open(PLACE, &sealed[..short]).is_err());
        }
    }

    #[test]
    fn a_passphrase_and_its_salt_give_the_same_key() {
        let passphrase = secret();
        let vault = Vault::derive(&passphrase, &[1; SALT]).unwrap();
        let sealed = vault.seal(PLACE, &secret()).unwrap();
        let again = Vault::derive(&passphrase, &[1; SALT]).unwrap();
        assert!(again.open(PLACE, &sealed).is_ok());
        let salted = Vault::derive(&passphrase, &[2; SALT]).unwrap();
        assert!(salted.open(PLACE, &sealed).is_err());
    }

    #[test]
    fn nothing_shows_a_secret_or_a_key() {
        assert_eq!(format!("{:?}", secret()), "Secret([hidden])");
        let vault = Vault::random().unwrap();
        assert_eq!(format!("{vault:?}"), "Vault([hidden])");
    }
}
