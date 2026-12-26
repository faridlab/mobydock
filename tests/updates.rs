//! `update` and `rollback` against a pretend server that remembers what was done to it.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use orcargo::config::{self, Stack};
use orcargo::history::{Ending, History};
use orcargo::machine::{Held, Machine, Output, RunError};
use orcargo::update::{self, Database, Person, UpdateError};

const START: u64 = 1_800_000_000;

struct Server {
    files: RefCell<HashMap<PathBuf, String>>,
    /// The version that runs; empty while the app is stopped.
    running: RefCell<String>,
    done: RefCell<Vec<String>>,
    /// A step holding this text fails.
    breaks: RefCell<&'static str>,
    /// This version never becomes healthy.
    sick: RefCell<&'static str>,
    backup: Cell<u64>,
    clock: Cell<u64>,
    in_shell: Cell<bool>,
    /// Nothing was ever started here.
    empty: Cell<bool>,
    volumes: Cell<&'static str>,
    gateway: Cell<Gateway>,
    /// Whether the gateway is kept out of the networks now, and what was done without that.
    held: Arc<AtomicBool>,
    open: RefCell<Vec<String>>,
}

/// Lets the gateway in again.
struct Hold(Arc<AtomicBool>);

impl Drop for Hold {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Relaxed);
    }
}

/// The gateway of the machine, as far as an update meets it.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Gateway {
    None,
    /// In the network of the stack, which the Compose file leaves as it is.
    Joined,
    /// In it, and the Compose file asks for another one.
    InTheWay,
    /// The same, and it cannot be taken out.
    Stuck,
    /// The same, and somebody else takes it out just before.
    Outrun,
    /// In it, and the step `pull` brings a Compose file that asks for another one.
    Pulled,
    /// In it, and Compose cannot say what `up` would do.
    Unsure,
    /// A container of the gateway's name that is somebody else's.
    Foreign,
}

impl Server {
    fn new() -> Self {
        Self {
            files: RefCell::new(HashMap::from([(
                "/srv/shop/.env".into(),
                "IMAGE=shop:1.0\nKEY=topsecret\n".to_owned(),
            )])),
            running: RefCell::new("1.0".to_owned()),
            done: RefCell::default(),
            breaks: RefCell::new("nothing"),
            sick: RefCell::new("nothing"),
            backup: Cell::new(START - 3_600),
            clock: Cell::new(START),
            in_shell: Cell::new(false),
            empty: Cell::new(false),
            volumes: Cell::new(""),
            gateway: Cell::new(Gateway::None),
            held: Arc::default(),
            open: RefCell::default(),
        }
    }

    fn written_version(&self) -> String {
        let files = self.files.borrow();
        let env = files.get(Path::new("/srv/shop/.env")).unwrap();
        env.lines()
            .next()
            .unwrap()
            .rsplit([':', '='])
            .next()
            .unwrap()
            .to_owned()
    }

    fn up(&self) {
        self.done.borrow_mut().push("up".to_owned());
        self.empty.set(false);
        *self.running.borrow_mut() = self.written_version();
    }

    /// Writes down what runs while the gateway could join a network.
    fn note(&self, line: &str) {
        if !self.held.load(Ordering::Relaxed) {
            self.open.borrow_mut().push(line.to_owned());
        }
    }

    fn did(&self) -> String {
        self.done.borrow().join(", ")
    }

    fn history(&self) -> History {
        History::read(&stack(), self).unwrap()
    }
}

impl Machine for Server {
    fn hold(&self, path: &Path, _: Duration) -> std::io::Result<Option<Held>> {
        assert!(path.ends_with("step.lock"), "{}", path.display());
        self.held.store(true, Ordering::Relaxed);
        Ok(Some(Box::new(Hold(Arc::clone(&self.held)))))
    }
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let line = format!("{program} {}", args.join(" "));
        let running = self.running.borrow().clone();
        let good = |stdout: String| {
            Ok(Output {
                success: true,
                stdout,
                stderr: String::new(),
            })
        };
        let left = self.done.borrow().iter().any(|one| one == "leave");
        if line.starts_with("docker inspect --type container") {
            let networks =
                if left && !matches!(self.gateway.get(), Gateway::Stuck | Gateway::Unsure) {
                    "orcargo-gateway,"
                } else {
                    "orcargo-gateway,shop_default,"
                };
            return Ok(Output {
                success: self.gateway.get() != Gateway::None,
                stdout: format!(
                    "{}\t{networks}\n",
                    if self.gateway.get() == Gateway::Foreign {
                        "\"\""
                    } else {
                        "\"/srv/data\""
                    }
                ),
                stderr: String::new(),
            });
        }
        if line.starts_with("docker network ls") {
            return good("shop_default\n".to_owned());
        }
        if line.contains("--dry-run up") {
            let pulled = self.done.borrow().iter().any(|one| one == "pull");
            let changed = match self.gateway.get() {
                Gateway::Unsure => {
                    return Ok(Output {
                        success: false,
                        stdout: String::new(),
                        stderr: "no answer".to_owned(),
                    })
                }
                Gateway::Joined => false,
                Gateway::Pulled => pulled,
                _ => true,
            };
            return good(if changed {
                " Container app Stopping \n Network shop_default Removing \n".to_owned()
            } else {
                " Container app Running \n".to_owned()
            });
        }
        if line.starts_with("docker network disconnect") {
            assert!(line.ends_with("shop_default orcargo-gateway"), "{line}");
            self.done.borrow_mut().push("leave".to_owned());
            return Ok(Output {
                success: !matches!(
                    self.gateway.get(),
                    Gateway::Stuck | Gateway::Unsure | Gateway::Outrun
                ),
                stdout: String::new(),
                stderr: "cannot".to_owned(),
            });
        }
        if line.contains("docker info") {
            good(r#"{"ServerVersion":"27","MemTotal":1,"DockerRootDir":"/"}"#.to_owned())
        } else if line.contains("config --format") {
            good(r#"{"name":"shop","services":{"app":{}}}"#.to_owned())
        } else if line.contains("volume ls") {
            assert!(
                line.ends_with("label=com.docker.compose.project=shop"),
                "{line}"
            );
            good(self.volumes.get().to_owned())
        } else if line.contains("ps -a") && self.empty.get() {
            good(String::new())
        } else if line.contains("ps -a") {
            let (state, health) = match running.as_str() {
                "" => ("exited", ""),
                version if version == *self.sick.borrow() => ("running", "unhealthy"),
                _ => ("running", "healthy"),
            };
            good(format!(
                r#"{{"Name":"app","Service":"app","Image":"shop:{running}","State":"{state}","Health":"{health}"}}"#
            ))
        } else if line.ends_with("up -d") {
            self.note(&line);
            self.up();
            good(String::new())
        } else if line.contains("df -Pk") {
            good("head\n/dev/a 100 41 59 41% /\n".to_owned())
        } else if line.contains("last-backup") {
            good(self.backup.get().to_string())
        } else {
            panic!("unexpected: {line}")
        }
    }

    fn step(
        &self,
        line: &str,
        variables: &[(&str, &str)],
        show: &mut dyn FnMut(&str),
    ) -> Result<bool, RunError> {
        self.clock.set(self.clock.get() + 60);
        self.note(line);
        self.done.borrow_mut().push(line.to_owned());
        show("working with topsecret, made for 1.0.0");
        if line.contains(*self.breaks.borrow()) {
            show("it broke");
            for _ in 0..5 {
                show("  ");
            }
            return Ok(false);
        }
        match line {
            "stop" => self.running.borrow_mut().clear(),
            "backup" => self.backup.set(self.clock.get()),
            "start" => {
                self.done.borrow_mut().pop();
                self.up();
            }
            "restore" => {
                let before = variables
                    .iter()
                    .find(|(name, _)| *name == "ORCARGO_BEFORE")
                    .unwrap()
                    .1;
                self.done.borrow_mut().push(format!("to {before}"));
            }
            _ => {}
        }
        Ok(true)
    }

    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!("only watch sends messages")
    }
    fn locked(&self, _: &Path) -> bool {
        unreachable!("only watch looks at the lock")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        self.files
            .borrow()
            .get(path)
            .cloned()
            .ok_or_else(|| std::io::ErrorKind::NotFound.into())
    }
    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()> {
        self.files
            .borrow_mut()
            .insert(path.to_path_buf(), text.to_owned());
        Ok(())
    }
    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("only init makes a file")
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!("only init lists a folder")
    }
    fn append(&self, path: &Path, line: &str) -> std::io::Result<()> {
        let mut files = self.files.borrow_mut();
        let file = files.entry(path.to_path_buf()).or_default();
        file.push_str(line);
        file.push('\n');
        Ok(())
    }
    fn has_variable(&self, name: &str) -> bool {
        name == "IMAGE" && self.in_shell.get()
    }
    fn wait(&self, time: Duration) {
        self.clock.set(self.clock.get() + time.as_secs());
    }
    fn exists(&self, _: &Path) -> bool {
        false
    }
    fn port_in_use(&self, _: &str, _: u16) -> bool {
        false
    }
    fn now(&self) -> u64 {
        self.clock.get()
    }
}

struct Someone {
    says_yes: bool,
    saw: String,
}

impl Person for Someone {
    fn show(&mut self, line: &str) {
        self.saw.push_str(line);
        self.saw.push('\n');
    }
    fn agrees(&mut self, question: &str) -> bool {
        self.show(question);
        self.says_yes
    }
}

fn stack() -> Stack {
    let folder =
        std::env::temp_dir().join(format!("orcargo-update-{:?}", std::thread::current().id()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(config::FILE_NAME);
    std::fs::write(
        &path,
        "
version: 1
name: shop
environments:
  production:
    compose_file: compose.yaml
    env_file: .env
    version_setting: IMAGE
    backup: {max_age: 26h, last_backup_command: ./last-backup.sh}
    update:
      before_migrate: [pull, stop, backup]
      migrate: [migrate]
      after_migrate: [start]
    rollback: {restore_database: [stop, restore]}
    install: [database, migrate, start]
",
    )
    .unwrap();
    let mut stack = config::load(&path, None).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    stack.folder = "/srv/shop".into();
    stack
}

fn yes() -> Someone {
    Someone {
        says_yes: true,
        saw: String::new(),
    }
}

fn update_to(server: &Server, version: &str) -> Result<(), UpdateError> {
    update::update(&stack(), server, &mut yes(), &version.parse().unwrap())
}

fn go_back(server: &Server, database: Option<Database>) -> Result<(), UpdateError> {
    update::rollback(&stack(), server, &mut yes(), database)
}

fn last_ending(server: &Server) -> Option<Ending> {
    server.history().attempts.last().unwrap().ending
}

#[test]
fn a_good_update_follows_the_order() {
    let server = Server::new();
    update_to(&server, "1.1").unwrap();
    assert_eq!(server.did(), "pull, stop, backup, migrate, up");
    assert_eq!(*server.running.borrow(), "1.1");
    assert_eq!(last_ending(&server), Some(Ending::Succeeded));
}

#[test]
fn every_failure_before_the_migration_starts_the_old_version_again() {
    for step in ["pull", "stop", "backup"] {
        let server = Server::new();
        *server.breaks.borrow_mut() = step;
        let error = update_to(&server, "1.1").unwrap_err();
        assert!(
            matches!(error, UpdateError::Restored { .. }),
            "{step}: {error}"
        );
        assert!(!server.did().contains("migrate"));
        assert_eq!(*server.running.borrow(), "1.0", "{step}");
        assert_eq!(server.written_version(), "1.0", "{step}");
        assert_eq!(last_ending(&server), Some(Ending::Restored));
    }
}

#[test]
fn a_backup_that_was_not_made_stops_before_the_migration() {
    let server = Server::new();
    let mut stack = stack();
    stack.settings.update.as_mut().unwrap().before_migrate.pop();
    let error = update::update(&stack, &server, &mut yes(), &"1.1".parse().unwrap()).unwrap_err();
    assert!(error.to_string().contains("no new backup"), "{error}");
    assert!(!server.did().contains("migrate"));
    assert_eq!(*server.running.borrow(), "1.0");
}

#[test]
fn a_failed_migration_or_start_is_left_for_a_person() {
    for (step, sick) in [
        ("migrate", "nothing"),
        ("start", "nothing"),
        ("nothing", "1.1"),
    ] {
        let server = Server::new();
        *server.breaks.borrow_mut() = step;
        *server.sick.borrow_mut() = sick;
        let error = update_to(&server, "1.1").unwrap_err();
        assert!(matches!(error, UpdateError::Failed(_)), "{error}");
        assert!(error.to_string().contains("--database restore"), "{error}");
        assert_eq!(
            error.to_string().contains("it broke"),
            sick == "nothing",
            "{error}"
        );
        assert_eq!(server.written_version(), "1.1");
        assert_eq!(last_ending(&server), Some(Ending::Failed));
    }
}

#[test]
fn going_back_after_a_migration_needs_a_choice_about_the_database() {
    let server = Server::new();
    update_to(&server, "1.1").unwrap();
    let error = go_back(&server, None).unwrap_err().to_string();
    assert!(
        error.contains("--database keep") && error.contains("lost"),
        "{error}"
    );
    assert_eq!(*server.running.borrow(), "1.1");

    go_back(&server, Some(Database::Restore)).unwrap();
    // Three steps of a minute came first: what was written while they ran is not lost.
    assert!(
        server
            .did()
            .ends_with("stop, restore, to 2027-01-15 08:03:00+00, up"),
        "{}",
        server.did()
    );
    assert_eq!(*server.running.borrow(), "1.0");
    let error = go_back(&server, Some(Database::Keep)).unwrap_err();
    assert!(matches!(error, UpdateError::NothingBefore(_)), "{error}");
}

#[test]
fn a_retry_remembers_the_last_good_version_and_the_touched_database() {
    let server = Server::new();
    *server.breaks.borrow_mut() = "migrate";
    update_to(&server, "1.1").unwrap_err();
    // The retry fails before its own migration, but the first one may have changed the database.
    *server.breaks.borrow_mut() = "pull";
    let error = update_to(&server, "1.2").unwrap_err();
    assert!(matches!(error, UpdateError::Failed(_)), "{error}");
    assert_eq!(*server.running.borrow(), "");
    let last = server.history().attempts.pop().unwrap();
    assert_eq!(last.from.to_string(), "1.0");
    assert_eq!((last.first, last.before), (START, Some(START + 180)));

    *server.breaks.borrow_mut() = "nothing";
    go_back(&server, Some(Database::Keep)).unwrap();
    assert_eq!(*server.running.borrow(), "1.0");
}

#[test]
fn a_retry_after_a_failed_migration_accepts_the_first_backup() {
    let server = Server::new();
    *server.breaks.borrow_mut() = "migrate";
    update_to(&server, "1.1").unwrap_err();
    *server.breaks.borrow_mut() = "nothing";
    let mut stack = stack();
    stack.settings.update.as_mut().unwrap().before_migrate.pop();
    update::update(&stack, &server, &mut yes(), &"1.2".parse().unwrap()).unwrap();
    assert_eq!(*server.running.borrow(), "1.2");
}

#[test]
fn an_interrupted_update_can_be_run_again_or_taken_back() {
    let interrupted = || {
        let server = Server::new();
        let line = r#"{"event":"started","time":1,"kind":"update","from":"1.0","to":"1.1","first":1,"before":null}"#;
        server
            .append(
                Path::new("/srv/shop/.orcargo/production/history.jsonl"),
                line,
            )
            .unwrap();
        server
            .replace(
                Path::new("/srv/shop/.env"),
                "IMAGE=shop:1.1\nKEY=topsecret\n",
            )
            .unwrap();
        server
    };
    let server = interrupted();
    update_to(&server, "1.1").unwrap();
    assert_eq!(*server.running.borrow(), "1.1");

    let server = interrupted();
    go_back(&server, None).unwrap();
    assert_eq!(*server.running.borrow(), "1.0");
}

#[test]
fn a_rollback_that_failed_can_go_on() {
    let server = Server::new();
    update_to(&server, "1.1").unwrap();
    *server.breaks.borrow_mut() = "restore";
    go_back(&server, Some(Database::Restore)).unwrap_err();
    assert_eq!(last_ending(&server), Some(Ending::Failed));
    *server.breaks.borrow_mut() = "nothing";
    go_back(&server, Some(Database::Restore)).unwrap();
    assert_eq!(*server.running.borrow(), "1.0");
}

#[test]
fn nothing_changes_without_a_yes() {
    let server = Server::new();
    let mut someone = Someone {
        says_yes: false,
        saw: String::new(),
    };
    let error =
        update::update(&stack(), &server, &mut someone, &"1.1".parse().unwrap()).unwrap_err();
    assert!(matches!(error, UpdateError::Refused), "{error}");
    assert_eq!(
        (server.did(), server.written_version()),
        (String::new(), "1.0".to_owned())
    );
    assert_eq!(server.history().attempts, []);
}

#[test]
fn losing_data_is_asked_even_where_other_changes_are_not() {
    let server = Server::new();
    let mut stack = stack();
    stack.settings.confirm = false;
    let mut someone = Someone {
        says_yes: false,
        saw: String::new(),
    };
    update::update(&stack, &server, &mut someone, &"1.1".parse().unwrap()).unwrap();
    let error =
        update::rollback(&stack, &server, &mut someone, Some(Database::Restore)).unwrap_err();
    assert!(matches!(error, UpdateError::Refused), "{error}");
    assert_eq!(*server.running.borrow(), "1.1");
}

#[test]
fn refuses_what_would_do_nothing() {
    let server = Server::new();
    assert!(matches!(
        update_to(&server, "1.0"),
        Err(UpdateError::Same(_))
    ));
    assert!(matches!(
        go_back(&server, None),
        Err(UpdateError::NothingBefore(_))
    ));
    server.in_shell.set(true);
    assert!(matches!(
        update_to(&server, "1.1"),
        Err(UpdateError::Shell(_))
    ));
    assert_eq!(server.did(), "");
}

#[test]
fn neither_the_screen_nor_the_history_holds_the_value_of_a_setting() {
    let server = Server::new();
    *server.breaks.borrow_mut() = "migrate";
    let mut someone = yes();
    let error =
        update::update(&stack(), &server, &mut someone, &"1.1".parse().unwrap()).unwrap_err();
    let history = serde_json::to_string(&server.history()).unwrap();
    let all = format!("{}{error}{history}", someone.saw);
    assert!(
        all.contains("[hidden]") && !all.contains("topsecret"),
        "{all}"
    );
}

#[test]
fn a_setting_that_is_only_a_version_is_not_hidden() {
    let server = Server::new();
    server.files.borrow_mut().insert(
        "/srv/shop/.env".into(),
        "IMAGE=1.0.0\nKEY=topsecret\n".to_owned(),
    );
    *server.running.borrow_mut() = "1.0.0".to_owned();
    let mut someone = yes();
    update::update(&stack(), &server, &mut someone, &"1.1.0".parse().unwrap()).unwrap();
    assert!(
        someone.saw.contains("made for 1.0.0") && !someone.saw.contains("topsecret"),
        "{}",
        someone.saw
    );
}

fn install(server: &Server, version: &str) -> Result<(), UpdateError> {
    update::install(&stack(), server, &mut yes(), &version.parse().unwrap())
}

fn new_server() -> Server {
    let server = Server::new();
    server.empty.set(true);
    server.running.borrow_mut().clear();
    server
}

#[test]
fn a_first_start_runs_its_steps_and_can_be_updated_later() {
    let server = new_server();
    install(&server, "1.0").unwrap();
    assert_eq!(server.did(), "database, migrate, up");
    assert_eq!(last_ending(&server), Some(Ending::Succeeded));
    let error = go_back(&server, None).unwrap_err().to_string();
    assert!(error.contains("no version to go back to"), "{error}");
    update_to(&server, "1.1").unwrap();
    assert_eq!(*server.running.borrow(), "1.1");
}

#[test]
fn a_first_start_never_runs_on_what_exists() {
    let running = Server::new();
    let stopped = new_server();
    stopped.volumes.set("shop_database\n");
    let updated = Server::new();
    update_to(&updated, "1.1").unwrap();
    updated.empty.set(true);
    updated.done.borrow_mut().clear();
    for server in [&running, &stopped, &updated] {
        let error = install(server, "1.0").unwrap_err();
        assert!(matches!(error, UpdateError::Exists(_)), "{error}");
        assert_eq!(server.did(), "");
    }
}

#[test]
fn a_first_start_that_failed_can_be_tried_again_but_not_updated() {
    let server = new_server();
    *server.breaks.borrow_mut() = "migrate";
    assert!(matches!(
        install(&server, "1.0").unwrap_err(),
        UpdateError::Failed(_)
    ));
    server.volumes.set("shop_database\n");
    assert!(matches!(
        update_to(&server, "1.1").unwrap_err(),
        UpdateError::Nothing
    ));
    *server.breaks.borrow_mut() = "nothing";
    install(&server, "1.0").unwrap();
    assert_eq!(*server.running.borrow(), "1.0");
}

#[test]
fn an_update_needs_something_that_runs() {
    let server = new_server();
    assert!(matches!(
        update_to(&server, "1.1").unwrap_err(),
        UpdateError::Nothing
    ));
    assert_eq!(server.did(), "");
}

#[test]
fn the_gateway_leaves_a_network_compose_has_to_make_anew_before_anything_changes() {
    let server = Server::new();
    server.gateway.set(Gateway::InTheWay);
    update_to(&server, "1.1").unwrap();
    assert!(server.did().starts_with("leave, "), "{}", server.did());

    // One the file leaves alone stays joined.
    let server = Server::new();
    server.gateway.set(Gateway::Joined);
    update_to(&server, "1.1").unwrap();
    assert!(!server.did().contains("leave"), "{}", server.did());

    // When it cannot leave, `up` would stop the app and fail: so nothing is started at all.
    let server = Server::new();
    server.gateway.set(Gateway::Stuck);
    let error = update_to(&server, "1.1").unwrap_err();
    assert!(
        error.to_string().ends_with("nothing was changed"),
        "{error}"
    );
    assert_eq!(server.did(), "leave");
    assert_eq!(server.written_version(), "1.0");
}

#[test]
fn a_network_that_a_step_changed_is_left_before_the_next_step() {
    let server = Server::new();
    server.gateway.set(Gateway::Pulled);
    update_to(&server, "1.1").unwrap();
    assert!(
        server.did().starts_with("pull, leave, stop, "),
        "{}",
        server.did()
    );
}

#[test]
fn a_network_that_somebody_else_left_first_does_not_fail_an_update() {
    let server = Server::new();
    server.gateway.set(Gateway::Outrun);
    update_to(&server, "1.1").unwrap();
    assert_eq!(server.written_version(), "1.1");
}

#[test]
fn the_gateway_is_kept_out_while_a_step_runs_and_let_in_to_ask_for_health() {
    let server = Server::new();
    server.gateway.set(Gateway::Pulled);
    update_to(&server, "1.1").unwrap();
    assert_eq!(*server.open.borrow(), [""; 0]);
    // Health may be asked by a name that the gateway serves.
    assert!(!server.held.load(Ordering::Relaxed));

    // The same for `up` without a step of its own, as after a failure.
    let server = Server::new();
    *server.breaks.borrow_mut() = "backup";
    update_to(&server, "1.1").unwrap_err();
    assert_eq!(*server.open.borrow(), [""; 0]);
}

#[test]
fn a_step_that_fails_with_the_gateway_in_the_stack_says_how_to_repair_it() {
    let server = Server::new();
    server.gateway.set(Gateway::Joined);
    *server.breaks.borrow_mut() = "migrate";
    let error = update_to(&server, "1.1").unwrap_err().to_string();
    assert!(error.contains("`docker compose down`"), "{error}");

    // Without a gateway there is nothing of the kind to say.
    let server = Server::new();
    *server.breaks.borrow_mut() = "migrate";
    let error = update_to(&server, "1.1").unwrap_err().to_string();
    assert!(!error.contains("docker compose down"), "{error}");
}

#[test]
fn a_question_compose_cannot_answer_does_not_fail_an_update() {
    let server = Server::new();
    server.gateway.set(Gateway::Unsure);
    update_to(&server, "1.1").unwrap();
    assert_eq!(server.written_version(), "1.1");
}

#[test]
fn a_container_of_the_gateways_name_that_is_not_ours_is_left_where_it_is() {
    let server = Server::new();
    server.gateway.set(Gateway::Foreign);
    update_to(&server, "1.1").unwrap();
    assert!(!server.did().contains("leave"), "{}", server.did());
}
