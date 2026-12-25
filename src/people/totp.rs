//! Codes of an authenticator app: TOTP, RFC 6238, with SHA-1, six digits and steps of 30 seconds,
//! which is what the apps do.

use std::fmt;

use data_encoding::BASE32_NOPAD;
use hmac::{Hmac, KeyInit as _, Mac as _};
use sha1::Sha1;
use zeroize::Zeroizing;

use super::password::same;
use super::{Moment, Name};
use crate::secret::{self, SealError, Secret};

const STEP: u64 = 30;
const DIGITS: u32 = 6;

/// A code as somebody typed it.
pub struct AppCode(Zeroizing<String>);

impl From<String> for AppCode {
    fn from(typed: String) -> Self {
        Self(Zeroizing::new(typed))
    }
}

impl fmt::Debug for AppCode {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("AppCode([hidden])")
    }
}

#[cfg(test)]
impl AppCode {
    /// The digits, for a test that sends them in a request.
    pub(crate) fn typed(&self) -> &str {
        &self.0
    }
}

/// What the panel and the app of a person share.
pub struct AuthenticatorSecret(Secret);

impl fmt::Debug for AuthenticatorSecret {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("AuthenticatorSecret([hidden])")
    }
}

impl From<Secret> for AuthenticatorSecret {
    fn from(secret: Secret) -> Self {
        Self(secret)
    }
}

impl AuthenticatorSecret {
    /// A new one of 20 random bytes.
    ///
    /// # Errors
    /// When the system gives no random bytes.
    pub fn fresh() -> Result<Self, SealError> {
        let bytes = Zeroizing::new(secret::random::<20>()?);
        Ok(Self(Secret::from(bytes.to_vec())))
    }

    /// The bytes, to seal them.
    #[must_use]
    pub fn secret(&self) -> &Secret {
        &self.0
    }

    /// The secret as a person types it into an app.
    #[must_use]
    pub fn words(&self) -> Zeroizing<String> {
        Zeroizing::new(BASE32_NOPAD.encode(self.0.expose()))
    }

    /// The address that an app reads, also as a picture to scan.
    #[must_use]
    pub fn address(&self, name: &Name) -> Zeroizing<String> {
        // Of the characters a name may have, these two mean something else in an address.
        let label = name.text().replace('+', "%2B").replace('@', "%40");
        Zeroizing::new(format!(
            "otpauth://totp/Orcargo:{label}?secret={}&issuer=Orcargo",
            self.words().as_str()
        ))
    }

    /// The step that this code belongs to: the one of now, or one before or after, and only a step
    /// later than the last one that counted. Keep the answer as the new last one.
    #[must_use]
    pub fn accepts(&self, code: &AppCode, now: Moment, last: u64) -> Option<u64> {
        let current = now.0 / STEP;
        let given = code.0.trim().as_bytes();
        // Every step is computed, so the time does not tell which one was right.
        [
            current.saturating_sub(1),
            current,
            current.saturating_add(1),
        ]
        .into_iter()
        .fold(None, |found, step| {
            let right = self
                .code(step, DIGITS)
                .is_some_and(|code| same(code.as_bytes(), given));
            if right && step > last {
                found.or(Some(step))
            } else {
                found
            }
        })
    }

    /// The code of one step.
    fn code(&self, step: u64, digits: u32) -> Option<Zeroizing<String>> {
        let mut mac = Hmac::<Sha1>::new_from_slice(self.0.expose()).ok()?;
        mac.update(&step.to_be_bytes());
        let hash = mac.finalize().into_bytes();
        // RFC 4226, 5.3: the last four bits say where the four bytes of the number begin.
        let offset = usize::from(hash.last()? & 0x0f);
        let bytes: [u8; 4] = hash.get(offset..)?.first_chunk().copied()?;
        let number = u32::from_be_bytes(bytes) & 0x7fff_ffff;
        let code = number % 10_u32.checked_pow(digits)?;
        let width = usize::try_from(digits).ok()?;
        Some(Zeroizing::new(format!("{code:0width$}")))
    }
}

/// The code that an app would show now.
#[cfg(test)]
pub(crate) fn code_at(secret_words: &str, now: Moment) -> AppCode {
    let bytes = BASE32_NOPAD.decode(secret_words.as_bytes()).unwrap();
    let secret = AuthenticatorSecret(Secret::from(bytes));
    AppCode(secret.code(now.0 / STEP, DIGITS).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn standard() -> AuthenticatorSecret {
        AuthenticatorSecret(Secret::from(b"12345678901234567890".to_vec()))
    }

    #[test]
    fn the_codes_are_those_of_the_test_vectors_of_rfc_6238() {
        for (time, code) in [
            (59, "94287082"),
            (1_111_111_109, "07081804"),
            (1_111_111_111, "14050471"),
            (1_234_567_890, "89005924"),
            (2_000_000_000, "69279037"),
            (20_000_000_000, "65353130"),
        ] {
            let made = standard().code(time / STEP, 8).unwrap();
            assert_eq!(made.as_str(), code, "at {time}");
        }
        assert_eq!(standard().code(1, 6).unwrap().as_str(), "287082");
    }

    #[test]
    fn one_step_early_or_late_counts_and_only_a_later_step_than_the_last() {
        let secret = standard();
        let now = Moment(3000);
        let current = now.0 / STEP;
        let of = |step: u64| AppCode(secret.code(step, DIGITS).unwrap());
        for step in [current - 1, current, current + 1] {
            assert_eq!(secret.accepts(&of(step), now, 0), Some(step));
        }
        for step in [current - 2, current + 2] {
            assert_eq!(secret.accepts(&of(step), now, 0), None);
        }
        assert_eq!(secret.accepts(&of(current), now, current), None);
        assert_eq!(secret.accepts(&of(current - 1), now, current), None);
        assert_eq!(
            secret.accepts(&of(current + 1), now, current),
            Some(current + 1)
        );
        assert_eq!(secret.accepts(&AppCode::from(String::new()), now, 0), None);
    }

    #[test]
    fn an_app_reads_the_secret_as_base32() {
        let secret = standard();
        assert_eq!(secret.words().as_str(), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        let name = Name::parse("ann@x").unwrap();
        assert!(secret
            .address(&name)
            .starts_with("otpauth://totp/Orcargo:ann%40x?secret=GEZD"));
        assert_eq!(format!("{secret:?}"), "AuthenticatorSecret([hidden])");
    }
}
