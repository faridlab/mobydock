//! `serve` with a list of stacks and pretend machines, asked over a real connection by somebody a
//! test invents.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::collections::BTreeMap;
use std::io::{Read as _, Write as _};
use std::net::TcpStream;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use orcargo::asker::{Asker, Caller, Role};
use orcargo::config::Stack;
use orcargo::http::{self, Identity, Unknown};
use orcargo::machine::{Machine, Output, RunError};
use orcargo::people::Moment;
use orcargo::serve;
use orcargo::stacks;
use orcargo::store::Store;
use serde_json::Value;

/// How a pretend stack misbehaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Mood {
    #[default]
    Well,
    /// Docker never answers.
    Hangs,
    /// Asking Docker panics.
    Panics,
}

#[derive(Default)]
struct World {
    moods: Mutex<BTreeMap<String, Mood>>,
    /// Watch files, by their path.
    files: Mutex<BTreeMap<PathBuf, String>>,
    /// Never opened: a stack that hangs stays so until the test program ends.
    never: (Mutex<bool>, Condvar),
    panics: AtomicU32,
    sent: AtomicU32,
}

struct Pretend {
    world: Arc<World>,
    name: String,
}

impl Machine for Pretend {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let mood = self
            .world
            .moods
            .lock()
            .unwrap()
            .get(&self.name)
            .copied()
            .unwrap_or_default();
        let line = format!("{program} {}", args.join(" "));
        if line.contains("docker") {
            match mood {
                Mood::Well => {}
                Mood::Hangs => {
                    let (lock, changed) = &self.world.never;
                    drop(
                        changed
                            .wait_while(lock.lock().unwrap(), |open| !*open)
                            .unwrap(),
                    );
                }
                Mood::Panics => {
                    self.world.panics.fetch_add(1, Ordering::SeqCst);
                    panic!("planned by the test");
                }
            }
        }
        let stdout = if line.contains("docker info") {
            r#"{"ServerVersion":"27","MemTotal":1,"DockerRootDir":"/"}"#
        } else if line.contains("config --format") {
            r#"{"services":{"app":{}}}"#
        } else if line.contains("ps -a") {
            r#"{"Name":"app-1","Service":"app","State":"exited","ExitCode":1}"#
        } else if line.contains("df -Pk") {
            "head\n/dev/a 100 41 59 41% /\n"
        } else {
            ""
        };
        Ok(Output {
            success: true,
            stdout: stdout.to_owned(),
            stderr: String::new(),
        })
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        // The chat does not answer, so what is told waits.
        self.world.sent.fetch_add(1, Ordering::SeqCst);
        Ok(Output::default())
    }
    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("nothing is changed here")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        if path.ends_with(".env") {
            Ok("BOT=1:x\nCHAT=1\n".to_owned())
        } else {
            let files = self.world.files.lock().unwrap();
            files
                .get(path)
                .cloned()
                .ok_or_else(|| std::io::ErrorKind::NotFound.into())
        }
    }
    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()> {
        self.world
            .files
            .lock()
            .unwrap()
            .insert(path.to_owned(), text.to_owned());
        Ok(())
    }
    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!()
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!()
    }
    fn append(&self, path: &Path, text: &str) -> std::io::Result<()> {
        self.replace(path, text)
    }
    fn has_variable(&self, _: &str) -> bool {
        false
    }
    fn locked(&self, path: &Path) -> bool {
        std::fs::File::open(path)
            .is_ok_and(|file| matches!(file.try_lock(), Err(std::fs::TryLockError::WouldBlock)))
    }
    fn wait(&self, _: Duration) {}
    fn exists(&self, path: &Path) -> bool {
        self.world.files.lock().unwrap().contains_key(path)
    }
    fn port_in_use(&self, _: &str, _: u16) -> bool {
        false
    }
    fn now(&self) -> u64 {
        1_800_000_000
    }
}

/// Knows one bearer for each role, without a person as the key of `web`, and three people.
struct Invented;

impl Identity for Invented {
    fn who(&self, bearer: &str) -> Result<Option<Caller>, Unknown> {
        let (asker, role) = match bearer {
            "viewer" => (Asker::WebKey, Role::Viewer),
            "operator" => (Asker::WebKey, Role::Operator),
            "one" | "two" | "three" => {
                let id = 1 + i64::from(bearer != "one") + i64::from(bearer == "three");
                let name = bearer.to_owned();
                (Asker::Person { id, name }, Role::Operator)
            }
            _ => return Ok(None),
        };
        Ok(Some(Caller::new(asker, role)))
    }
}

/// The folders of one test, made where the build puts its files: a stack under a shared folder is
/// refused.
struct Folders(PathBuf);

impl Folders {
    fn new(name: &str) -> Self {
        let top = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("serve-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&top).unwrap();
        for folder in [Path::new(env!("CARGO_TARGET_TMPDIR")), &top] {
            std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        Self(top.canonicalize().unwrap())
    }

    fn data(&self) -> PathBuf {
        self.0.join("data")
    }

    /// Adds a watched stack to the list, as `orcargo stacks add` does.
    fn add(&self, name: &str) -> PathBuf {
        let folder = self.0.join(name);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        let file = folder.join("orcargo.yaml");
        std::fs::write(
            &file,
            format!(
                "version: 1\nname: {name}\nenvironments:\n  dev:\n    compose_file: compose.yaml\n    \
                 env_file: .env\n    watch:\n      every: 10s\n      telegram:\n        \
                 token_setting: BOT\n        chat_setting: CHAT\n"
            ),
        )
        .unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
        let mut store = Store::create(&self.data()).unwrap();
        stacks::add(&mut store, &file, None, None, Moment(0)).unwrap();
        folder
    }
}

impl Drop for Folders {
    fn drop(&mut self) {
        drop(std::fs::remove_dir_all(&self.0));
    }
}

/// Starts `serve`. It ends with the test program.
fn start(folders: &Folders, world: &Arc<World>) -> u16 {
    let listener = http::listen(0).unwrap();
    let port = listener.local_addr().unwrap().port();
    let options = serve::Options {
        gateway: None,
        addresses: None,
        data: folders.data(),
        reread: Duration::from_millis(50),
        launch: Box::new(|_, _, _, _| unreachable!("nothing is changed here")),
        accounts: None,
        port: serve::Port::Own,
        stopping: Box::new(|| {}),
    };
    let world = world.clone();
    let machine = move |stack: &Stack| Pretend {
        world: world.clone(),
        name: stack.name.clone(),
    };
    std::thread::spawn(move || serve::run(listener, Invented, options, machine));
    port
}

/// The status of the answer, and its text.
fn ask(port: u16, path: &str, bearer: &str) -> (u16, String) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(20)))
        .unwrap();
    write!(
        stream,
        "GET /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {bearer}\r\n\r\n"
    )
    .unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, body.to_owned())
}

fn json(port: u16, path: &str) -> Value {
    let (status, body) = ask(port, path, "operator");
    assert_eq!(status, 200, "{path}: {body}");
    serde_json::from_str(&body).unwrap()
}

/// Asks until the answer is as wanted.
fn until(port: u16, path: &str, wanted: impl Fn(&Value) -> bool) -> Value {
    let end = Instant::now() + Duration::from_secs(40);
    loop {
        let value = json(port, path);
        if wanted(&value) {
            return value;
        }
        assert!(Instant::now() < end, "{path}: {value}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn named<'a>(all: &'a Value, name: &str) -> &'a Value {
    all.as_array()
        .unwrap()
        .iter()
        .find(|one| one["name"] == name)
        .unwrap_or(&Value::Null)
}

#[test]
fn a_stack_that_hangs_or_panics_stops_nothing_else_and_the_list_is_read_again() {
    let folders = Folders::new("apart");
    let world = Arc::<World>::default();
    world.moods.lock().unwrap().extend([
        ("slow".to_owned(), Mood::Hangs),
        ("broken".to_owned(), Mood::Panics),
    ]);
    folders.add("slow");
    folders.add("broken");
    folders.add("fine");
    let port = start(&folders, &world);

    // The alerts of the good one see its stopped service twice and try to tell, ten seconds apart.
    let problems = until(port, "problems", |all| {
        named(all, "fine")["problems"][0]["label"] == "app"
    });
    let fine = named(&problems, "fine");
    assert_eq!(
        (&fine["watch"], &fine["waiting"]),
        (&"on".into(), &1.into())
    );
    assert_eq!(fine["problems"][0]["since"], 1_800_000_000);
    assert_eq!(named(&problems, "slow")["watch"], "behind");
    assert!(world.panics.load(Ordering::SeqCst) >= 1);
    let broken = named(&problems, "broken");
    assert_eq!(broken["why"], "watching broke off", "{broken}");
    assert_eq!(broken["watch"], "off");

    // Requests about the one that hangs take only their own share of the places.
    let number = named(&json(port, "stacks"), "slow")["number"]
        .as_i64()
        .unwrap();
    let mut hanging = Vec::new();
    for _ in 0..8 {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "GET /api/v1/stacks/{number}/status HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer operator\r\n\r\n"
        )
        .unwrap();
        hanging.push(stream);
    }
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(
        ask(port, &format!("stacks/{number}/usage"), "operator").0,
        429
    );
    assert_eq!(json(port, "stacks/3/status")["name"], "fine");

    // A stack added while it runs is shown and watched, without a restart.
    folders.add("late");
    until(port, "problems", |all| named(all, "late")["watch"] == "on");
    // One that is taken off is gone, and the numbers of the others stay.
    let mut store = Store::create(&folders.data()).unwrap();
    stacks::remove(&mut store, "slow", None, Moment(0)).unwrap();
    let all = until(port, "stacks", |all| all.as_array().unwrap().len() == 3);
    assert_eq!(named(&all, "fine")["number"], 3);
    assert_eq!(ask(port, "stacks/1/status", "operator").0, 404);
}

/// Asks and does not wait; nothing when the answer is not here a moment later, so it is in work.
fn answered_at_once(port: u16, path: &str, bearer: &str, held: &mut Vec<TcpStream>) -> Option<u16> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        stream,
        "GET /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {bearer}\r\n\r\n"
    )
    .unwrap();
    stream
        .set_read_timeout(Some(Duration::from_millis(500)))
        .unwrap();
    let mut answer = String::new();
    if stream.read_to_string(&mut answer).is_err() {
        held.push(stream);
        return None;
    }
    Some(answer.split(' ').nth(1).unwrap().parse().unwrap())
}

#[test]
fn one_person_takes_half_of_what_a_stack_that_hangs_may_hold() {
    let folders = Folders::new("share");
    let world = Arc::<World>::default();
    world
        .moods
        .lock()
        .unwrap()
        .insert("slow".to_owned(), Mood::Hangs);
    folders.add("slow");
    let port = start(&folders, &world);
    until(port, "stacks", |all| all.as_array().unwrap().len() == 1);
    let mut held = Vec::new();
    let mut ask_for = |path: &str, bearer: &str| answered_at_once(port, path, bearer, &mut held);
    let usage = "stacks/1/usage";
    assert_eq!(ask_for(usage, "one"), None);
    assert_eq!(ask_for(usage, "one"), None);
    assert_eq!(ask_for(usage, "one"), Some(429));
    assert_eq!(ask_for(usage, "two"), None);
    assert_eq!(ask_for(usage, "two"), None);
    assert_eq!(ask_for(usage, "three"), Some(429));
    // What asks no program of the stack is not held up, and neither is an order or an answer.
    for path in ["stacks/1/history", "stacks/1/jobs", "stacks/1/job"] {
        assert_eq!(ask_for(path, "three"), Some(200), "{path}");
    }
    for path in ["stacks/1/act", "stacks/1/reply"] {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "POST /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer one\r\n\
             Content-Type: application/json\r\nContent-Length: 2\r\n\r\n{{}}"
        )
        .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.starts_with("HTTP/1.1 400 "), "{path}: {answer}");
    }
}

#[test]
fn a_settings_file_that_others_can_write_is_shown_with_why_and_not_used() {
    let folders = Folders::new("trust");
    let world = Arc::<World>::default();
    let folder = folders.add("shop");
    let port = start(&folders, &world);
    until(port, "problems", |all| all[0]["watch"] == "on");
    std::fs::set_permissions(
        folder.join("orcargo.yaml"),
        std::fs::Permissions::from_mode(0o666),
    )
    .unwrap();
    let all = until(port, "stacks", |all| !all[0]["problem"].is_null());
    assert!(
        all[0]["problem"].as_str().unwrap().contains("chmod"),
        "{all}"
    );
    assert_eq!(ask(port, "stacks/1/status", "operator").0, 503);
    // Why is text of its own, which a viewer does not get.
    let (_, seen) = ask(port, "stacks", "viewer");
    assert!(!seen.contains("chmod"), "{seen}");
    let (_, seen) = ask(port, "problems", "viewer");
    assert!(!seen.contains("chmod"), "{seen}");
    // Nobody, and a viewer where an operator is needed.
    assert_eq!(ask(port, "stacks", "somebody").0, 401);
    assert_eq!(ask(port, "stacks/1/logs?name=app-1", "viewer").0, 403);
}

/// The program itself: it says where it is, and ends well when told to.
#[test]
fn serve_ends_cleanly_on_a_signal() {
    let folders = Folders::new("signal");
    for signal in ["TERM", "INT"] {
        let mut serve = std::process::Command::new(env!("CARGO_BIN_EXE_orcargo"))
            .args(["serve", "--port", "0"])
            .env("ORCARGO_DATA", folders.data())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut out = std::io::BufReader::new(serve.stdout.take().unwrap());
        let mut line = String::new();
        std::io::BufRead::read_line(&mut out, &mut line).unwrap();
        let port: u16 = line
            .strip_prefix("http://127.0.0.1:")
            .and_then(|rest| rest.split(',').next())
            .unwrap()
            .parse()
            .unwrap();
        // An answer shows that it serves, and so listens for signals.
        assert_eq!(ask(port, "stacks", "anything").0, 401);
        let told = std::process::Command::new("kill")
            .args(["-s", signal, &serve.id().to_string()])
            .status()
            .unwrap();
        assert!(told.success());
        let end = Instant::now() + Duration::from_secs(10);
        let status = loop {
            if let Some(status) = serve.try_wait().unwrap() {
                break status;
            }
            assert!(Instant::now() < end, "it does not end at {signal}");
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(status.success(), "{signal}: {status}");
    }
}
