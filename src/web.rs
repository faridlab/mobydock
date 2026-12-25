//! `mobydock web`: the same as `status --json`, as a page in a browser. It changes nothing.
//!
//! Access to this page is access to what `status` says, so it answers on this machine only, and only to
//! a page that this machine itself served.

use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// The port when none is given.
pub const PORT: u16 = 7410;

/// Two pages that ask at the same time get one look: it runs Docker and the commands of the stack.
const FRESH: Duration = Duration::from_secs(5);
/// How long a browser may take to say what it wants. Browsers open connections they never use.
const PATIENCE: Duration = Duration::from_secs(5);
/// The largest request that is read. A browser sends far less.
const LARGEST: usize = 16 * 1024;

const PAGE: &str = include_str!("../webapp/page/index.html");
const SCRIPT: &str = include_str!("../webapp/page/app.js");
const STYLE: &str = include_str!("../webapp/page/app.css");
const LICENSES: &str = include_str!("../webapp/page/licenses.md");

/// What a request asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wanted {
    /// A file that is part of this program: its type and its text.
    File(&'static str, &'static str),
    /// How the stack is now.
    Status,
    /// Nothing that is given: the status line, which is also the text.
    Refused(&'static str),
}

/// Reads the first line and the headers of a request.
fn wanted(head: &str) -> Wanted {
    let mut lines = head.lines();
    let mut first = lines.next().unwrap_or_default().split(' ');
    let (Some(method), Some(target)) = (first.next(), first.next()) else {
        return Wanted::Refused("400 Bad Request");
    };
    let headers: Vec<(&str, &str)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name, value.trim()))
        .collect();
    let header = |wanted: &str| {
        headers
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
            .map(|(_, value)| *value)
    };
    // Another site can point a name of its own at this machine, and would then read the answer.
    if !header("host").is_some_and(is_this_machine) {
        return Wanted::Refused("403 Forbidden");
    }
    // Nor may another site make this machine work, even when it cannot read the answer.
    if header("sec-fetch-site").is_some_and(|site| site == "cross-site") && target != "/" {
        return Wanted::Refused("403 Forbidden");
    }
    if method != "GET" {
        return Wanted::Refused("405 Method Not Allowed");
    }
    match target.split('?').next().unwrap_or_default() {
        "/" => Wanted::File("text/html; charset=utf-8", PAGE),
        "/app.js" => Wanted::File("text/javascript; charset=utf-8", SCRIPT),
        "/app.css" => Wanted::File("text/css; charset=utf-8", STYLE),
        "/licenses.md" => Wanted::File("text/plain; charset=utf-8", LICENSES),
        "/status.json" => Wanted::Status,
        _ => Wanted::Refused("404 Not Found"),
    }
}

/// Any port is good: an SSH tunnel may use another one on the laptop.
fn is_this_machine(host: &str) -> bool {
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|byte| byte.is_ascii_digit()) => name,
        _ => host,
    };
    name == "127.0.0.1" || name.eq_ignore_ascii_case("localhost")
}

/// The first line and the headers, or nothing when they are too large, too slow or not text.
fn read_head(stream: &mut (impl Read + ?Sized), until: Instant) -> Option<String> {
    let mut bytes = Vec::new();
    let mut part = [0; 1024];
    while !bytes.windows(4).any(|four| four == b"\r\n\r\n") {
        let count = stream.read(&mut part).ok()?;
        if count == 0 || bytes.len() + count > LARGEST || Instant::now() > until {
            return None;
        }
        bytes.extend_from_slice(part.get(..count)?);
    }
    String::from_utf8(bytes).ok()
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

/// The last look at the stack, shared by everyone who asks.
struct Looks<F> {
    look: F,
    last: Mutex<Option<(Instant, String)>>,
}

impl<F: Fn() -> Option<String>> Looks<F> {
    /// One look at a time: who asks during a look waits for it and gets the same answer.
    fn now(&self) -> Option<String> {
        // A look that panicked left the answer before it, and its age still says whether that is usable.
        let mut last = self.last.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((made, text)) = last.as_ref() {
            if made.elapsed() < FRESH {
                return Some(text.clone());
            }
        }
        let text = (self.look)()?;
        *last = Some((Instant::now(), text.clone()));
        Some(text)
    }

    fn answer(&self, stream: &mut TcpStream) -> io::Result<()> {
        stream.set_read_timeout(Some(PATIENCE))?;
        stream.set_write_timeout(Some(PATIENCE))?;
        let Some(head) = read_head(stream, Instant::now() + PATIENCE) else {
            return Ok(());
        };
        let plain = "text/plain; charset=utf-8";
        match wanted(&head) {
            Wanted::File(kind, text) => send(stream, "200 OK", kind, text),
            Wanted::Refused(status) => send(stream, status, plain, status),
            Wanted::Status => match self.now() {
                Some(text) => send(stream, "200 OK", "application/json", &text),
                None => send(stream, "500 Internal Server Error", plain, "no result"),
            },
        }
    }
}

/// Listens on this machine only; no setting can open it to the network.
///
/// # Errors
/// When the port cannot be used.
pub fn listen(port: u16) -> io::Result<TcpListener> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
}

/// Answers browsers until the program is stopped. `look` gives the JSON of `status`.
pub fn serve(listener: &TcpListener, look: impl Fn() -> Option<String> + Sync) {
    let looks = &Looks {
        look,
        last: Mutex::new(None),
    };
    std::thread::scope(|scope| {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else {
                // Out of file handles, for example: give the open connections time to end.
                std::thread::sleep(Duration::from_millis(100));
                continue;
            };
            let answer = move || {
                // A browser that went away does not need its answer.
                drop(looks.answer(&mut stream));
            };
            // Without a thread to spare, this browser gets no answer and the page says so.
            drop(std::thread::Builder::new().spawn_scoped(scope, answer));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn ask(line: &str, headers: &str) -> Wanted {
        wanted(&format!("{line} HTTP/1.1\r\n{headers}\r\n\r\n"))
    }

    #[test]
    fn gives_the_page_and_the_status() {
        let host = "Host: 127.0.0.1:7410";
        assert!(matches!(ask("GET /", host), Wanted::File(_, PAGE)));
        assert_eq!(ask("GET /status.json", host), Wanted::Status);
        assert_eq!(ask("GET /../.env", host), Wanted::Refused("404 Not Found"));
        assert_eq!(wanted(""), Wanted::Refused("400 Bad Request"));
    }

    #[test]
    fn a_tunnel_may_use_another_port() {
        assert_eq!(
            ask("GET /status.json", "host: localhost:9000"),
            Wanted::Status
        );
        assert_eq!(ask("GET /status.json", "Host: LOCALHOST"), Wanted::Status);
    }

    #[test]
    fn another_name_for_this_machine_is_refused() {
        let refused = Wanted::Refused("403 Forbidden");
        for headers in [
            "Host: evil.example.com:7410",
            "Host: localhost.evil.example.com",
            "Host: 127.0.0.1.evil.example.com:7410",
            "Accept: */*",
        ] {
            assert_eq!(ask("GET /status.json", headers), refused, "{headers}");
            assert_eq!(ask("GET /", headers), refused, "{headers}");
        }
    }

    #[test]
    fn another_site_cannot_make_it_look() {
        let headers = "Host: localhost:7410\r\nSec-Fetch-Site: cross-site";
        assert_eq!(
            ask("GET /status.json", headers),
            Wanted::Refused("403 Forbidden")
        );
        // Following a link to the page is fine.
        assert!(matches!(ask("GET /", headers), Wanted::File(..)));
    }

    #[test]
    fn only_reads() {
        for method in ["POST", "PUT", "DELETE"] {
            assert_eq!(
                ask(&format!("{method} /status.json"), "Host: localhost"),
                Wanted::Refused("405 Method Not Allowed")
            );
        }
    }

    #[test]
    fn a_request_without_an_end_is_dropped() {
        let until = Instant::now() + PATIENCE;
        assert_eq!(read_head(&mut &b"GET / HTTP/1.1\r\n"[..], until), None);
        assert_eq!(read_head(&mut io::repeat(b'a'), until), None);
    }

    #[test]
    fn who_asks_soon_after_gets_the_same_look() {
        let count = AtomicU32::new(0);
        let looks = Looks {
            look: || Some(count.fetch_add(1, Ordering::Relaxed).to_string()),
            last: Mutex::new(None),
        };
        assert_eq!(looks.now(), looks.now());
        assert_eq!(count.load(Ordering::Relaxed), 1);
    }

    #[test]
    fn answers_a_browser_while_another_says_nothing() {
        let listener = listen(0).unwrap();
        let address = listener.local_addr().unwrap();
        assert!(address.ip().is_loopback());
        std::thread::spawn(move || serve(&listener, || Some("{\"name\":\"shop\"}".to_owned())));
        let _silent = TcpStream::connect(address).unwrap();
        let mut stream = TcpStream::connect(address).unwrap();
        stream.set_read_timeout(Some(PATIENCE / 2)).unwrap();
        write!(
            stream,
            "GET /status.json HTTP/1.1\r\nHost: {address}\r\n\r\n"
        )
        .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 200 OK\r\n"), "{answer}");
        assert!(answer.ends_with("\r\n\r\n{\"name\":\"shop\"}"), "{answer}");
    }
}
