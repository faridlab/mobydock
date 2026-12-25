//! The server of the web page, asked over a real connection.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::io::{Read, Write};
use std::net::{Ipv4Addr, Shutdown, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use orcargo::asker::Caller;
use orcargo::config::{self, Stack};
use orcargo::http::{self, Key};
use orcargo::machine::{Machine, Output, RunError};
use orcargo::panel::Panel;

#[derive(Default)]
struct Docker {
    /// `docker stats` does not answer until this is opened.
    stuck: AtomicBool,
    opened: (Mutex<bool>, Condvar),
    /// `docker stats` fails in a way nobody planned.
    panics: AtomicBool,
}

impl Docker {
    fn open(&self) {
        *self.opened.0.lock().unwrap() = true;
        self.opened.1.notify_all();
    }
}

struct Pretend(Arc<Docker>);

impl Machine for Pretend {
    fn run(&self, _: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        if args.first() == Some(&"stats") {
            assert!(
                !self.0.panics.load(Ordering::SeqCst),
                "planned by the test, with topsecret1 in it"
            );
            if self.0.stuck.load(Ordering::SeqCst) {
                let (opened, changed) = &self.0.opened;
                drop(
                    changed
                        .wait_while(opened.lock().unwrap(), |opened| !*opened)
                        .unwrap(),
                );
            }
        }
        if args.first() == Some(&"logs") {
            return Ok(Output {
                success: true,
                stdout: "2026-12-25T10:00:00Z line\n".repeat(400_000),
                stderr: String::new(),
            });
        }
        Ok(Output {
            success: true,
            stdout: if args.contains(&"ps") {
                r#"{"Name":"shop-app-1","Service":"app","State":"running"}"#.to_owned()
            } else {
                String::new()
            },
            stderr: String::new(),
        })
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!()
    }
    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!()
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        if path.ends_with(".env") {
            Ok("KEY=topsecret1\n".to_owned())
        } else {
            Err(std::io::ErrorKind::NotFound.into())
        }
    }
    fn replace(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!()
    }
    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!()
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!()
    }
    fn append(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!()
    }
    fn has_variable(&self, _: &str) -> bool {
        false
    }
    fn locked(&self, _: &Path) -> bool {
        false
    }
    fn wait(&self, _: Duration) {}
    fn exists(&self, _: &Path) -> bool {
        false
    }
    fn port_in_use(&self, _: &str, _: u16) -> bool {
        false
    }
    fn now(&self) -> u64 {
        1_800_000_000
    }
}

fn stack(folder: &Path) -> Stack {
    let path = folder.join(config::FILE_NAME);
    std::fs::write(
        &path,
        "version: 1\nname: shop\nenvironments:\n  dev:\n    compose_file: compose.yaml\n    env_file: .env\n",
    )
    .unwrap();
    config::load(&path, None).unwrap()
}

/// A server of its own, on a port that was free. It ends with the test program.
struct Page {
    port: u16,
    key: String,
    docker: Arc<Docker>,
}

/// What came back over a connection.
struct Answer {
    status: u16,
    head: String,
    body: String,
}

impl Page {
    fn start(name: &str) -> Self {
        let folder =
            std::env::temp_dir().join(format!("orcargo-http-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let key = Key::fresh(&folder.join("web.key")).unwrap();
        let listener = http::listen(0).unwrap();
        let address = listener.local_addr().unwrap();
        assert_eq!(address.ip(), Ipv4Addr::LOCALHOST);
        let port = address.port();
        let given = key.link(port).split_once("key=").unwrap().1.to_owned();
        let docker = Arc::<Docker>::default();
        // Four times the same, as one stack may take a quarter of the places only.
        let stacks = (0..4).map(|_| (stack(&folder), Pretend(docker.clone())));
        let panel = Panel::new(
            stacks.collect(),
            Box::new(|_, _, _, _| unreachable!("nothing is changed here")),
        );
        std::thread::spawn(move || http::serve(listener, panel, key));
        Self {
            port,
            key: given,
            docker,
        }
    }

    fn connect(&self) -> TcpStream {
        let stream = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        stream
    }

    fn auth(&self) -> String {
        format!("Authorization: Bearer {}", self.key)
    }

    /// A connection on which a request with the key was sent.
    fn begin(&self, path: &str) -> TcpStream {
        let mut stream = self.connect();
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{}\r\n\r\n",
            self.auth()
        )
        .unwrap();
        stream
    }

    /// Sends these bytes; nothing comes back when the connection is closed without an answer.
    fn send(&self, request: &str) -> Option<Answer> {
        let mut stream = self.connect();
        // The server may close before everything is written.
        drop(stream.write_all(request.as_bytes()));
        answer(&mut stream)
    }

    /// `line` such as `GET /`, with these header lines and a body.
    fn ask(&self, line: &str, headers: &[&str], body: &str) -> Answer {
        let mut lines = headers.join("\r\n");
        if !body.is_empty() {
            lines = format!("{lines}\r\nContent-Length: {}", body.len());
        }
        self.send(&format!("{line} HTTP/1.1\r\n{lines}\r\n\r\n{body}"))
            .unwrap_or_else(|| panic!("no answer to {line} {headers:?}"))
    }

    fn get(&self, path: &str) -> Answer {
        self.ask(
            &format!("GET {path}"),
            &["Host: 127.0.0.1", &self.auth()],
            "",
        )
    }
}

/// Reads until the server closes. Every answer there is must be protected.
fn answer(stream: &mut TcpStream) -> Option<Answer> {
    let mut bytes = Vec::new();
    // A closed connection with bytes of ours unread ends in an error, not in an end.
    if let Err(error) = stream.read_to_end(&mut bytes) {
        assert!(
            !matches!(
                error.kind(),
                std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
            ),
            "the server keeps the connection open"
        );
    }
    if bytes.is_empty() {
        return None;
    }
    let text = String::from_utf8(bytes).unwrap();
    let (head, body) = text.split_once("\r\n\r\n").unwrap();
    let head = head.to_ascii_lowercase();
    for line in [
        "cache-control: no-store",
        "content-security-policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-content-type-options: nosniff",
        "referrer-policy: no-referrer",
        "connection: close",
        "content-type: ",
    ] {
        assert!(head.contains(line), "{line} is missing in {head}");
    }
    for never in ["set-cookie", "access-control-", "keep-alive"] {
        assert!(!head.contains(never), "{never} in {head}");
    }
    Some(Answer {
        status: head.split(' ').nth(1).unwrap().parse().unwrap(),
        head,
        body: body.to_owned(),
    })
}

#[test]
fn the_page_needs_no_key_but_everything_about_a_stack_does() {
    let page = Page::start("key");
    let host = "Host: 127.0.0.1";
    for (path, kind) in [
        ("/", "text/html"),
        ("/app.js", "text/javascript"),
        ("/app.css", "text/css"),
        ("/licenses.md", "text/plain"),
    ] {
        let file = page.ask(&format!("GET {path}"), &[host], "");
        assert_eq!(file.status, 200, "{path}");
        assert!(file.head.contains(&format!("content-type: {kind}")));
    }
    assert_eq!(page.ask("GET /../.env", &[host], "").status, 404);
    for line in ["POST /", "HEAD /", "OPTIONS *", "DELETE /app.js"] {
        assert_eq!(page.ask(line, &[host], "").status, 405, "{line}");
    }
    let wrong = format!("Authorization: Bearer {}", "0".repeat(64));
    let cookie = format!("Cookie: key={}; orcargo.key={}", page.key, page.key);
    let basic = format!("Authorization: {}", page.key);
    let in_address = format!("GET /api/v1/stacks?key={}", page.key);
    for line in [
        "GET /api/v1/stacks",
        "GET /api/v1/stacks/0/status",
        "POST /api/v1/stacks/0/act",
        "OPTIONS /api/v1/stacks",
        "GET /api/v1/",
        "GET /api/v1/nothing",
        "GET /api/stacks",
        "GET /api/v2/stacks",
        &in_address,
    ] {
        // What changes must say what it sends, also before anybody is known.
        let json = "Content-Type: application/json";
        for headers in [
            &[host][..],
            &[host, &wrong],
            &[host, &cookie],
            &[host, &basic],
            &[host, "Authorization: Bearer"],
        ] {
            let mut headers = headers.to_vec();
            headers.push(json);
            let refused = page.ask(line, &headers, "");
            assert_eq!(refused.status, 401, "{line} {headers:?}");
            assert_eq!(refused.body, "401 Unauthorized");
        }
    }
    let stacks = page.get("/api/v1/stacks");
    assert_eq!(stacks.status, 200);
    assert!(stacks.head.contains("content-type: application/json"));
    assert!(stacks.body.contains(r#""name":"shop""#), "{}", stacks.body);
    // The addresses of before, and what there is not.
    for path in [
        "/api/stacks",
        "/api/v1/",
        "/api/v1/nothing",
        "/api/v2/stacks",
    ] {
        assert_eq!(page.get(path).status, 404, "{path}");
    }
    let order = page.ask(
        "POST /api/v1/stacks/0/act",
        &[host, &page.auth(), "Content-Type: application/json"],
        "not an order",
    );
    assert_eq!(
        (order.status, order.body.as_str()),
        (400, "this is not something to do")
    );
}

#[test]
fn only_the_name_127_0_0_1_is_answered_also_with_the_key() {
    let page = Page::start("names");
    let auth = page.auth();
    let hint = format!(
        "Use this address: http://127.0.0.1:{} (or the port of your tunnel)",
        page.port
    );
    let refused = |line: &str, hosts: &[&str]| {
        let mut headers = hosts.to_vec();
        headers.push(&auth);
        let answer = page.ask(line, &headers, "");
        assert_eq!(answer.status, 403, "{line} {hosts:?}");
        assert_eq!(answer.body, hint);
    };
    for path in ["/", "/api/v1/stacks"] {
        let line = format!("GET {path}");
        for host in [
            "Host: localhost",
            "Host: localhost:7410",
            "Host: [::1]:7410",
            "Host: evil.example.com:7410",
            "Host: 127.0.0.1.evil.example.com",
            "Host: evil@127.0.0.1",
            "Host: 127.0.0.1:x",
            "Host: ",
            "Accept: */*",
        ] {
            refused(&line, &[host]);
        }
        refused(&line, &["Host: 127.0.0.1", "Host: evil.example.com"]);
        refused(&line, &["Host: evil.example.com", "Host: 127.0.0.1"]);
        refused(&line, &["Host: 127.0.0.1", "host: 127.0.0.1"]);
        // The address asked for names another machine than the header does.
        for other in ["evil.example.com", "localhost:7410", "x@127.0.0.1"] {
            refused(&format!("GET http://{other}{path}"), &["Host: 127.0.0.1"]);
        }
        refused("GET http://127.0.0.1/", &["Host: evil.example.com"]);
    }
    // Any port is good: an SSH tunnel may use another one on the laptop.
    for host in ["Host: 127.0.0.1", "host: 127.0.0.1:9000"] {
        assert_eq!(
            page.ask("GET /api/v1/stacks", &[host, &auth], "").status,
            200
        );
    }
}

#[test]
fn what_is_too_large_or_not_a_request_gets_no_answer() {
    let page = Page::start("large");
    let start = format!(
        "POST /api/v1/stacks/0/act HTTP/1.1\r\nHost: 127.0.0.1\r\n{}\r\nContent-Type: application/json\r\n",
        page.auth()
    );
    let large = "a".repeat(17 * 1024);
    let half = "a".repeat(9 * 1024);
    let many = "X-One: 1\r\n".repeat(200);
    for request in [
        format!("{start}X-Large: {large}\r\n\r\n"),
        format!("GET /{large} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
        format!("{start}Content-Length: {}\r\n\r\n{large}", large.len()),
        format!("{start}Content-Length: 99999999\r\n\r\n{{}}"),
        format!("{start}Content-Length: -1\r\n\r\n{{}}"),
        format!(
            "{start}X-Half: {half}\r\nContent-Length: {}\r\n\r\n{half}",
            half.len()
        ),
        format!("{start}Transfer-Encoding: chunked\r\n\r\n4400\r\n{large}\r\n0\r\n\r\n"),
        format!("{start}{many}\r\n"),
        "nonsense\r\n\r\n".to_owned(),
        "GET / HTTP/9.9\r\n\r\n".to_owned(),
        "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n".to_owned(),
    ] {
        let start_of_it: String = request.chars().take(200).collect();
        let answer = page.send(&request);
        assert!(
            answer.is_none(),
            "{start_of_it} got {}",
            answer.unwrap().head
        );
    }
    // Just below the most is read.
    let body = "a".repeat(15 * 1024);
    let read = page.send(&format!(
        "{start}Content-Length: {}\r\n\r\n{body}",
        body.len()
    ));
    assert_eq!(read.unwrap().status, 400);
}

#[test]
fn a_client_that_has_no_more_to_send_still_gets_its_answer() {
    let page = Page::start("half");
    let mut stream = page.begin("/api/v1/stacks/0/usage");
    stream.shutdown(Shutdown::Write).unwrap();
    assert_eq!(answer(&mut stream).unwrap().status, 200);
}

#[test]
fn a_request_that_takes_too_long_to_arrive_is_dropped() {
    let page = Arc::new(Page::start("slow"));
    let head = format!(
        "POST /api/v1/stacks/0/act HTTP/1.1\r\nHost: 127.0.0.1\r\n{}\r\nContent-Type: application/json\r\n",
        page.auth()
    );
    let slow = [
        // Nothing at all, headers that trickle in, and a body that does.
        (String::new(), ""),
        (head.clone(), "X: 1\r\n"),
        (format!("{head}Content-Length: 1000\r\n\r\n"), "a"),
    ];
    let waiting: Vec<_> = slow
        .into_iter()
        .map(|(first, then)| {
            let page = page.clone();
            std::thread::spawn(move || {
                let began = Instant::now();
                let mut stream = page.connect();
                stream.write_all(first.as_bytes()).unwrap();
                let mut more = stream.try_clone().unwrap();
                std::thread::spawn(move || {
                    while more.write_all(then.as_bytes()).is_ok() && !then.is_empty() {
                        std::thread::sleep(Duration::from_millis(500));
                    }
                });
                assert!(answer(&mut stream).is_none(), "{first}");
                let took = began.elapsed();
                assert!(
                    took > Duration::from_secs(4) && took < Duration::from_secs(8),
                    "{first}: {took:?}"
                );
            })
        })
        .collect();
    for one in waiting {
        one.join().unwrap();
    }
}

#[test]
fn an_answer_that_nobody_reads_is_given_up() {
    let page = Page::start("unread");
    let mut stream = page.begin("/api/v1/stacks/0/logs?name=shop-app-1");
    // The server waits for a reader from the moment it has an answer, and making this one takes a
    // while on a slow machine. So the time counts from the first byte, which stays unread here.
    assert_eq!(stream.peek(&mut [0]).unwrap(), 1);
    std::thread::sleep(Duration::from_secs(7));
    let mut bytes = Vec::new();
    // Cut off: an end or an error, both before the whole answer.
    drop(stream.read_to_end(&mut bytes));
    let text = String::from_utf8_lossy(&bytes);
    let (head, body) = text.split_once("\r\n\r\n").unwrap();
    let length: usize = head
        .to_ascii_lowercase()
        .lines()
        .find_map(|line| line.strip_prefix("content-length: ").map(str::to_owned))
        .unwrap()
        .parse()
        .unwrap();
    assert!(body.len() < length, "{} of {length}", body.len());
}

#[test]
fn a_change_must_come_from_our_page_or_a_program() {
    let page = Page::start("origin");
    let auth = page.auth();
    let host = "Host: 127.0.0.1:9000";
    let json = "Content-Type: application/json";
    // Says it has a body and sends none: the answer comes at once, so nobody waited for it.
    let before_the_body = |method: &str, headers: &[&str]| {
        let request = format!(
            "{method} /api/v1/stacks/0/act HTTP/1.1\r\nContent-Length: 100\r\n{}\r\n\r\n",
            headers.join("\r\n")
        );
        let began = Instant::now();
        let answer = page.send(&request).unwrap();
        assert!(began.elapsed() < Duration::from_secs(2), "{headers:?}");
        answer.status
    };
    for method in ["POST", "PATCH", "DELETE", "PUT"] {
        for origin in [
            "Origin: http://evil.example.com",
            "Origin: http://127.0.0.1:9001",
            "Origin: http://127.0.0.1",
            "Origin: https://127.0.0.1:9000",
            "Origin: null",
        ] {
            assert_eq!(
                before_the_body(method, &[host, &auth, json, origin]),
                403,
                "{origin}"
            );
        }
        let ours = "Origin: http://127.0.0.1:9000";
        let twice = [host, &auth, json, ours, "Origin: http://evil.example.com"];
        assert_eq!(before_the_body(method, &twice), 403);
        for kind in [
            "Content-Type: text/plain",
            "Content-Type: application/x-www-form-urlencoded",
            "Content-Type: multipart/form-data; boundary=x",
            "Content-Type: application/jsonx",
            "Accept: application/json",
        ] {
            assert_eq!(
                before_the_body(method, &[host, &auth, kind, ours]),
                415,
                "{kind}"
            );
        }
        assert_eq!(before_the_body(method, &[host, json]), 401);
    }
    assert_eq!(before_the_body("PATCH", &[host, &auth, json]), 404);
    for headers in [
        &[host, &auth, json][..],
        &[host, &auth, json, "Origin: http://127.0.0.1:9000"],
        &[host, &auth, "content-type: Application/JSON; charset=utf-8"],
    ] {
        // Let through to the panel, which finds no order in it.
        let answer = page.ask("POST /api/v1/stacks/0/act", headers, "{}");
        assert_eq!(answer.body, "this is not something to do", "{headers:?}");
    }
    // Looking needs neither.
    let look = page.ask(
        "GET /api/v1/stacks",
        &[host, &auth, "Origin: http://evil.example.com"],
        "",
    );
    assert_eq!(look.status, 200);
}

#[test]
fn connections_that_only_open_never_keep_out_who_has_the_key() {
    let page = Page::start("places");
    // Idle ones and half-sent ones count alike.
    let held: Vec<_> = (0..32)
        .map(|number| {
            let mut stream = page.connect();
            if number % 2 == 0 {
                stream.write_all(b"GET / HT").unwrap();
            }
            stream
        })
        .collect();
    let began = Instant::now();
    assert_eq!(page.get("/api/v1/stacks").status, 200);
    assert!(began.elapsed() < Duration::from_secs(2));
    // No more than 24 of them are held: the ones that waited longest were closed to make room.
    let open = held
        .into_iter()
        .filter(|stream| {
            stream.set_nonblocking(true).unwrap();
            matches!(
                stream.peek(&mut [0]),
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock
            )
        })
        .count();
    assert!((20..=24).contains(&open), "{open}");
}

/// Asks again while there is no place.
fn until_answered(page: &Page) -> Answer {
    let until = Instant::now() + Duration::from_secs(3);
    loop {
        if let Some(answer) = page.send("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n") {
            return answer;
        }
        assert!(Instant::now() < until, "no place becomes free");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_slow_docker_holds_up_nothing_else_and_its_work_keeps_its_place() {
    let page = Page::start("stuck");
    page.docker.stuck.store(true, Ordering::SeqCst);
    let mut first = page.begin("/api/v1/stacks/0/usage");
    assert_eq!(page.get("/api/v1/stacks").status, 200);
    assert_eq!(page.get("/").status, 200);
    // Browsers that leave do not free a place while their work still runs.
    let others: Vec<_> = (1..32)
        .map(|number| {
            std::thread::sleep(Duration::from_millis(10));
            page.begin(&format!("/api/v1/stacks/{}/usage", number % 4))
        })
        .collect();
    std::thread::sleep(Duration::from_millis(500));
    drop(others);
    std::thread::sleep(Duration::from_millis(200));
    assert!(page
        .send("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
        .is_none());
    page.docker.open();
    assert_eq!(answer(&mut first).unwrap().status, 200);
    assert_eq!(until_answered(&page).status, 200);
}

#[test]
fn a_panic_ends_that_request_only() {
    let page = Page::start("panic");
    page.docker.panics.store(true, Ordering::SeqCst);
    let broken = page.get("/api/v1/stacks/0/usage");
    assert_eq!(
        (broken.status, broken.body.as_str()),
        (500, "500 Internal Server Error")
    );
    assert_eq!(page.get("/api/v1/stacks").status, 200);
    page.docker.panics.store(false, Ordering::SeqCst);
    assert_eq!(page.get("/api/v1/stacks/0/usage").status, 200);
}

/// Looks somebody up slowly, and counts how many are being looked up at once.
#[derive(Default)]
struct Slow {
    now: AtomicUsize,
    most: AtomicUsize,
}

struct SlowIdentity(Arc<Slow>);

impl http::Identity for SlowIdentity {
    fn who(&self, _: &str) -> Result<Option<Caller>, http::Unknown> {
        let at_once = self.0.now.fetch_add(1, Ordering::SeqCst) + 1;
        self.0.most.fetch_max(at_once, Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(200));
        self.0.now.fetch_sub(1, Ordering::SeqCst);
        Ok(None)
    }
}

#[test]
fn strangers_never_take_the_places_that_are_kept_also_while_they_are_looked_up() {
    let listener = http::listen(0).unwrap();
    let port = listener.local_addr().unwrap().port();
    let slow = Arc::<Slow>::default();
    let identity = SlowIdentity(slow.clone());
    let panel = Panel::new(
        Vec::<(Stack, Pretend)>::new(),
        Box::new(|_, _, _, _| Ok(())),
    );
    std::thread::spawn(move || http::serve(listener, panel, identity));
    let asked: Vec<TcpStream> = (0..40)
        .map(|_| {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            stream
                .write_all(
                    b"GET /api/v1/stacks HTTP/1.1\r\nHost: 127.0.0.1\r\n\
                      Authorization: Bearer somebody\r\n\r\n",
                )
                .unwrap();
            stream
        })
        .collect();
    // Some are dropped before their request is read, to make room; the others are answered in the
    // end, also those that had to wait until one of the lookups was over.
    let answered = asked
        .into_iter()
        .filter_map(|mut stream| {
            let mut answer = String::new();
            stream.read_to_string(&mut answer).ok()?;
            (!answer.is_empty()).then_some(answer)
        })
        .inspect(|answer| assert!(answer.starts_with("HTTP/1.1 401 "), "{answer:?}"))
        .count();
    assert!(answered >= 24, "{answered}");
    assert!(slow.most.load(Ordering::SeqCst) <= 24);
}
