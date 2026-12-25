//! `mobydock web`: the stacks of this machine as a page in a browser.
//!
//! Who can use this page can start and stop everything in it, so it answers on this machine only,
//! only to a page that this machine itself served, and only with the key.

use std::fmt::Write as _;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::os::unix::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread::Scope;
use std::time::{Duration, Instant};

use thiserror::Error;

use crate::machine::Machine;
use crate::panel::{Ask, Panel};

/// The port when none is given.
pub const PORT: u16 = 7410;

/// How long a browser may take to say what it wants. Browsers open connections they never use.
const PATIENCE: Duration = Duration::from_secs(5);
/// The largest request that is read. The page sends far less.
const LARGEST: usize = 16 * 1024;
/// How many requests are answered at the same time. Without an end to it, a program that only opens
/// connections would take the file handles that a running update needs.
const MOST: usize = 32;

const PAGE: &str = include_str!("../webapp/page/index.html");
const SCRIPT: &str = include_str!("../webapp/page/app.js");
const STYLE: &str = include_str!("../webapp/page/app.css");
const LICENSES: &str = include_str!("../webapp/page/licenses.md");
const PLAIN: &str = "text/plain; charset=utf-8";

/// Why there is no key.
#[derive(Debug, Error)]
pub enum KeyError {
    /// The file cannot be used.
    #[error("cannot use the key in {path}: {source}")]
    File {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: io::Error,
    },
    /// Others on this machine can read it.
    #[error("others on this machine can read {0}; remove it, and the next start makes a new key")]
    Open(PathBuf),
    /// It holds something else.
    #[error("{0} holds no key; remove it, and the next start makes a new one")]
    Form(PathBuf),
}

/// The secret that lets a browser in.
pub struct Key(String);

impl Key {
    /// Reads the key, or makes one that only its owner can read. It stays the same after a restart, so
    /// a browser needs it once.
    ///
    /// # Errors
    /// Why there is no key that is safe to use.
    pub fn of(path: &Path) -> Result<Self, KeyError> {
        let at = |source| KeyError::File {
            path: path.to_owned(),
            source,
        };
        let mut file = match File::open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Self::make(path),
            Err(error) => return Err(at(error)),
        };
        if file.metadata().map_err(at)?.mode() & 0o077 != 0 {
            return Err(KeyError::Open(path.to_owned()));
        }
        let mut text = String::new();
        file.read_to_string(&mut text).map_err(at)?;
        let text = text.trim();
        if text.len() == 64 && text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            Ok(Self(text.to_owned()))
        } else {
            Err(KeyError::Form(path.to_owned()))
        }
    }

    fn make(path: &Path) -> Result<Self, KeyError> {
        let make = || {
            let mut bytes = [0; 32];
            File::open("/dev/urandom")?.read_exact(&mut bytes)?;
            let key = bytes.iter().fold(String::new(), |mut key, byte| {
                // Writing to a String cannot fail.
                let _: std::fmt::Result = write!(key, "{byte:02x}");
                key
            });
            if let Some(folder) = path.parent() {
                std::fs::create_dir_all(folder)?;
            }
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(path)?;
            writeln!(file, "{key}")?;
            Ok(Self(key))
        };
        make().map_err(|source| KeyError::File {
            path: path.to_owned(),
            source,
        })
    }

    /// The address that gives the key to a browser. What follows `#` is never sent over a connection.
    /// It says `127.0.0.1`: `localhost` can also mean `::1`, where another program may listen and would
    /// get the key.
    #[must_use]
    pub fn link(&self, port: u16) -> String {
        format!("http://127.0.0.1:{port}/#key={}", self.0)
    }

    /// Takes the same time for every wrong key of the right length.
    fn is(&self, given: &str) -> bool {
        given.len() == self.0.len()
            && given
                .bytes()
                .zip(self.0.bytes())
                .fold(0, |all, (a, b)| all | (a ^ b))
                == 0
    }
}

/// What a request asks for.
#[derive(Debug, Clone, Copy)]
enum Wanted<'a> {
    /// A file that is part of this program: its type and its text.
    File(&'static str, &'static str),
    /// Something about the stacks.
    Panel(Ask<'a>),
    /// The page under a name it does not answer to.
    OtherName,
    /// Nothing that is given: the status line, which is also the text.
    Refused(&'static str),
}

/// The value of a header.
fn header<'a>(head: &'a str, wanted: &str) -> Option<&'a str> {
    head.lines()
        .skip(1)
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
        .map(|(_, value)| value.trim())
}

/// Reads the first line and the headers of a request.
fn wanted<'a>(head: &'a str, body: &'a str, key: &Key) -> Wanted<'a> {
    let mut first = head.lines().next().unwrap_or_default().split(' ');
    let (Some(method), Some(target)) = (first.next(), first.next()) else {
        return Wanted::Refused("400 Bad Request");
    };
    // Another site can point a name of its own at this machine, and would then read the answer.
    if !header(head, "host").is_some_and(is_this_machine) {
        return Wanted::OtherName;
    }
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if let Some(path) = path.strip_prefix("/api/") {
        // The key comes in a header, not a cookie: a browser never adds it to a request of another
        // site, and programs on other ports never see it.
        let given = header(head, "authorization").and_then(|value| value.strip_prefix("Bearer "));
        if !given.is_some_and(|given| key.is(given)) {
            return Wanted::Refused("401 Unauthorized");
        }
        return Wanted::Panel(Ask {
            method,
            path,
            query,
            body,
        });
    }
    if method != "GET" {
        return Wanted::Refused("405 Method Not Allowed");
    }
    match path {
        "/" => Wanted::File("text/html; charset=utf-8", PAGE),
        "/app.js" => Wanted::File("text/javascript; charset=utf-8", SCRIPT),
        "/app.css" => Wanted::File("text/css; charset=utf-8", STYLE),
        "/licenses.md" => Wanted::File(PLAIN, LICENSES),
        _ => Wanted::Refused("404 Not Found"),
    }
}

/// Any port is good: an SSH tunnel may use another one on the laptop.
fn is_this_machine(host: &str) -> bool {
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|byte| byte.is_ascii_digit()) => name,
        _ => host,
    };
    // Not `localhost`; see `Key::link`.
    name == "127.0.0.1"
}

/// The headers and the body, or nothing when they are too large, too slow or not text.
fn read_request(stream: &mut (impl Read + ?Sized), until: Instant) -> Option<(String, String)> {
    let mut bytes = Vec::new();
    let mut part = [0; 1024];
    let mut more = |bytes: &mut Vec<u8>| {
        let count = stream.read(&mut part).ok()?;
        if count == 0 || bytes.len() + count > LARGEST || Instant::now() > until {
            return None;
        }
        bytes.extend_from_slice(part.get(..count)?);
        Some(())
    };
    let end = loop {
        if let Some(end) = bytes.windows(4).position(|four| four == b"\r\n\r\n") {
            break end + 4;
        }
        more(&mut bytes)?;
    };
    let head = String::from_utf8(bytes.get(..end)?.to_vec()).ok()?;
    let length: usize = match header(&head, "content-length") {
        Some(length) => length.parse().ok()?,
        None => 0,
    };
    let whole = end.checked_add(length).filter(|whole| *whole <= LARGEST)?;
    while bytes.len() < whole {
        more(&mut bytes)?;
    }
    let body = String::from_utf8(bytes.get(end..whole)?.to_vec()).ok()?;
    Some((head, body))
}

fn send(stream: &mut impl Write, status: &str, kind: &str, body: &str) -> io::Result<()> {
    let length = body.len();
    write!(
        stream,
        "HTTP/1.1 {status}\r\n\
         Content-Type: {kind}\r\n\
         Content-Length: {length}\r\n\
         Cache-Control: no-store\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; \
         connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Referrer-Policy: no-referrer\r\n\
         Connection: close\r\n\r\n{body}"
    )?;
    stream.flush()
}

fn answer<'s, M: Machine + Sync>(
    stream: &mut TcpStream,
    scope: &'s Scope<'s, '_>,
    panel: &'s Panel<M>,
    key: &Key,
) -> io::Result<()> {
    stream.set_read_timeout(Some(PATIENCE))?;
    stream.set_write_timeout(Some(PATIENCE))?;
    let Some((head, body)) = read_request(stream, Instant::now() + PATIENCE) else {
        return Ok(());
    };
    match wanted(&head, &body, key) {
        Wanted::File(kind, text) => send(stream, "200 OK", kind, text),
        Wanted::Refused(status) => send(stream, status, PLAIN, status),
        Wanted::OtherName => {
            let port = stream.local_addr()?.port();
            let text =
                format!("Use this address: http://127.0.0.1:{port} (or the port of your tunnel)");
            send(stream, "403 Forbidden", PLAIN, &text)
        }
        Wanted::Panel(ask) => match panel.answer(scope, ask) {
            Ok(text) => send(stream, "200 OK", "application/json", &text),
            Err(refusal) => send(stream, refusal.status, PLAIN, &refusal.message),
        },
    }
}

/// Listens on this machine only; no setting can open it to the network.
///
/// # Errors
/// When the port cannot be used.
pub fn listen(port: u16) -> io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
}

/// One of the requests that are answered now.
struct Place<'a>(&'a AtomicUsize);

impl<'a> Place<'a> {
    fn take(open: &'a AtomicUsize) -> Option<Self> {
        let place = Self(open);
        // Dropping the place gives it back, also when there was none left.
        (open.fetch_add(1, Ordering::Relaxed) < MOST).then_some(place)
    }
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Answers browsers until the program is stopped.
pub fn serve<M: Machine + Sync>(listener: &TcpListener, panel: &Panel<M>, key: &Key) {
    let open = AtomicUsize::new(0);
    let open = &open;
    std::thread::scope(|scope| {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else {
                // Out of file handles, for example: give the open connections time to end.
                std::thread::sleep(Duration::from_millis(100));
                continue;
            };
            let Some(place) = Place::take(open) else {
                continue;
            };
            let work = move || {
                let _place = place;
                // A browser that went away does not need its answer.
                drop(answer(&mut stream, scope, panel, key));
            };
            // Without a thread to spare, this browser gets no answer and the page says so.
            drop(std::thread::Builder::new().spawn_scoped(scope, work));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOST: &str = "Host: 127.0.0.1:7410";

    fn key() -> Key {
        Key("ab".repeat(32))
    }

    /// The status line, or `file` or `panel`.
    fn ask(line: &str, headers: &str) -> &'static str {
        match wanted(&format!("{line} HTTP/1.1\r\n{headers}\r\n\r\n"), "", &key()) {
            Wanted::File(..) => "file",
            Wanted::Panel(_) => "panel",
            Wanted::OtherName => "other name",
            Wanted::Refused(status) => status,
        }
    }

    #[test]
    fn the_page_needs_no_key_but_everything_about_a_stack_does() {
        assert_eq!(ask("GET /", HOST), "file");
        assert_eq!(ask("GET /../.env", HOST), "404 Not Found");
        assert_eq!(ask("POST /", HOST), "405 Method Not Allowed");
        let with = |given: &str| format!("{HOST}\r\nauthorization: Bearer {given}");
        for line in ["GET /api/stacks", "POST /api/stacks/0/act"] {
            assert_eq!(ask(line, HOST), "401 Unauthorized");
            assert_eq!(ask(line, &with("")), "401 Unauthorized");
            assert_eq!(ask(line, &with(&"ac".repeat(32))), "401 Unauthorized");
            assert_eq!(ask(line, &with(&"ab".repeat(32))), "panel");
        }
    }

    #[test]
    fn a_tunnel_may_use_another_port() {
        assert_eq!(ask("GET /", "host: 127.0.0.1:9000"), "file");
        assert_eq!(ask("GET /", "Host: 127.0.0.1"), "file");
    }

    #[test]
    fn another_name_for_this_machine_is_refused_also_with_the_key() {
        for host in [
            "Host: evil.example.com:7410",
            "Host: localhost:7410",
            "Host: [::1]:7410",
            "Host: 127.0.0.1.evil.example.com:7410",
            "Accept: */*",
        ] {
            let headers = format!("{host}\r\nAuthorization: Bearer {}", "ab".repeat(32));
            assert_eq!(ask("GET /api/stacks", &headers), "other name", "{host}");
            assert_eq!(ask("GET /", &headers), "other name", "{host}");
        }
    }

    #[test]
    fn reads_a_body_and_drops_what_is_too_large_or_has_no_end() {
        let until = Instant::now() + PATIENCE;
        let read = |text: &str| read_request(&mut text.as_bytes(), until);
        let (_, body) = read("POST / HTTP/1.1\r\nContent-Length: 2\r\n\r\n{}rest").unwrap();
        assert_eq!(body, "{}");
        for text in [
            "GET / HTTP/1.1\r\n",
            "POST / HTTP/1.1\r\nContent-Length: 9\r\n\r\n{}",
            "POST / HTTP/1.1\r\nContent-Length: 99999999\r\n\r\n{}",
            "POST / HTTP/1.1\r\nContent-Length: 18446744073709551615\r\n\r\n{}",
            "POST / HTTP/1.1\r\nContent-Length: -1\r\n\r\n{}",
        ] {
            assert!(read(text).is_none(), "{text}");
        }
        assert!(read_request(&mut io::repeat(b'a'), until).is_none());
    }

    #[test]
    fn requests_beyond_the_most_wait_for_no_place() {
        let open = AtomicUsize::new(0);
        let mut places: Vec<_> = (0..MOST).filter_map(|_| Place::take(&open)).collect();
        assert_eq!(places.len(), MOST);
        assert!(Place::take(&open).is_none());
        places.pop();
        assert!(Place::take(&open).is_some());
    }

    #[test]
    fn the_key_stays_the_same_and_belongs_to_one_person() {
        use std::os::unix::fs::PermissionsExt as _;
        let folder = std::env::temp_dir().join(format!("mobydock-key-{}", std::process::id()));
        let path = folder.join("web.key");
        drop(std::fs::remove_dir_all(&folder));
        let first = Key::of(&path).unwrap().link(1);
        assert_eq!(Key::of(&path).unwrap().link(1), first);
        assert_eq!(std::fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(matches!(Key::of(&path), Err(KeyError::Open(_))));
        std::fs::remove_file(&path).unwrap();
        assert_ne!(Key::of(&path).unwrap().link(1), first);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
