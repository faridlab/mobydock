//! What a person does about people in the terminal of the machine. Who can run it already controls
//! Docker, so these ask for no password.

use std::fmt;

use thiserror::Error;
use zeroize::Zeroizing;

use super::{AccessError, ResetLink, Store};
use crate::asker::Asker;
use crate::people::{LinkCode, Moment, Name};

/// A link to show once. It is not shown by `Debug`.
pub struct ShownLink(Zeroizing<String>);

impl ShownLink {
    /// The link, with the code after `#`, which is never sent over a connection.
    fn new(port: u16, kind: &str, code: &LinkCode) -> Self {
        Self(Zeroizing::new(format!(
            "http://127.0.0.1:{port}/#{kind}={}",
            code.expose()
        )))
    }

    /// The link itself.
    #[must_use]
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for ShownLink {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ShownLink([hidden])")
    }
}

/// A reset that was made.
#[derive(Debug)]
pub struct Reset {
    /// The link to show.
    pub link: ShownLink,
    /// Whether no owner can sign in until a link is used; the command says so.
    pub no_owner_can_sign_in: bool,
    /// Other owners who can still sign in; the command names them, and says how to shut them out.
    pub other_owners: Vec<String>,
}

/// Why no link is shown.
#[derive(Debug, Error)]
pub enum LinkError {
    /// Another program may listen there and would get the code.
    #[error("the panel does not answer on port {0}, so no link is made; start `orcargo serve`")]
    NoPanel(u16),
    /// It was refused.
    #[error(transparent)]
    Access(#[from] AccessError),
}

/// The link that makes the first owner. `answers` says whether the panel itself listens on the port.
///
/// # Errors
/// When the panel does not answer, or there are people.
pub fn setup_link(
    store: &mut Store,
    port: u16,
    answers: impl FnOnce(u16) -> bool,
    by: Option<&Asker>,
    now: Moment,
) -> Result<ShownLink, LinkError> {
    if !answers(port) {
        return Err(LinkError::NoPanel(port));
    }
    let code = store.change(|change| change.first_owner_link(by, now))?;
    Ok(ShownLink::new(port, "setup", &code))
}

/// Ends at once what lets somebody in, and makes the link with which they choose a new password.
/// See [`Change::reset_link`](super::Change::reset_link).
///
/// # Errors
/// When the panel does not answer, or nobody has the name.
pub fn reset_password(
    store: &mut Store,
    name: &Name,
    port: u16,
    answers: impl FnOnce(u16) -> bool,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Reset, LinkError> {
    if !answers(port) {
        return Err(LinkError::NoPanel(port));
    }
    let made = store.change(|change| change.reset_link(by, name, now))?;
    Ok(shown(port, made))
}

/// Shuts everybody out, and makes the link with which this name becomes the owner. See
/// [`Change::take_back_panel`](super::Change::take_back_panel).
///
/// # Errors
/// When the panel does not answer.
pub fn take_back_panel(
    store: &mut Store,
    name: &Name,
    port: u16,
    answers: impl FnOnce(u16) -> bool,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Reset, LinkError> {
    if !answers(port) {
        return Err(LinkError::NoPanel(port));
    }
    let made = store.change(|change| change.take_back_panel(by, name, now))?;
    Ok(shown(port, made))
}

fn shown(port: u16, made: ResetLink) -> Reset {
    Reset {
        link: ShownLink::new(port, "link", &made.code),
        no_owner_can_sign_in: made.no_owner_can_sign_in,
        other_owners: made.other_owners,
    }
}
