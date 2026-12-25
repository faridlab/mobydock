//! The accounts of the program itself, as it is run: nothing it says holds a secret, the links are
//! not shown to a pipe, and it does not start when its sealed secrets cannot be opened.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Output, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use orcargo::lock;
use orcargo::people::Moment;
use orcargo::store::DATABASE;
use orcargo::store::{self, Store};
use serde_json::{json, Value};

const PASSWORD: &str = "a-password-of-the-owner";
const WRONG: &str = "a-password-that-is-wrong";

struct Data(PathBuf);

impl Data {
    fn new(test: &str) -> Self {
        let path = std::env::temp_dir().join(format!("orcargo-said-{test}-{}", std::process::id()));
        drop(std::fs::remove_dir_all(&path));
        Self(path)
    }

    fn program(&self, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_orcargo"));
        command
            .args(args)
            .env("ORCARGO_DATA", &self.0)
            .env_remove("ORCARGO_SECRET")
            .stdin(Stdio::null());
        command
    }

    fn output(&self, args: &[&str]) -> Output {
        self.program(args).output().unwrap()
    }
}

impl Drop for Data {
    fn drop(&mut self) {
        drop(std::fs::remove_dir_all(&self.0));
    }
}

/// A `serve` that runs, and is ended when it is dropped.
struct Serving {
    child: Child,
    out: BufReader<ChildStdout>,
    said: String,
    port: u16,
}

impl Serving {
    fn start(data: &Data) -> Self {
        let mut child = data
            .program(&["serve", "--port", "0"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        let mut said = String::new();
        out.read_line(&mut said).unwrap();
        let port = said
            .strip_prefix("http://127.0.0.1:")
            .and_then(|rest| rest.split(',').next())
            .unwrap()
            .parse()
            .unwrap();
        Self {
            child,
            out,
            said,
            port,
        }
    }

    fn ask(&self, method: &str, path: &str, bearer: Option<&str>, body: &str) -> (u16, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", self.port)).unwrap();
        let bearer =
            bearer.map_or_else(String::new, |it| format!("Authorization: Bearer {it}\r\n"));
        write!(
            stream,
            "{method} /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{bearer}\
             Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        let (head, body) = answer.split_once("\r\n\r\n").unwrap();
        (
            head.split(' ').nth(1).unwrap().parse().unwrap(),
            body.to_owned(),
        )
    }

    /// Everything it wrote, after it is ended.
    fn end(mut self) -> String {
        self.child.kill().unwrap();
        self.child.wait().unwrap();
        self.out.read_to_string(&mut self.said).unwrap();
        let errors = self.child.stderr.as_mut().unwrap();
        errors.read_to_string(&mut self.said).unwrap();
        std::mem::take(&mut self.said)
    }
}

impl Drop for Serving {
    fn drop(&mut self) {
        // Ended already, when the test got to `end`.
        drop(self.child.kill());
        drop(self.child.wait());
    }
}

fn now() -> Moment {
    Moment(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs(),
    )
}

fn field(answer: &(u16, String), name: &str) -> String {
    assert_eq!(answer.0, 200, "{}", answer.1);
    let value: Value = serde_json::from_str(&answer.1).unwrap();
    value[name].as_str().unwrap().to_owned()
}

#[test]
fn what_the_program_says_holds_no_secret_and_links_are_not_shown_to_a_pipe() {
    let data = Data::new("secrets");
    let serving = Serving::start(&data);
    let mut store = Store::existing(&data.0).unwrap().unwrap();
    let link = store::setup_link(&mut store, serving.port, |_| true, None, now()).unwrap();
    let code = link.expose().split_once("#setup=").unwrap().1.to_owned();

    let body = json!({ "code": code, "name": "ann", "password": PASSWORD }).to_string();
    let first = serving.ask("POST", "setup", None, &body);
    let token = field(&first, "token");
    let device = field(&first, "device");
    let body = json!({ "name": "ann", "password": WRONG }).to_string();
    assert_eq!(serving.ask("POST", "session", None, &body).0, 401);
    let body = json!({ "name": "ann", "password": PASSWORD, "device": device }).to_string();
    let second = field(&serving.ask("POST", "session", None, &body), "token");
    let body = json!({ "name": "ci", "role": "viewer" }).to_string();
    let key = field(&serving.ask("POST", "keys", Some(&token), &body), "key");
    assert_eq!(serving.ask("GET", "stacks", Some(&key), "").0, 200);
    let begun = serving.ask("POST", "me/authenticator", Some(&token), "{}");
    let secret = field(&begun, "secret");
    let secrets = [
        PASSWORD, WRONG, &code, &token, &second, &device, &key, &secret,
    ];

    // What is not understood is refused without saying it back.
    for body in [
        json!({ "name": "ann", "password": PASSWORD, "more": WRONG }).to_string(),
        json!({ "name": "ann", "password": [PASSWORD] }).to_string(),
        format!("{{\"name\": \"ann\", \"password\": \"{PASSWORD}"),
    ] {
        let (status, answer) = serving.ask("POST", "session", None, &body);
        assert_eq!(status, 400, "{answer}");
        assert!(secrets.iter().all(|one| !answer.contains(one)), "{answer}");
    }
    for bearer in [format!("{token}x"), format!("{key}x")] {
        let (status, answer) = serving.ask("GET", "me", Some(&bearer), "");
        assert_eq!(status, 401);
        assert!(!answer.contains(&bearer));
    }
    let (_, activity) = serving.ask("GET", "activity", Some(&token), "");
    assert!(
        secrets.iter().all(|one| !activity.contains(one)),
        "{activity}"
    );

    // A link lets its holder in, so these two show none to a pipe, and change nothing.
    for args in [
        &["setup-link"][..],
        &["reset-password", "ann"],
        &["reset-password", "ann", "--shut-out-others", "--yes"],
    ] {
        let done = data.output(args);
        let errors = String::from_utf8(done.stderr).unwrap();
        assert!(!done.status.success() && done.stdout.is_empty(), "{args:?}");
        assert!(errors.contains("in a terminal only"), "{errors}");
    }
    assert_eq!(serving.ask("GET", "me", Some(&token), "").0, 200);

    let said = serving.end();
    // Without a terminal the first link is not shown: only how to get one.
    assert!(!said.contains("#setup="), "{said}");
    for one in secrets {
        assert!(!said.contains(one), "{said}");
    }
    // Nor does the folder keep one as it was given: each is a hash there, or sealed.
    for file in std::fs::read_dir(&data.0).unwrap() {
        let file = file.unwrap().path();
        if file.is_file() {
            let kept = std::fs::read(&file).unwrap();
            for one in secrets {
                assert!(
                    !kept.windows(one.len()).any(|part| part == one.as_bytes()),
                    "{} holds a secret",
                    file.display()
                );
            }
        }
    }
}

/// Waits for a program that should end by itself.
fn ended(mut child: Child) -> Output {
    let limit = Instant::now() + Duration::from_secs(10);
    while child.try_wait().unwrap().is_none() {
        if Instant::now() > limit {
            child.kill().unwrap();
            panic!("it did not end: {:?}", child.wait_with_output().unwrap());
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    child.wait_with_output().unwrap()
}

#[test]
fn a_second_panel_on_the_same_data_folder_is_refused_and_ends_no_session() {
    let data = Data::new("second");
    let serving = Serving::start(&data);
    let mut store = Store::existing(&data.0).unwrap().unwrap();
    let link = store::setup_link(&mut store, serving.port, |_| true, None, now()).unwrap();
    let code = link.expose().split_once("#setup=").unwrap().1.to_owned();
    let body = json!({ "code": code, "name": "ann", "password": PASSWORD }).to_string();
    let token = field(&serving.ask("POST", "setup", None, &body), "token");

    let second = data
        .program(&["serve", "--port", "0"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let done = ended(second);
    let errors = String::from_utf8(done.stderr).unwrap();
    assert!(!done.status.success() && done.stdout.is_empty());
    assert!(errors.contains("already runs"), "{errors}");
    assert_eq!(serving.ask("GET", "me", Some(&token), "").0, 200);

    // The commands of the terminal find the panel by what it holds, not by asking the port.
    assert_eq!(lock::panel_port(&data.0).unwrap(), Some(serving.port));
    serving.end();
    assert_eq!(lock::panel_port(&data.0).unwrap(), None);
}

#[test]
fn a_panel_is_refused_before_the_database_is_touched() {
    let data = Data::new("untouched");
    Store::make_folder(&data.0).unwrap();
    let _held = lock::panel(&data.0, 7410).unwrap();
    let child = data
        .program(&["serve", "--port", "0"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let done = ended(child);
    let errors = String::from_utf8(done.stderr).unwrap();
    assert!(errors.contains("already runs"), "{errors}");
    assert!(!data.0.join(DATABASE).exists());
}

#[test]
fn a_panel_that_stops_is_not_found_from_the_moment_its_port_closes() {
    let data = Data::new("stops");
    let mut serving = Serving::start(&data);
    // The first line comes before the server is up. An answer says that it is, its handler of the
    // stop signal included, so the lock below does not hold up the start.
    assert_eq!(serving.ask("GET", "hello", None, "").0, 200);
    let database = rusqlite::Connection::open(data.0.join(DATABASE)).unwrap();
    database.execute_batch("BEGIN IMMEDIATE").unwrap();
    // A request whose work waits for the database, so that the program ends late.
    let body = json!({ "name": "ann", "password": PASSWORD }).to_string();
    let mut waits = TcpStream::connect(("127.0.0.1", serving.port)).unwrap();
    write!(
        waits,
        "POST /api/v1/session HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
    std::thread::sleep(Duration::from_millis(500));
    let stop = Command::new("kill")
        .arg(serving.child.id().to_string())
        .status()
        .unwrap();
    assert!(stop.success());
    let limit = Instant::now() + Duration::from_secs(10);
    while TcpStream::connect(("127.0.0.1", serving.port)).is_ok() {
        assert!(Instant::now() < limit);
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(serving.child.try_wait().unwrap(), None, "it ended already");
    assert_eq!(lock::panel_port(&data.0).unwrap(), None);
    // It still holds the folder: no second panel beside it.
    assert!(lock::panel(&data.0, 7410).is_err());
}

#[test]
fn a_panel_whose_secrets_cannot_be_opened_says_why_and_does_not_start() {
    let data = Data::new("vault");
    Serving::start(&data).end();
    std::fs::remove_file(data.0.join("secret.key")).unwrap();
    let done = data.output(&["serve", "--port", "0"]);
    let errors = String::from_utf8(done.stderr).unwrap();
    assert!(!done.status.success() && done.stdout.is_empty());
    assert!(
        errors.contains("the panel cannot start") && errors.contains("is gone"),
        "{errors}"
    );
}
