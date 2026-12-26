//! `watch` against a pretend server and a pretend chat.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use orcargo::config::{self, Stack};
use orcargo::machine::{Machine, Output, RunError};
use orcargo::watch::{WatchError, Watcher};

const START: u64 = 1_800_000_000;
const TOKEN: &str = "123:bot-secret";

struct Server {
    files: RefCell<HashMap<PathBuf, String>>,
    docker: Cell<bool>,
    state: Cell<&'static str>,
    restarts: Cell<u64>,
    backup_age: Cell<u64>,
    /// What `df` says.
    disk: Cell<&'static str>,
    backup_questions: Cell<u32>,
    certificate: Cell<&'static str>,
    /// The state of the gateway's container; empty when there is none.
    gateway: Cell<&'static str>,
    updating: Cell<bool>,
    disk_full: Cell<bool>,
    online: Cell<bool>,
    clock: Cell<u64>,
    chat: RefCell<Vec<String>>,
}

impl Server {
    fn new() -> Self {
        Self {
            files: RefCell::new(HashMap::from([(
                "/srv/shop/.env".into(),
                format!("BOT={TOKEN}\nCHAT=-42\n"),
            )])),
            docker: Cell::new(true),
            state: Cell::new("running"),
            restarts: Cell::new(0),
            backup_age: Cell::new(3_600),
            disk: Cell::new("head\n/dev/a 100 41 59 41% /\n"),
            backup_questions: Cell::new(0),
            certificate: Cell::new("Jan  1 00:00:00 2030 GMT"),
            gateway: Cell::new(""),
            updating: Cell::new(false),
            disk_full: Cell::new(false),
            online: Cell::new(true),
            clock: Cell::new(START),
            chat: RefCell::default(),
        }
    }

    /// Looks a number of times, one minute apart, and gives what arrived in the chat.
    fn look(&self, watcher: &mut Watcher<'_>, times: u32) -> Vec<String> {
        for _ in 0..times {
            self.clock.set(self.clock.get() + 60);
            for line in watcher.look() {
                assert!(!line.contains("bot-secret"), "{line}");
            }
        }
        self.chat.take()
    }

    fn stays_silent(&self, watcher: &mut Watcher<'_>, times: u32) {
        assert_eq!(self.look(watcher, times), Vec::<String>::new());
    }
}

fn good(stdout: impl Into<String>) -> Output {
    Output {
        success: true,
        stdout: stdout.into(),
        stderr: String::new(),
    }
}

impl Machine for Server {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let line = format!("{program} {}", args.join(" "));
        if line.contains("docker info") && !self.docker.get() {
            return Err(RunError::Missing("docker".to_owned()));
        }
        Ok(if line.contains("docker info") {
            good(r#"{"ServerVersion":"27","MemTotal":1,"DockerRootDir":"/"}"#)
        } else if line.contains("config --format") {
            good(r#"{"services":{"app":{}}}"#)
        } else if line.contains("{{json .Names}}") {
            let state = self.gateway.get();
            let fields = [
                "orcargo-gateway",
                "g1",
                state,
                "orcargo-gateway",
                "",
                "",
                "",
                "",
                "/srv/data",
                "443",
                "caddy",
                "10.213.217.2",
                "",
                "443",
            ];
            let row: Vec<String> = fields.iter().map(|one| format!("\"{one}\"")).collect();
            good(if state.is_empty() {
                String::new()
            } else {
                row.join("\t")
            })
        } else if line.contains("ps -a") {
            good(format!(
                r#"{{"Name":"shop-app-1","Service":"app","Image":"shop:1.0","State":"{}","Status":"since a moment"}}"#,
                self.state.get()
            ))
        } else if line.contains("docker inspect") {
            good(format!("{} /shop-app-1\n", self.restarts.get()))
        } else if line.contains("df -Pk") {
            good(self.disk.get())
        } else if line.contains("last-backup") {
            self.backup_questions.set(self.backup_questions.get() + 1);
            good((self.clock.get() - self.backup_age.get()).to_string())
        } else if line.contains("--verbose") {
            Output {
                success: true,
                stdout: String::new(),
                stderr: format!("*  expire date: {}\n", self.certificate.get()),
            }
        } else if line.contains("curl") {
            good("200")
        } else {
            panic!("unexpected: {line}")
        })
    }

    fn feed(
        &self,
        program: &str,
        args: &[&str],
        input: &str,
        _: Duration,
    ) -> Result<Output, RunError> {
        assert_eq!(program, "curl");
        assert_eq!(args.first(), Some(&"--disable"));
        assert!(!args.join(" ").contains("bot-secret"), "{args:?}");
        assert!(input.contains(&format!("https://api.telegram.org/bot{TOKEN}/sendMessage")));
        assert!(input.contains("chat_id=-42"), "{input}");
        if !self.online.get() {
            return Ok(Output {
                success: false,
                stdout: String::new(),
                stderr: format!("curl: no way to bot{TOKEN}"),
            });
        }
        let text = input.split_once("text=").unwrap().1.trim_end();
        self.chat
            .borrow_mut()
            .push(text.trim_end_matches('"').replace("\\n", "\n"));
        Ok(good(r#"{"ok":true}"#))
    }

    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("watch changes nothing")
    }

    fn read(&self, path: &Path) -> std::io::Result<String> {
        let files = self.files.borrow();
        files
            .get(path)
            .cloned()
            .ok_or_else(|| std::io::ErrorKind::NotFound.into())
    }

    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()> {
        if self.disk_full.get() {
            return Err(std::io::ErrorKind::StorageFull.into());
        }
        self.files
            .borrow_mut()
            .insert(path.to_owned(), text.to_owned());
        Ok(())
    }

    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("only init makes a file")
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!("only init lists a folder")
    }
    fn append(&self, path: &Path, line: &str) -> std::io::Result<()> {
        self.replace(path, line)
    }

    fn has_variable(&self, _: &str) -> bool {
        false
    }

    fn locked(&self, path: &Path) -> bool {
        assert_eq!(path, Path::new("/srv/shop/.orcargo/production/lock"));
        self.updating.get()
    }

    fn wait(&self, _: Duration) {}

    fn exists(&self, path: &Path) -> bool {
        path == Path::new("/") || self.files.borrow().contains_key(path)
    }

    fn port_in_use(&self, _: &str, _: u16) -> bool {
        false
    }

    fn now(&self) -> u64 {
        self.clock.get()
    }
}

fn stack_with(watch: &str) -> Stack {
    let folder =
        std::env::temp_dir().join(format!("orcargo-watch-{:?}", std::thread::current().id()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(config::FILE_NAME);
    let text = format!(
        "
version: 1
name: shop
environments:
  production:
    compose_file: compose.yaml
    env_file: .env
    health: {{url: 'https://shop.example.com/up'}}
    backup: {{max_age: 26h, last_backup_command: ./last-backup.sh}}
{watch}"
    );
    std::fs::write(&path, text).unwrap();
    let mut stack = config::load(&path, None).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    stack.folder = "/srv/shop".into();
    stack
}

fn stack() -> Stack {
    stack_with("    watch: {telegram: {token_setting: BOT, chat_setting: CHAT}}\n")
}

#[test]
fn a_healthy_stack_is_silent() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.stays_silent(&mut watcher, 60);
}

#[test]
fn a_stopped_service_is_told_once_and_once_more_when_it_is_over() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.state.set("exited");
    server.stays_silent(&mut watcher, 1);
    let told = server.look(&mut watcher, 30);
    assert_eq!(told, ["shop production\n🔴 app: exited: since a moment"]);
    server.state.set("running");
    let told = server.look(&mut watcher, 30);
    assert_eq!(
        told,
        ["shop production\n🟢 app: over after 32 minutes; runs; it has no health check"]
    );
}

#[test]
fn one_bad_minute_is_not_told() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    for state in ["exited", "running", "exited", "running", "running"] {
        server.state.set(state);
        server.stays_silent(&mut watcher, 1);
    }
}

#[test]
fn an_old_backup_is_told_once_and_once_more_when_there_is_a_new_one() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.look(&mut watcher, 1);
    server.backup_age.set(27 * 3_600);
    let told = server.look(&mut watcher, 60);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🔴 backup: 27 hours ago"), "{told:?}");
    server.backup_age.set(60);
    let told = server.look(&mut watcher, 60);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🟢 backup: over after"), "{told:?}");
}

#[test]
fn a_disk_that_cannot_be_looked_at_is_no_good_news() {
    let (server, stack) = (Server::new(), stack());
    server.disk.set("head\n/dev/a 100 97 3 97% /\n");
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    let told = server.look(&mut watcher, 10);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🔴 disk"), "{told:?}");
    // Nobody knows how full it is now: the problem is neither over nor new.
    server.disk.set("");
    server.stays_silent(&mut watcher, 60);
    server.disk.set("head\n/dev/a 100 41 59 41% /\n");
    let told = server.look(&mut watcher, 60);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🟢 disk: over after"), "{told:?}");
}

#[test]
fn a_problem_ends_when_its_setting_is_taken_away() {
    let (server, mut stack) = (Server::new(), stack());
    server.backup_age.set(27 * 3_600);
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    assert_eq!(server.look(&mut watcher, 10).len(), 1);
    stack.settings.backup = None;
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    let told = server.look(&mut watcher, 10);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🟢 backup: over after"), "{told:?}");
}

#[test]
fn a_good_backup_is_not_asked_for_every_minute() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.look(&mut watcher, 60);
    assert_eq!(server.backup_questions.get(), 4);
}

#[test]
fn a_service_that_keeps_restarting_is_told_although_it_runs() {
    let (server, stack) = (Server::new(), stack());
    // Restarts from before the watching are old news.
    server.restarts.set(40);
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.look(&mut watcher, 5);
    let mut told = Vec::new();
    for count in 41..46 {
        server.restarts.set(count);
        told.extend(server.look(&mut watcher, 1));
    }
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(
        told[0].contains("🔴 app: restarted 3 times or more"),
        "{told:?}"
    );
    let told = server.look(&mut watcher, 30);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].contains("🟢 app"), "{told:?}");
}

#[test]
fn a_certificate_that_ends_soon_is_told() {
    let (server, stack) = (Server::new(), stack());
    // START is 15 January 2027.
    server.certificate.set("Jan 20 08:00:00 2027 GMT");
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    let told = server.look(&mut watcher, 10);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(
        told[0].contains("🔴 certificate: valid for 4 days more"),
        "{told:?}"
    );
}

#[test]
fn an_update_is_not_a_problem() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.look(&mut watcher, 2);
    server.updating.set(true);
    server.state.set("exited");
    server.stays_silent(&mut watcher, 20);
    server.updating.set(false);
    server.state.set("running");
    server.stays_silent(&mut watcher, 20);
}

#[test]
fn what_cannot_be_sent_arrives_later_with_its_time() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.online.set(false);
    server.state.set("exited");
    server.stays_silent(&mut watcher, 10);
    server.state.set("running");
    server.stays_silent(&mut watcher, 10);
    server.online.set(true);
    let told = server.look(&mut watcher, 10);
    assert_eq!(told.len(), 1, "{told:?}");
    let lines: Vec<&str> = told[0].lines().collect();
    assert_eq!(lines.len(), 3, "{told:?}");
    assert!(lines[1].starts_with("🔴 app") && lines[1].ends_with("(2027-01-15 08:02:00+00)"));
    assert!(lines[2].starts_with("🟢 app"), "{told:?}");
}

#[test]
fn a_restarted_watcher_remembers_what_it_told() {
    let (server, stack) = (Server::new(), stack());
    server.state.set("exited");
    let mut count = 0;
    // As `watch --once` from a scheduler: every look is a new program.
    for _ in 0..10 {
        let mut watcher = Watcher::new(&stack, &server).unwrap();
        count += server.look(&mut watcher, 1).len();
    }
    assert_eq!(count, 1);
}

#[test]
fn without_docker_there_is_one_problem_and_none_is_over() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.state.set("exited");
    assert_eq!(server.look(&mut watcher, 3).len(), 1);
    server.docker.set(false);
    let told = server.look(&mut watcher, 10);
    assert_eq!(
        told,
        ["shop production\n🔴 docker: `docker` is not installed"]
    );
    server.docker.set(true);
    let told = server.look(&mut watcher, 10);
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(
        told[0].contains("🟢 docker") && !told[0].contains("app"),
        "{told:?}"
    );
}

#[test]
fn a_full_disk_does_not_stop_the_alert() {
    let (server, stack) = (Server::new(), stack());
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    server.disk_full.set(true);
    server.state.set("exited");
    assert_eq!(server.look(&mut watcher, 10).len(), 1);
}

#[test]
fn watching_needs_its_settings() {
    let server = Server::new();
    let nothing = stack_with("");
    assert!(matches!(
        Watcher::new(&nothing, &server),
        Err(WatchError::NotSet(_))
    ));
    let other = stack_with("    watch: {telegram: {token_setting: NOPE, chat_setting: CHAT}}\n");
    let error = Watcher::new(&other, &server).err().unwrap().to_string();
    assert!(error.contains("`NOPE`"), "{error}");
}

#[test]
fn a_certificate_that_cannot_be_looked_at_is_no_good_news() {
    let (server, stack) = (Server::new(), stack());
    server.certificate.set("Jan 20 08:00:00 2027 GMT");
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    assert_eq!(server.look(&mut watcher, 10).len(), 1);
    // Nothing answers, so no end date is read: the problem is neither over nor new.
    server.certificate.set("");
    server.stays_silent(&mut watcher, 60);
    server.certificate.set("Jan  1 00:00:00 2030 GMT");
    let told = server.look(&mut watcher, 60);
    assert!(
        told[0].contains("\u{1f7e2} certificate: over after"),
        "{told:?}"
    );
}

const GATEWAY: &str = "/srv/data/gateway.json";

/// The file of a public gateway that serves one name of the stack, given to Caddy this long ago.
fn a_public_name(server: &Server, ago: u64) {
    let file = format!(
        r#"{{"installed":true,"port":80,"public":true,"https_port":443,"names":[{{"name":"shop.example.com",
        "stack":"shop","environment":"production","folder":"/srv/shop","certificate":true,"given":{}}}]}}"#,
        START - ago
    );
    server.files.borrow_mut().insert(GATEWAY.into(), file);
}

#[test]
fn a_file_of_the_gateway_that_breaks_ends_no_problem() {
    let (server, stack) = (Server::new(), stack());
    a_public_name(&server, 0);
    server.gateway.set("exited");
    let mut watcher = Watcher::new(&stack, &server)
        .unwrap()
        .names_in("/srv/data".into());
    // Everything else is good, so the slow answers are kept from before the file breaks.
    let told = server.look(&mut watcher, 5);
    assert!(told[0].contains("gateway of names"), "{told:?}");
    server
        .files
        .borrow_mut()
        .insert(GATEWAY.into(), "{".to_owned());
    server.stays_silent(&mut watcher, 60);
}

#[test]
fn a_certificate_problem_stays_while_the_file_of_the_gateway_is_broken() {
    let (server, stack) = (Server::new(), stack());
    a_public_name(&server, 0);
    server.gateway.set("running");
    server.certificate.set("Jan 20 08:00:00 2027 GMT");
    let mut watcher = Watcher::new(&stack, &server)
        .unwrap()
        .names_in("/srv/data".into());
    let told = server.look(&mut watcher, 5);
    assert!(told[0].contains("certificate shop.example.com"), "{told:?}");
    server
        .files
        .borrow_mut()
        .insert(GATEWAY.into(), "{".to_owned());
    server.stays_silent(&mut watcher, 60);
}

#[test]
fn a_certificate_problem_ends_when_the_settings_no_longer_name_an_address() {
    let mut stack = stack();
    stack.settings.health.certificate = Some(config::CertificateConfig {
        address_setting: "APP_URL".to_owned(),
    });
    let server = Server::new();
    let env = |address: &str| {
        let text = format!("BOT={TOKEN}\nCHAT=-42\n{address}");
        server
            .files
            .borrow_mut()
            .insert("/srv/shop/.env".into(), text);
    };
    env("APP_URL=https://shop.example.com\n");
    server.certificate.set("Jan 20 08:00:00 2027 GMT");
    let mut watcher = Watcher::new(&stack, &server).unwrap();
    assert_eq!(server.look(&mut watcher, 5).len(), 1);
    for gone in ["APP_URL=\n", "", "APP_URL=http://shop.example.com\n"] {
        env("APP_URL=https://shop.example.com\n");
        server.look(&mut watcher, 20);
        env(gone);
        let told = server.look(&mut watcher, 20);
        assert!(
            told[0].contains("certificate: over after"),
            "{gone}: {told:?}"
        );
    }
}

#[test]
fn a_name_that_has_no_certificate_after_a_day_is_told() {
    let (server, stack) = (Server::new(), stack());
    server.gateway.set("running");
    server.certificate.set("");
    // Asked for a moment ago: that is no problem yet.
    a_public_name(&server, 0);
    let mut watcher = Watcher::new(&stack, &server)
        .unwrap()
        .names_in("/srv/data".into());
    server.stays_silent(&mut watcher, 30);
    a_public_name(&server, 90_000);
    let mut watcher = Watcher::new(&stack, &server)
        .unwrap()
        .names_in("/srv/data".into());
    let told = server.look(&mut watcher, 30);
    assert!(
        told[0].contains("certificate shop.example.com: no certificate"),
        "{told:?}"
    );
}
