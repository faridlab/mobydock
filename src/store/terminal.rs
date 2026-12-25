//! What a person does about people in the terminal of the machine. Who can run it already controls
//! Docker, so these ask for no password.

use std::fmt;

use thiserror::Error;
use zeroize::Zeroizing;

use super::{AccessError, Store};
use crate::people::{LinkCode, Moment, Name};

/// The user of the system who runs a command, as the activity names them.
#[derive(Debug, Clone)]
pub struct Terminal(String);

impl Terminal {
    /// The user of this program. The name comes from the environment, so the number of the user,
    /// which does not, is beside it.
    #[must_use]
    pub fn here() -> Self {
        let name = ["SUDO_USER", "USER", "LOGNAME"]
            .into_iter()
            .find_map(|variable| std::env::var(variable).ok())
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "unknown".to_owned());
        let number = rustix::process::getuid().as_raw();
        Self(format!("terminal: {name} (user {number})"))
    }

    /// The words for the activity.
    #[must_use]
    pub fn text(&self) -> &str {
        &self.0
    }
}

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
    by: &Terminal,
    now: Moment,
) -> Result<ShownLink, LinkError> {
    if !answers(port) {
        return Err(LinkError::NoPanel(port));
    }
    let code = store.change(|change| change.first_owner_link(by, now))?;
    Ok(ShownLink::new(port, "setup", &code))
}

/// A link that lets somebody who is locked out choose a new password.
///
/// # Errors
/// When the panel does not answer, or nobody has the name.
pub fn reset_password(
    store: &mut Store,
    name: &Name,
    port: u16,
    answers: impl FnOnce(u16) -> bool,
    by: &Terminal,
    now: Moment,
) -> Result<ShownLink, LinkError> {
    if !answers(port) {
        return Err(LinkError::NoPanel(port));
    }
    let code = store.change(|change| change.reset_link(by, name, now))?;
    Ok(ShownLink::new(port, "link", &code))
}
