//! Why something about people is refused.

use thiserror::Error;

use super::StoreError;
use crate::people::Busy;
use crate::secret::SealError;

/// Why a sign-in or a change is refused. No sentence here tells whether a name exists to somebody who
/// is not signed in.
#[derive(Debug, Error)]
pub enum AccessError {
    /// The database cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// A secret cannot be sealed, opened or computed.
    #[error(transparent)]
    Seal(#[from] SealError),
    /// Too many passwords are being computed.
    #[error(transparent)]
    Busy(#[from] Busy),
    /// The session ended, or there never was one.
    #[error("sign in again")]
    SignedOut,
    /// The role is not enough.
    #[error("your role does not allow this")]
    NotAllowed,
    /// The password must be given again.
    #[error("give your password again")]
    NeedsConfirm,
    /// An owner made an authenticator app required.
    #[error("set up an authenticator app first")]
    NeedsAuthenticator,
    /// No person or key has this number, or it is not for the one who asks to see.
    #[error("there is nothing with this number")]
    NotFound,
    /// Wrong at sign-in or at a confirmation.
    #[error("the name, the password or the code is wrong")]
    Wrong,
    /// Too soon after a wrong try.
    #[error("wait {0} seconds, then try again")]
    Wait(u64),
    /// A code of an authenticator app that does not fit, while setting it up.
    #[error("the code is not right; look at the app again, and at the clock of this machine")]
    WrongCode,
    /// A link that was used, is too old, or never was.
    #[error("this link does not work any more; ask for a new one")]
    Link,
    /// Somebody has this name.
    #[error("somebody has this name already")]
    NameTaken,
    /// Nobody changes or removes themselves.
    #[error("you cannot do this to yourself")]
    Yourself,
    /// Nothing may take away the last owner who can sign in.
    #[error("there must be an owner who can sign in")]
    LastOwner,
    /// The first owner is there.
    #[error("there are people already")]
    NotFirst,
    /// An owner made it required, so nobody takes their own away.
    #[error("an authenticator app is required here")]
    AuthenticatorRequired,
    /// An owner without an authenticator app of their own may not require one.
    #[error("set up an authenticator app of your own first: requiring one would stop you too")]
    OwnAuthenticatorFirst,
    /// A code came, and nothing is being set up.
    #[error("begin setting up the authenticator app first")]
    NotBegun,
    /// A key with this role cannot be made.
    #[error("a key is a viewer or an operator, and at most your own role")]
    KeyRole,
    /// A key cannot last this long.
    #[error("a key lasts 1 to {} days", crate::people::LONGEST_KEY_DAYS)]
    KeyDays,
}
