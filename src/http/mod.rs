//! `orcargo web`: the stacks of this machine as a page in a browser.
//!
//! Who can use this page can start and stop everything in it, so it answers on this machine only,
//! only to a page that this machine itself served, and only with the key.
//!
//! A request passes, in this order: `server` (how many at once), `socket` (how large and how slow),
//! `entry` (the right name, who is asking, and whether `rules` lets them). Only then is it routed, by `api`.

mod api;
mod assets;
mod entry;
mod key;
mod rules;
mod server;
mod socket;

use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::sync::Arc;
use std::time::Duration;

use tokio::signal::unix::{signal, Signal, SignalKind};

pub use key::{Key, KeyError};
pub(crate) use rules::Endpoint;
#[cfg(test)]
pub(crate) use rules::ADDRESSES;

use crate::accounts::Accounts;
use crate::asker::{Asker, Caller, Role};
use crate::machine::Machine;
use crate::panel::Panel;

/// The port when none is given.
pub const PORT: u16 = 7410;

/// How long a browser may take to say what it wants. Browsers open connections they never use.
const PATIENCE: Duration = Duration::from_secs(5);
/// The largest request that is read, headers included. The page sends far less.
const LARGEST: usize = 16 * 1024;
/// How many requests are in work at the same time, for those we know. Without an end to it, a program
/// that only asks would take the file handles that a running update needs.
const MOST: usize = 32;
/// How many of the [`MOST`] one person may hold, with all their keys and sessions together.
const OF_ONE_PERSON: usize = 8;
/// How many of those all keys of one person may hold, so that a key in wrong hands leaves them room.
const OF_ONE_PERSONS_KEYS: usize = 4;
/// How many callers are looked up at the same time; each opens the database.
const LOOKUPS: usize = 4;
/// The open files the program asks the system for.
const FILES: u64 = 1024;
/// The most connections that wait to be read.
const MOST_WAITING: usize = 256;

/// Listens on this machine only; no setting can open it to the network.
///
/// # Errors
/// When the port cannot be used.
pub fn listen(port: u16) -> io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
}

/// The one thing the server asks about a request for the API: who is this?
///
/// It is asked for every request that carries `Authorization: Bearer`, on a thread where it may wait.
pub trait Identity: Send + Sync + 'static {
    /// Whether `bearer` looks like one that could be somebody's. What does not is refused before
    /// any thread or database is used for it.
    fn may_be(&self, _bearer: &str) -> bool {
        true
    }

    /// Who holds `bearer`, and what they may do now; nothing when it is nobody's.
    ///
    /// # Errors
    /// `Unknown` when that cannot be told now, which is not the same as nobody.
    fn who(&self, bearer: &str) -> Result<Option<Caller>, Unknown>;

    /// Whether a request to an address for nobody brings something that shows it is not a
    /// stranger's, such as a link that waits or a browser that signed in before; and whose.
    fn vouches(&self, _asked: ForNobody, _body: &str) -> Option<Vouched> {
        None
    }
}

/// An address for nobody that can be asked with something which shows it is not a stranger's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForNobody {
    /// Signing in with a name and a password.
    SignIn,
    /// Making the first account.
    Setup,
    /// Seeing whose a link is.
    LookAtLink,
    /// Choosing a password with a link.
    UseLink,
}

/// That a request to an address for nobody is not a stranger's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Vouched {
    /// Whose it is; nobody's yet for a link that makes a new account.
    pub person: Option<i64>,
}

/// Who asks cannot be told now.
#[derive(Debug)]
pub struct Unknown;

/// The key of `orcargo web`: who has it may see and change the stacks.
impl Identity for Key {
    fn who(&self, bearer: &str) -> Result<Option<Caller>, Unknown> {
        Ok(self
            .is(bearer)
            .then_some(Caller::new(Asker::WebKey, Role::Operator)))
    }
}

/// What runs when the server is told to stop, while its port is still open.
pub(crate) type Stopping = Box<dyn FnOnce() + Send>;

/// When the server ends.
pub(crate) enum Until {
    /// When the program is killed.
    Killed,
    /// At `SIGTERM` or `SIGINT`, after which the caller goes on. What is given runs before the port
    /// closes.
    Signal(Stopping),
    /// When a test says so, or forgets the server.
    #[cfg(test)]
    Told(tokio::sync::oneshot::Receiver<()>),
}

impl Until {
    fn signals(self) -> io::Result<Stop> {
        Ok(match self {
            Self::Killed => Stop::Never,
            Self::Signal(stopping) => Stop::Signals(
                signal(SignalKind::terminate())?,
                signal(SignalKind::interrupt())?,
                stopping,
            ),
            #[cfg(test)]
            Self::Told(told) => Stop::Told(told),
        })
    }
}

/// What the server waits for to end.
pub(crate) enum Stop {
    Never,
    Signals(Signal, Signal, Stopping),
    #[cfg(test)]
    Told(tokio::sync::oneshot::Receiver<()>),
}

impl Stop {
    /// Waits for the end; what is returned is run before the port closes.
    async fn wait(self) -> Stopping {
        match self {
            Self::Never => std::future::pending().await,
            Self::Signals(mut terminate, mut interrupt, stopping) => {
                tokio::select! {
                    _ = terminate.recv() => {}
                    _ = interrupt.recv() => {}
                }
                stopping
            }
            #[cfg(test)]
            Self::Told(told) => {
                drop(told.await);
                Box::new(|| {})
            }
        }
    }
}

/// A server for a test, which ends when `told` says so.
#[cfg(test)]
pub(crate) fn serve_told<M>(
    listener: TcpListener,
    panel: Arc<Panel<M>>,
    identity: impl Identity,
    accounts: Option<Arc<Accounts>>,
    told: tokio::sync::oneshot::Receiver<()>,
) -> io::Result<()>
where
    M: Machine + Send + Sync + 'static,
{
    let router = api::router(panel, accounts);
    server::run(listener, Arc::new(identity), router, Until::Told(told))
}

/// Answers browsers until the program is stopped.
///
/// # Errors
/// When the server cannot start; once it answers, it does not return.
pub fn serve<M>(
    listener: TcpListener,
    panel: impl Into<Arc<Panel<M>>>,
    identity: impl Identity,
) -> io::Result<()>
where
    M: Machine + Send + Sync + 'static,
{
    let router = api::router(panel.into(), None);
    server::run(listener, Arc::new(identity), router, Until::Killed)
}

/// The same, until the program gets `SIGTERM` or `SIGINT`.
pub(crate) fn serve_until_signal<M>(
    listener: TcpListener,
    panel: Arc<Panel<M>>,
    identity: impl Identity,
    accounts: Option<Arc<Accounts>>,
    stopping: Stopping,
) -> io::Result<()>
where
    M: Machine + Send + Sync + 'static,
{
    let router = api::router(panel, accounts);
    server::run(
        listener,
        Arc::new(identity),
        router,
        Until::Signal(stopping),
    )
}

#[cfg(test)]
mod tests {
    use std::io::{Read as _, Write as _};
    use std::net::TcpStream;

    use axum::extract::Extension;
    use axum::routing::get;
    use axum::Router;

    use super::*;

    #[test]
    fn a_route_that_is_added_later_is_refused_until_the_table_names_it() {
        let folder = std::env::temp_dir().join(format!("orcargo-later-{}", std::process::id()));
        let key = Key::fresh(&folder.join("web.key")).unwrap();
        let listener = listen(0).unwrap();
        let port = listener.local_addr().unwrap().port();
        let link = key.link(port);
        let (_, given) = link.split_once("key=").unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
        // One address that the table has, and routes that nobody said anything about.
        let who = async |Extension(caller): Extension<Caller>| format!("{:?}", caller.asker);
        let router = Router::new()
            .route("/api/v1/stacks", get(who))
            .route("/api/v1/later", get(who))
            .route("/later", get(who));
        std::thread::spawn(move || server::run(listener, Arc::new(key), router, Until::Killed));
        let ask = |path: &str, header: &str| {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(
                stream,
                "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{header}\r\n"
            )
            .unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).unwrap();
            answer
        };
        let with = format!("Authorization: Bearer {given}\r\n");
        assert!(ask("/api/v1/stacks", &with).ends_with("WebKey"));
        assert!(ask("/api/v1/stacks", "").starts_with("HTTP/1.1 401 "));
        assert!(ask("/api/v1/later", "").starts_with("HTTP/1.1 401 "));
        assert!(ask("/api/v1/later", &with).ends_with("there is nothing here"));
        // Outside the private path there are only the files of the page: the router is not asked at all.
        for header in ["", with.as_str()] {
            assert!(ask("/later", header).starts_with("HTTP/1.1 404 "));
        }
    }
}
