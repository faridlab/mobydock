//! Where the wrong tries of a name are counted: one of a fixed number of buckets, chosen with a key.
//!
//! A count per typed name would need a limit and something to remove, which strangers could use to
//! remove the count of a real name; and it would keep what was typed, which is sometimes a password.

use std::fmt;

use hmac::{Hmac, KeyInit as _, Mac as _};
use sha2::Sha256;
use zeroize::Zeroizing;

use crate::secret::{self, SealError, Secret};

/// The key of the buckets. Without it, a copy of the database tells nothing about what was typed.
pub(crate) struct BucketKey(Secret);

impl fmt::Debug for BucketKey {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("BucketKey([hidden])")
    }
}

impl From<Secret> for BucketKey {
    fn from(secret: Secret) -> Self {
        Self(secret)
    }
}

impl BucketKey {
    pub(crate) fn fresh() -> Result<Self, SealError> {
        let bytes = Zeroizing::new(secret::random::<32>()?);
        Ok(Self(Secret::from(bytes.to_vec())))
    }

    /// The bytes, to seal them.
    pub(crate) fn secret(&self) -> &Secret {
        &self.0
    }

    /// One of 65,536: the first two bytes of HMAC-SHA-256 of the text.
    pub(crate) fn bucket(&self, text: &str) -> Result<u16, SealError> {
        let mut mac =
            Hmac::<Sha256>::new_from_slice(self.0.expose()).map_err(|_| SealError::Seal)?;
        mac.update(text.as_bytes());
        let hash = mac.finalize().into_bytes();
        let (first, _) = hash.split_first_chunk::<2>().ok_or(SealError::Seal)?;
        Ok(u16::from_be_bytes(*first))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bucket_of_a_text_depends_on_the_key() {
        let key = BucketKey::from(Secret::from(vec![1; 32]));
        let other = BucketKey::from(Secret::from(vec![2; 32]));
        let of = |key: &BucketKey| -> Vec<u16> {
            (0..20)
                .map(|number| key.bucket(&format!("name-{number}")).unwrap())
                .collect()
        };
        assert_eq!(of(&key), of(&key));
        assert_ne!(of(&key), of(&other));
        // HMAC-SHA-256 with the key "Jefe", RFC 4231, begins 5b dc.
        let standard = BucketKey::from(Secret::from(b"Jefe".to_vec()));
        let text = "what do ya want for nothing?";
        assert_eq!(standard.bucket(text).unwrap(), 0x5bdc);
    }
}
