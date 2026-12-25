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

pub use key::{Key, KeyError};

use crate::machine::Machine;
use crate::panel::Panel;

/// The port when none is given.
pub const PORT: u16 = 7410;

/// How long a browser may take to say what it wants. Browsers open connections they never use.
const PATIENCE: Duration = Duration::from_secs(5);
/// The largest request that is read, headers included. The page sends far less.
const LARGEST: usize = 16 * 1024;
/// How many requests are answered at the same time. Without an end to it, a program that only opens
/// connections would take the file handles that a running update needs.
const MOST: usize = 32;
/// How many of those may be callers without the key, so that the rest stays free for the others.
const STRANGERS: usize = 24;

/// Listens on this machine only; no setting can open it to the network.
///
/// # Errors
/// When the port cannot be used.
pub fn listen(port: u16) -> io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
}

/// Answers browsers until the program is stopped.
///
/// # Errors
/// When the server cannot start; once it answers, it does not return.
pub fn serve<M>(listener: TcpListener, panel: Panel<M>, key: Key) -> io::Result<()>
where
    M: Machine + Send + Sync + 'static,
{
    server::run(listener, key, api::router(Arc::new(panel)))
}

#[cfg(test)]
mod tests {
    use std::io::{Read as _, Write as _};
    use std::net::TcpStream;

    use axum::extract::Extension;
    use axum::routing::get;
    use axum::Router;

    use super::rules::Who;
    use super::*;

    #[test]
    fn a_route_that_is_added_later_is_refused_until_the_table_names_it() {
        let folder = std::env::temp_dir().join(format!("orcargo-later-{}", std::process::id()));
        let key = Key::of(&folder.join("web.key")).unwrap();
        let listener = listen(0).unwrap();
        let port = listener.local_addr().unwrap().port();
        let link = key.link(port);
        let (_, given) = link.split_once("key=").unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
        // One address that the table has, and routes that nobody said anything about.
        let who = async |Extension(who): Extension<Who>| format!("{who:?}");
        let router = Router::new()
            .route("/api/v1/stacks", get(who))
            .route("/api/v1/later", get(who))
            .route("/later", get(who));
        std::thread::spawn(move || server::run(listener, key, router));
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
        assert!(ask("/api/v1/stacks", &with).ends_with("KeyHolder"));
        assert!(ask("/api/v1/stacks", "").starts_with("HTTP/1.1 401 "));
        assert!(ask("/api/v1/later", "").starts_with("HTTP/1.1 401 "));
        assert!(ask("/api/v1/later", &with).ends_with("there is nothing here"));
        // Outside the private path there are only the files of the page: the router is not asked at all.
        for header in ["", with.as_str()] {
            assert!(ask("/later", header).starts_with("HTTP/1.1 404 "));
        }
    }
}
