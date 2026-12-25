//! Random tokens that let somebody in: each is shown once, and only its SHA-256 is kept.
//!
//! A hash is looked up in the database, so no comparison here takes care of its time: a stranger
//! cannot choose the hash of what they send.

use std::fmt;

use data_encoding::BASE64URL_NOPAD;
use sha2::{Digest as _, Sha256};
use zeroize::Zeroizing;

use crate::secret::{self, SealError};

/// What is kept of a token.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TokenHash(pub [u8; 32]);

/// 32 random bytes as text, after a prefix.
fn fresh(prefix: &str) -> Result<Zeroizing<String>, SealError> {
    let bytes = Zeroizing::new(secret::random::<32>()?);
    // Room for all of it at once, so that no unwiped copy is left behind.
    let room = prefix.len() + BASE64URL_NOPAD.encode_len(bytes.len());
    let mut text = Zeroizing::new(String::with_capacity(room));
    text.push_str(prefix);
    BASE64URL_NOPAD.encode_append(bytes.as_slice(), &mut text);
    Ok(text)
}

macro_rules! token {
    ($(#[$doc:meta])* $name:ident, $prefix:literal) => {
        $(#[$doc])*
        pub struct $name(Zeroizing<String>);

        impl $name {
            /// A new one.
            ///
            /// # Errors
            /// When the system gives no random bytes.
            pub fn fresh() -> Result<Self, SealError> {
                fresh($prefix).map(Self)
            }

            /// The token itself, to hand it to whom it belongs. Do not write it anywhere.
            #[must_use]
            pub fn expose(&self) -> &str {
                &self.0
            }

            /// What is kept of it, and what it is looked up by.
            #[must_use]
            pub fn hash(&self) -> TokenHash {
                TokenHash(Sha256::digest(self.0.as_bytes()).into())
            }
        }

        /// What a request gave.
        impl From<String> for $name {
            fn from(given: String) -> Self {
                Self(Zeroizing::new(given))
            }
        }

        impl fmt::Debug for $name {
            fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str(concat!(stringify!($name), "([hidden])"))
            }
        }
    };
}

token!(
    /// What a signed-in browser sends with every request.
    SessionToken,
    ""
);
token!(
    /// What a browser keeps after it signed in once, so that the wrong tries of strangers do not
    /// slow it down. It lets nobody in.
    DeviceToken,
    ""
);
token!(
    /// The code in a link that works once.
    LinkCode,
    ""
);
token!(
    /// A key for programs. It starts with `orc_`, so that scanners for leaked secrets find it.
    ApiKey,
    "orc_"
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_32_random_bytes_and_is_never_shown() {
        let key = ApiKey::fresh().unwrap();
        let body = key.expose().strip_prefix("orc_").unwrap();
        assert_eq!(BASE64URL_NOPAD.decode(body.as_bytes()).unwrap().len(), 32);
        assert_ne!(key.expose(), ApiKey::fresh().unwrap().expose());
        assert_eq!(format!("{key:?}"), "ApiKey([hidden])");
        assert_eq!(
            ApiKey::from(key.expose().to_owned()).hash(),
            key.hash(),
            "the same text is found again"
        );
        // SHA-256 of "abc", from the standard.
        let abc = SessionToken::from("abc".to_owned()).hash().0;
        assert_eq!(abc[..4], [0xba, 0x78, 0x16, 0xbf]);
    }
}
