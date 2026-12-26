//! The addresses of `docs/panel.md`, asked over a real connection with real accounts and a pretend
//! stack. Passwords cost almost nothing here, except where the cost is what a test is about.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

mod attacks;
mod every;
mod flows;
mod shapes;

use std::fmt::Write as _;
use std::io::{Read as _, Write as _};
use std::net::TcpStream;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use super::Accounts;
use crate::addresses::Addresses;
use crate::asker::Role;
use crate::config::{self, Stack};
use crate::gateway::name::Name;
use crate::gateway::plan::Held;
use crate::http::{self, Identity};
use crate::machine::{Machine, Output, RunError};
use crate::panel::Panel;
use crate::people::{Gate, Moment, SessionToken};
use crate::store::Number;

/// When the tests begin.
const T: u64 = 1_800_000_000;
const PASSWORD: &str = "correct horse battery";
const OTHER: &str = "another long password";

/// What happens once, the next time a machine is asked for the time.
type Meanwhile = Arc<Mutex<Option<Box<dyn FnOnce() + Send>>>>;

/// A machine on which every program says nothing and succeeds.
#[derive(Default)]
struct Pretend(Meanwhile);

impl Machine for Pretend {
    fn run(&self, _: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        // What Docker Compose says about the stack, for its addresses.
        let stdout = if args.contains(&"config") {
            r#"{"name":"shop","services":{"web":{"expose":["8080","53/udp"],"ports":[{"target":9000,"protocol":"tcp"},{"target":5353,"protocol":"udp"}]}}}"#.to_owned()
        } else {
            String::new()
        };
        Ok(Output {
            success: true,
            stdout,
            stderr: String::new(),
        })
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!()
    }
    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("nothing is changed here")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        if path.ends_with(".env") {
            Ok(String::new())
        } else {
            std::fs::read_to_string(path)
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
        let act = self.0.lock().unwrap().take();
        if let Some(act) = act {
            act();
        }
        T
    }
}

/// A folder of one test, with a stack in it.
struct Folder(PathBuf, Meanwhile);

/// Sets the rights, whatever new files get here: a settings file that others can change is refused.
fn allow(path: &Path, mode: u32) {
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
}

impl Folder {
    fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let count = COUNT.fetch_add(1, Ordering::SeqCst);
        // Beside the test program, not in the folder for temporary files: on many machines everybody
        // writes in that one, and a stack in such a folder is refused.
        let program = std::env::current_exe().unwrap();
        let name = format!("orcargo-accounts-{}-{count}", std::process::id());
        let path = program.parent().unwrap().join(name);
        std::fs::create_dir_all(&path).unwrap();
        allow(&path, 0o755);
        std::fs::write(
            path.join(config::FILE_NAME),
            "version: 1\nname: shop\nenvironments:\n  dev:\n    compose_file: compose.yaml\n    \
             env_file: .env\n",
        )
        .unwrap();
        allow(&path.join(config::FILE_NAME), 0o644);
        Self(path, Meanwhile::default())
    }

    fn data(&self) -> PathBuf {
        self.0.join("data")
    }

    fn stack(&self) -> Stack {
        config::load(&self.0.join(config::FILE_NAME), None).unwrap()
    }

    fn panel(&self) -> Arc<Panel<Pretend>> {
        let panel = Panel::new(
            vec![(self.stack(), Pretend::default())],
            Box::new(|_, _, _, _| Ok(())),
        );
        let addresses =
            Addresses::new(self.data(), Pretend(self.1.clone()), |_| Pretend::default());
        Arc::new(panel.with_addresses(Box::new(addresses)))
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        drop(std::fs::remove_dir_all(&self.0));
    }
}

/// A server on a port of its own, which ends when this is dropped.
struct Server {
    port: u16,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl Server {
    fn start(
        folder: &Folder,
        accounts: impl FnOnce(u16) -> Option<Arc<Accounts>>,
        identity: impl FnOnce(Option<&Arc<Accounts>>) -> Box<dyn Identity>,
    ) -> (Self, Option<Arc<Accounts>>) {
        let listener = http::listen(0).unwrap();
        let port = listener.local_addr().unwrap().port();
        let accounts = accounts(port);
        let identity = Boxed(identity(accounts.as_ref()));
        let (stop, told) = tokio::sync::oneshot::channel();
        let panel = folder.panel();
        let theirs = accounts.clone();
        let thread = std::thread::spawn(move || {
            http::serve_told(listener, panel, identity, theirs, told).unwrap();
        });
        let server = Self {
            port,
            stop: Some(stop),
            thread: Some(thread),
        };
        (server, accounts)
    }

    fn send(&self, method: &str, path: &str, bearer: Option<&str>, body: &str) -> Reply {
        send(self.port, method, path, bearer, body)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop = None;
        if let Some(thread) = self.thread.take() {
            drop(thread.join());
        }
    }
}

struct Boxed(Box<dyn Identity>);

impl Identity for Boxed {
    fn may_be(&self, bearer: &str) -> bool {
        self.0.may_be(bearer)
    }

    fn who(&self, bearer: &str) -> Result<Option<crate::asker::Caller>, http::Unknown> {
        self.0.who(bearer)
    }

    fn vouches(&self, asked: http::ForNobody, body: &str) -> Option<http::Vouched> {
        self.0.vouches(asked, body)
    }
}

struct Reply {
    status: u16,
    head: String,
    body: String,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|_| panic!("{}", self.body))
    }

    fn retry_after(&self) -> Option<u64> {
        self.head
            .lines()
            .filter_map(|line| line.split_once(": "))
            .find(|(name, _)| name.eq_ignore_ascii_case("retry-after"))
            .map(|(_, value)| value.parse().unwrap())
    }
}

fn send(port: u16, method: &str, path: &str, bearer: Option<&str>, body: &str) -> Reply {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(30)))
        .unwrap();
    let mut request = format!("{method} /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\n");
    if let Some(bearer) = bearer {
        write!(request, "Authorization: Bearer {bearer}\r\n").unwrap();
    }
    if method != "GET" {
        write!(
            request,
            "Content-Type: application/json\r\nContent-Length: {}\r\n",
            body.len()
        )
        .unwrap();
    }
    write!(request, "\r\n{body}").unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap_or_else(|| {
        panic!("{method} {path}: no answer: {answer:?}");
    });
    Reply {
        status: head.split(' ').nth(1).unwrap().parse().unwrap(),
        head: head.to_owned(),
        body: body.to_owned(),
    }
}

/// Somebody who is signed in.
#[derive(Clone)]
struct Member {
    id: i64,
    token: String,
}

/// A panel with its accounts, and a clock the test sets.
struct World {
    server: Server,
    accounts: Arc<Accounts>,
    clock: Arc<AtomicU64>,
    folder: Folder,
}

impl World {
    /// Nobody has an account yet.
    fn empty() -> Self {
        Self::with_gate(Gate::cheap())
    }

    fn with_gate(gate: Gate) -> Self {
        let folder = Folder::new();
        let clock = Arc::new(AtomicU64::new(T));
        let theirs = clock.clone();
        let data = folder.data();
        let (server, accounts) = Server::start(
            &folder,
            |port| {
                let now = move || theirs.load(Ordering::SeqCst);
                let accounts = Accounts::with_gate(&data, port, gate, now).unwrap();
                Some(Arc::new(accounts))
            },
            |accounts| Box::new(accounts.unwrap().clone()),
        );
        Self {
            server,
            accounts: accounts.unwrap(),
            clock,
            folder,
        }
    }

    fn now(&self) -> u64 {
        self.clock.load(Ordering::SeqCst)
    }

    fn pass(&self, seconds: u64) {
        self.clock.fetch_add(seconds, Ordering::SeqCst);
    }

    fn send(&self, method: &str, path: &str, bearer: Option<&str>, body: &str) -> Reply {
        self.server.send(method, path, bearer, body)
    }

    /// A request that must succeed, and its answer.
    fn ok(&self, method: &str, path: &str, who: &Member, body: &Value) -> Value {
        let body = if body.is_null() {
            String::new()
        } else {
            body.to_string()
        };
        let reply = self.send(method, path, Some(&who.token), &body);
        assert_eq!(reply.status, 200, "{method} {path}: {}", reply.body);
        reply.json()
    }

    /// The first owner, made as the terminal does.
    fn owner(&self, name: &str) -> Member {
        let link = self.accounts.first_link(None).unwrap().unwrap();
        let (_, code) = link.expose().split_once("#setup=").unwrap();
        let body = json!({ "code": code, "name": name, "password": PASSWORD });
        let reply = self.send("POST", "setup", None, &body.to_string());
        assert_eq!(reply.status, 200, "{}", reply.body);
        self.member(reply.json()["token"].as_str().unwrap())
    }

    fn member(&self, token: &str) -> Member {
        let now = Moment(self.now());
        let signed = self
            .accounts
            .with(|store| store.session(&SessionToken::from(token.to_owned()), now))
            .unwrap()
            .unwrap();
        Member {
            id: signed.person.0,
            token: token.to_owned(),
        }
    }

    /// Invites somebody and uses their link.
    fn add(&self, by: &Member, name: &str, role: Role) -> Member {
        let invited = self.ok("POST", "people", by, &json!({ "name": name, "role": role }));
        let body = json!({ "code": invited["code"], "password": PASSWORD });
        let reply = self.send("POST", "link", None, &body.to_string());
        assert_eq!(reply.status, 200, "{}", reply.body);
        self.member(reply.json()["token"].as_str().unwrap())
    }

    /// A key of somebody, as its text and its number.
    fn key(&self, by: &Member, role: Role) -> (String, i64) {
        let made = self.ok("POST", "keys", by, &json!({ "name": "ci", "role": role }));
        (
            made["key"].as_str().unwrap().to_owned(),
            made["id"].as_i64().unwrap(),
        )
    }

    /// Sets up an authenticator app, and answers with its secret.
    fn authenticator(&self, who: &Member) -> String {
        let begun = self.ok("POST", "me/authenticator", who, &json!({}));
        let secret = begun["secret"].as_str().unwrap().to_owned();
        let code = self.code(&secret);
        self.ok("POST", "me/authenticator", who, &json!({ "code": code }));
        secret
    }

    /// The code that the app shows now.
    fn code(&self, secret: &str) -> String {
        crate::people::code_at(secret, Moment(self.now()))
            .typed()
            .to_owned()
    }

    /// The stack of this world on the list, as the addresses see it.
    fn stack_with_addresses(&self) -> i64 {
        // As `stacks add` keeps it: without a link in the path.
        let folder = std::fs::canonicalize(&self.folder.0).unwrap();
        let folder = folder.to_str().unwrap().to_owned();
        self.accounts
            .with(|store| {
                store.change(|change| change.add_stack(&folder, "orcargo.yaml", "dev", "shop"))
            })
            .unwrap()
            .unwrap()
            .0
    }

    /// An added address of a stack, and its number.
    fn added_address(&self, stack: i64, name: &str) -> i64 {
        let name = Name::parse(name).unwrap();
        let port = std::num::NonZeroU16::new(8080).unwrap();
        self.accounts
            .with(|store| {
                store.change(|change| change.add_address(&name, Number(stack), "web", port))
            })
            .unwrap()
            .unwrap()
    }

    /// A name that became free while a stack asks for it.
    fn free_name(&self, stack: i64, name: &str) {
        self.added_address(stack, name);
        let held = Held {
            name: Name::parse(name).unwrap(),
            stack: None,
            service: "web".to_owned(),
            port: std::num::NonZeroU16::new(8080).unwrap(),
            upstreams: Vec::new(),
        };
        self.accounts
            .with(|store| store.change(|change| change.hold_names(&[held])))
            .unwrap();
    }

    /// A stack on the list, to take off.
    fn listed_stack(&self) -> i64 {
        self.accounts
            .with(|store| {
                store.change(|change| change.add_stack("/srv/shop", "orcargo.yaml", "dev", "shop"))
            })
            .unwrap()
            .unwrap()
            .0
    }
}
