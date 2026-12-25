//! The accounts of `orcargo serve`: who asks, and the addresses about people. `docs/panel.md` holds
//! the rules; [`crate::store`] keeps them inside its transactions, and this is the way to them from a
//! request.

mod activity;
mod api;
mod proof;
#[cfg(test)]
mod tests;

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use thiserror::Error;

pub(crate) use api::{answer, Request};
pub use proof::answers;

use crate::asker::{Asker, Caller, Role};
use crate::http::{Identity, KeyError};
use crate::people::{ApiKey, Gate, Moment, SessionToken};
use crate::secret::Vault;
use crate::store::{self, AccessError, ShownLink, Store, StoreError, VaultError};

/// How many connections to the database are kept open between requests. Opening one costs more
/// than a millisecond; more than this are used only while requests come all at once.
const KEPT_OPEN: usize = 8;

/// Where the port of `serve` came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PortFrom {
    /// The system holds it, also while the panel is down.
    System,
    /// The program opened it itself. While it was down another program could have had the port and
    /// taken what a browser sent, so every session ends at the start.
    Itself,
}

/// Why the accounts cannot be used, so the panel does not start.
#[derive(Debug, Error)]
pub enum StartError {
    /// The database cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// The key of the sealed secrets cannot be used.
    #[error(transparent)]
    Vault(#[from] VaultError),
    /// The key that proves the panel to the terminal cannot be written.
    #[error(transparent)]
    Proof(#[from] KeyError),
}

/// The accounts of one running panel: one for every thread of it.
pub struct Accounts {
    data: PathBuf,
    open: Mutex<Vec<Store>>,
    /// One for the whole program: it limits how many passwords are computed at a time.
    gate: Gate,
    vault: Vault,
    /// What the terminal commands ask the panel to prove it has.
    proof: proof::Prover,
    clock: Box<dyn Fn() -> u64 + Send + Sync>,
}

impl Accounts {
    /// Opens the accounts for a panel that listens on `port` of this machine, and writes the key
    /// that proves to the terminal commands that it is the panel.
    ///
    /// # Errors
    /// Why the panel must not start.
    pub fn open(
        data: &Path,
        port: u16,
        from: PortFrom,
        clock: impl Fn() -> u64 + Send + Sync + 'static,
    ) -> Result<Self, StartError> {
        Self::with_gate(data, port, from, Gate::default(), clock)
    }

    fn with_gate(
        data: &Path,
        port: u16,
        from: PortFrom,
        gate: Gate,
        clock: impl Fn() -> u64 + Send + Sync + 'static,
    ) -> Result<Self, StartError> {
        let mut store = Store::create(data)?;
        let vault = store.vault()?;
        if from == PortFrom::Itself {
            store.change(|change| change.end_all_sessions())?;
        }
        Ok(Self {
            data: data.to_owned(),
            proof: proof::Prover::fresh(data, port)?,
            open: Mutex::new(vec![store]),
            gate,
            vault,
            clock: Box::new(clock),
        })
    }

    fn now(&self) -> Moment {
        Moment((self.clock)())
    }

    /// Runs `work` with a connection to the database that no other thread uses meanwhile.
    fn with<T, E: From<StoreError>>(
        &self,
        work: impl FnOnce(&mut Store) -> Result<T, E>,
    ) -> Result<T, E> {
        let kept = self
            .open
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .pop();
        let mut store = match kept {
            Some(store) => store,
            // Never made anew here: a data folder that went away is not quietly replaced.
            None => Store::existing(&self.data)?.ok_or_else(|| StoreError::File {
                path: self.data.clone(),
                source: io::ErrorKind::NotFound.into(),
            })?,
        };
        let done = work(&mut store);
        // A transaction that did not end is rolled back when it is dropped, so it can be used again.
        let mut open = self.open.lock().unwrap_or_else(PoisonError::into_inner);
        if open.len() < KEPT_OPEN {
            open.push(store);
        }
        done
    }

    /// The link that makes the first owner, for a panel that holds its port; nothing when there are
    /// people.
    ///
    /// # Errors
    /// When the database cannot be used or the link cannot be made.
    pub fn first_link(&self, by: Option<&Asker>) -> Result<Option<ShownLink>, AccessError> {
        let now = self.now();
        let port = self.proof.port();
        self.with(|store| {
            if store.has_people()? {
                return Ok(None);
            }
            match store::setup_link(store, port, |_| true, by, now) {
                Ok(link) => Ok(Some(link)),
                // Made just now by somebody else.
                Err(store::LinkError::Access(AccessError::NotFirst)) => Ok(None),
                Err(store::LinkError::Access(error)) => Err(error),
                Err(store::LinkError::NoPanel(_)) => Ok(None),
            }
        })
    }

    /// Whether anybody has an account.
    ///
    /// # Errors
    /// When the database cannot be used.
    pub fn has_people(&self) -> Result<bool, StoreError> {
        self.with(|store| store.has_people())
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
    fn who(&self, bearer: &str) -> Option<Caller> {
        self.caller(bearer).unwrap_or_else(|error| {
            // Who cannot be looked up is not let in. The error names files, never what was sent.
            eprintln!("orcargo: cannot tell who asks: {error}");
            None
        })
    }
}

/// The role of who holds the key of `orcargo web`, at the addresses that the accounts answer for it.
const WEB: Role = Role::Operator;
