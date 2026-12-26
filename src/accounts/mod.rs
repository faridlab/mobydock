//! The accounts of `orcargo serve`: who asks, and the addresses about people. `docs/panel.md` holds
//! the rules; [`crate::store`] keeps them inside its transactions, and this is the way to them from a
//! request.

mod activity;
mod api;
#[cfg(test)]
mod tests;

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use thiserror::Error;

pub(crate) use api::{answer, refusal, Request};

use crate::asker::{Asker, Caller, Role};
use crate::http::{ForNobody, Identity, Unknown, Vouched};
use crate::people::{ApiKey, Gate, Moment, SessionToken};
use crate::secret::Vault;
use crate::store::{self, AccessError, ShownLink, Store, StoreError, VaultError};

/// Why the accounts cannot be used, so the panel does not start.
#[derive(Debug, Error)]
pub enum StartError {
    /// The database cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// The key of the sealed secrets cannot be used.
    #[error(transparent)]
    Vault(#[from] VaultError),
}

/// The accounts of one running panel: one for every thread of it.
pub struct Accounts {
    data: PathBuf,
    /// One for the whole program: it limits how many passwords are computed at a time.
    gate: Gate,
    vault: Vault,
    /// Where the panel listens, for the link it shows.
    port: u16,
    /// Set once somebody has an account: there is always an owner from then on.
    people: AtomicBool,
    clock: Box<dyn Fn() -> u64 + Send + Sync>,
}

impl Accounts {
    /// Opens the accounts for a panel that listens on `port` of this machine.
    ///
    /// # Errors
    /// Why the panel must not start.
    pub fn open(
        data: &Path,
        port: u16,
        clock: impl Fn() -> u64 + Send + Sync + 'static,
    ) -> Result<Self, StartError> {
        Self::with_gate(data, port, Gate::default(), clock)
    }

    fn with_gate(
        data: &Path,
        port: u16,
        gate: Gate,
        clock: impl Fn() -> u64 + Send + Sync + 'static,
    ) -> Result<Self, StartError> {
        let mut store = Store::create(data)?;
        let vault = store.vault()?;
        Ok(Self {
            data: data.to_owned(),
            port,
            people: AtomicBool::new(false),
            gate,
            vault,
            clock: Box::new(clock),
        })
    }

    /// What a panel does before it answers its first request. Only one panel runs on a data folder.
    ///
    /// Whatever was being tried when the last one ended is over. And when this one opened its own
    /// port, every session ends: another program could have held the port and received them.
    ///
    /// # Errors
    /// When it cannot be done; the panel must then not start.
    pub(crate) fn start(&self, own_port: bool) -> Result<(), StoreError> {
        self.with(|store| {
            store.change(|change| {
                change.forget_trying()?;
                if own_port {
                    change.end_all_sessions()?;
                }
                Ok::<_, StoreError>(())
            })
        })
    }

    fn now(&self) -> Moment {
        Moment((self.clock)())
    }

    /// Runs `work` with a connection to the database of its own. One is opened each time: that
    /// costs about a tenth of a millisecond, and a connection is not shared between threads.
    fn with<T, E: From<StoreError>>(
        &self,
        work: impl FnOnce(&mut Store) -> Result<T, E>,
    ) -> Result<T, E> {
        // Never made anew here: a data folder that went away is not quietly replaced.
        let mut store = Store::existing(&self.data)?.ok_or_else(|| StoreError::File {
            path: self.data.clone(),
            source: io::ErrorKind::NotFound.into(),
        })?;
        work(&mut store)
    }

    /// The link that makes the first owner, for a panel that holds its port; nothing when there are
    /// people.
    ///
    /// # Errors
    /// When the database cannot be used or the link cannot be made.
    pub fn first_link(&self, by: Option<&Asker>) -> Result<Option<ShownLink>, AccessError> {
        let now = self.now();
        let port = self.port;
        self.with(|store| {
            if store.has_people()? {
                return Ok(None);
            }
            match store::setup_link(store, port, |_| true, by, now) {
                Ok(link) => Ok(Some(link)),
                // Made just now by somebody else.
                Err(
                    store::LinkError::Access(AccessError::NotFirst) | store::LinkError::NoPanel(_),
                ) => Ok(None),
                Err(store::LinkError::Access(error)) => Err(error),
            }
        })
    }

    /// Whether it was seen already that somebody has an account.
    pub(crate) fn knows_of_people(&self) -> bool {
        self.people.load(Ordering::Relaxed)
    }

    /// Whether anybody has an account.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn has_people(&self) -> Result<bool, StoreError> {
        if self.people.load(Ordering::Relaxed) {
            return Ok(true);
        }
        let people = self.with(|store| store.has_people())?;
        self.people.store(people, Ordering::Relaxed);
        Ok(people)
    }

    /// Who holds this bearer now.
    fn caller(&self, bearer: &str) -> Result<Option<Caller>, StoreError> {
        let now = self.now();
        let bearer = bearer.to_owned();
        self.with(|store| {
            if bearer.starts_with("orc_") {
                let holder = store.key(&ApiKey::from(bearer), now)?;
                return Ok(holder.map(|holder| {
                    Caller::new(
                        Asker::Key {
                            id: holder.key.0,
                            name: holder.name,
                            person_id: holder.person.0,
                            person: holder.person_name,
                        },
                        holder.role,
                    )
                }));
            }
            let signed = store.session(&SessionToken::from(bearer), now)?;
            Ok(signed.map(|signed| Caller {
                asker: Asker::Person {
                    id: signed.person.0,
                    name: signed.name,
                },
                role: signed.role,
                session: Some(signed.session),
                must_set_up: signed.must_set_up,
            }))
        })
    }
}

/// A key for programs starts with `orc_`; anything else is a session.
impl Identity for Arc<Accounts> {
    fn may_be(&self, bearer: &str) -> bool {
        has_the_shape_of_a_token(bearer.strip_prefix("orc_").unwrap_or(bearer))
    }

    fn who(&self, bearer: &str) -> Result<Option<Caller>, Unknown> {
        self.caller(bearer).map_err(|error| {
            // The error names files, never what was sent.
            eprintln!("orcargo: cannot tell who asks: {error}");
            Unknown
        })
    }

    fn vouches(&self, asked: ForNobody, body: &str) -> Option<Vouched> {
        api::vouches(self, asked, body)
    }
}

/// 32 bytes in base64url.
fn has_the_shape_of_a_token(text: &str) -> bool {
    text.len() == 43
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// The role of who holds the key of `orcargo web`, at the addresses that the accounts answer for it.
const WEB: Role = Role::Operator;
