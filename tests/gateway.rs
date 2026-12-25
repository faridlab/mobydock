//! The gateway against a pretend Docker: what `apply` and the commands ask of it, and what they
//! leave alone. The data folder and the settings files are real.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::fmt::Write as _;
use std::fs::Permissions;
use std::num::NonZeroU16;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use orcargo::config::Stack;
use orcargo::gateway::name::Name;
use orcargo::gateway::{self, file, AddressState, GatewayError, New, Pace, Projects, Round};
use orcargo::machine::{Local, Machine, Output, RunError};
use orcargo::people::Moment;
use orcargo::report::Outcome;
use orcargo::stacks;
use orcargo::store::Store;
use orcargo::update::Person;

/// What the pretend Docker holds.
#[derive(Default)]
struct State {
    /// The gateway: its data folder label, and empty when there is none.
    mark: String,
    runs_as: &'static str,
    joined: Vec<String>,
    /// What Caddy says it runs.
    running: String,
    /// What Caddy says to a new configuration it will not take.
    refuses: Option<&'static str>,
    /// Compose would make the network of the stack anew.
    in_the_way: bool,
    /// The port that somebody else holds.
    taken: Option<u16>,
    calls: Vec<String>,
    now: u64,
}

#[derive(Clone)]
struct Docker {
    state: Arc<Mutex<State>>,
    disk: Arc<Local>,
    visits: Arc<Visits>,
}

/// The visits of names through the pretend gateway.
#[derive(Default)]
struct Visits {
    seen: Mutex<Seen>,
    more: Condvar,
}

#[derive(Default)]
struct Seen {
    asked: usize,
    under_way: usize,
    most: usize,
    /// Each visit waits for this many to be under way, until one waited in vain.
    together: usize,
    /// How far the clock of the machine goes with each visit.
    takes: u64,
}

fn said(stdout: impl Into<String>) -> Output {
    Output {
        success: true,
        stdout: stdout.into(),
        stderr: String::new(),
    }
}

fn failed(stderr: &str) -> Output {
    Output {
        success: false,
        stdout: String::new(),
        stderr: stderr.to_owned(),
    }
}

impl Machine for Docker {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        if program == "curl" {
            return Ok(self.visit());
        }
        let line = format!("{program} {}", args.join(" "));
        let mut state = self.state.lock().unwrap();
        // Asking Compose is not asking the daemon to do something.
        if line.contains("config --format") {
            return Ok(said(
                r#"{"name":"shop","services":{"web":{"networks":{"default":null}},"near":{"network_mode":"host"}},"networks":{"default":{"name":"shop_default"}}}"#,
            ));
        }
        if line.contains("--dry-run") {
            return Ok(said(if state.in_the_way {
                " Network shop_default Removing \n"
            } else {
                " Container shop-web-1 Running \n"
            }));
        }
        state.calls.push(line.clone());
        let folder = FOLDER.with(|folder| folder.borrow().display().to_string());
        Ok(match args {
            ["ps", ..] => {
                let mut rows = format!(
                    "shop-web-1\tc1\trunning\tshop_default\tshop\tweb\tFalse\t{folder}\t\t\t\t\t\n"
                );
                if !state.mark.is_empty() {
                    let networks = ["orcargo-gateway".to_owned()]
                        .into_iter()
                        .chain(state.joined.clone())
                        .collect::<Vec<_>>()
                        .join(",");
                    writeln!(
                        rows,
                        "orcargo-gateway\tg1\t{}\t{networks}\t\t\t\t\t{}\t80\t{}\t10.213.217.2\t127.0.0.1:80->80/tcp",
                        state.runs_as,
                        state.mark,
                        gateway::docker::IMAGE
                    )
                    .unwrap();
                }
                said(rows)
            }
            ["inspect", ..] => said("c1\tshop_default=172.20.0.2,\n"),
            ["network", "inspect", ..] => said("shop_default\t172.20.0.0/16,\n"),
            ["network", "connect", network, _] => {
                state.joined.push((*network).to_owned());
                said("")
            }
            ["network", "disconnect", network, _] => {
                state.joined.retain(|one| one != network);
                said("")
            }
            ["exec", _, "curl", ..] => said(state.running.clone()),
            ["volume" | "network", "ls", ..] => said(""),
            _ => failed("not expected"),
        })
    }

    fn feed(&self, _: &str, args: &[&str], input: &str, _: Duration) -> Result<Output, RunError> {
        let mut state = self.state.lock().unwrap();
        state.calls.push(format!("load {}", args[0]));
        if let Some(why) = state.refuses {
            return Ok(failed(why));
        }
        input.clone_into(&mut state.running);
        Ok(said(""))
    }

    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("the gateway runs no step")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        self.disk.read(path)
    }
    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()> {
        self.disk.replace(path, text)
    }
    fn create(&self, path: &Path, text: &str) -> std::io::Result<()> {
        self.disk.create(path, text)
    }
    fn list(&self, folder: &Path) -> std::io::Result<Vec<String>> {
        self.disk.list(folder)
    }
    fn append(&self, path: &Path, line: &str) -> std::io::Result<()> {
        self.disk.append(path, line)
    }
    fn has_variable(&self, _: &str) -> bool {
        false
    }
    fn locked(&self, _: &Path) -> bool {
        false
    }
    fn wait(&self, _: Duration) {}
    fn exists(&self, path: &Path) -> bool {
        self.disk.exists(path)
    }
    fn port_in_use(&self, _: &str, port: u16) -> bool {
        self.state.lock().unwrap().taken == Some(port)
    }
    fn now(&self) -> u64 {
        self.state.lock().unwrap().now
    }
}

impl Docker {
    fn visit(&self) -> Output {
        let mut seen = self.visits.seen.lock().unwrap();
        seen.asked += 1;
        seen.under_way += 1;
        seen.most = seen.most.max(seen.under_way);
        self.visits.more.notify_all();
        let (mut seen, waited) = self
            .visits
            .more
            .wait_timeout_while(seen, Duration::from_secs(2), |seen| {
                seen.most < seen.together
            })
            .unwrap();
        if waited.timed_out() {
            seen.together = 0;
        }
        seen.under_way -= 1;
        self.state.lock().unwrap().now += seen.takes;
        said("HTTP/1.1 200 OK\r\n")
    }
}

thread_local! {
    /// The folder of the stack of this test, which Compose writes on its containers.
    static FOLDER: std::cell::RefCell<PathBuf> = std::cell::RefCell::default();
}

struct Test {
    top: PathBuf,
    docker: Docker,
    projects: Projects<Docker>,
}

struct Yes(Vec<String>);

impl Person for Yes {
    fn show(&mut self, line: &str) {
        self.0.push(line.to_owned());
    }
    fn agrees(&mut self, _: &str) -> bool {
        true
    }
}

fn allow(path: &Path, mode: u32) {
    std::fs::set_permissions(path, Permissions::from_mode(mode)).unwrap();
}

impl Test {
    /// A stack with the name `shop.localhost` on the list, and a gateway that runs.
    fn new(name: &str) -> Self {
        let base = Path::new(env!("CARGO_TARGET_TMPDIR"));
        let top = base.join(format!("gateway-{}-{name}", std::process::id()));
        let shop = top.join("shop");
        std::fs::create_dir_all(&shop).unwrap();
        for folder in [base, &top, &shop] {
            allow(folder, 0o755);
        }
        let top = top.canonicalize().unwrap();
        let file = top.join("shop/orcargo.yaml");
        std::fs::write(
            &file,
            "version: 1\nname: shop\nenvironments:\n  dev:\n    compose_file: compose.yaml\n    routes:\n      \
             - {name: shop.localhost, service: web, port: 8080}\n",
        )
        .unwrap();
        allow(&file, 0o644);
        std::fs::write(top.join("shop/compose.yaml"), "services: {}\n").unwrap();
        FOLDER.with(|folder| *folder.borrow_mut() = top.join("shop"));
        let data = top.join("data");
        let mut store = Store::create(&data).unwrap();
        stacks::add(&mut store, &file, None, None, Moment(1)).unwrap();
        let docker = Docker {
            state: Arc::new(Mutex::new(State {
                mark: data.display().to_string(),
                runs_as: "running",
                running: "{}".to_owned(),
                now: 1_000,
                ..State::default()
            })),
            disk: Arc::new(Local::new(top.clone())),
            visits: Arc::default(),
        };
        file::write(
            &docker,
            &data,
            &file::State {
                installed: true,
                port: 80,
                ..file::State::default()
            },
        )
        .unwrap();
        // The folder of the stack is kept by the thread of this test, so its answer is made here.
        let theirs = docker.clone();
        let projects = Projects::new(move |_: &Stack| theirs.clone());
        Self {
            top,
            docker,
            projects,
        }
    }

    fn data(&self) -> PathBuf {
        self.top.join("data")
    }

    fn apply(&mut self) -> gateway::Applied {
        gateway::apply(&self.data(), &self.docker, &mut self.projects, Round::Now).unwrap()
    }

    fn set<T>(&self, change: impl FnOnce(&mut State) -> T) -> T {
        change(&mut self.docker.state.lock().unwrap())
    }

    /// The calls since the last time that change something.
    fn did(&self) -> Vec<String> {
        self.set(|state| {
            std::mem::take(&mut state.calls)
                .into_iter()
                .filter(|call| call.starts_with("load") || call.contains("connect "))
                .collect()
        })
    }
}

impl Drop for Test {
    fn drop(&mut self) {
        drop(std::fs::remove_dir_all(&self.top));
    }
}

#[test]
fn a_network_is_joined_and_the_address_of_the_container_loaded_once() {
    let mut test = Test::new("apply");
    let applied = test.apply();
    assert_eq!(applied.problems, [""; 0]);
    assert_eq!(
        test.did(),
        [
            "docker network connect shop_default orcargo-gateway",
            "load exec"
        ]
    );
    let running = test.set(|state| state.running.clone());
    assert!(running.contains("172.20.0.2:8080"), "{running}");
    assert!(running.contains("10.213.217.2:80"), "{running}");
    assert!(!running.contains("shop-web-1"), "{running}");
    // Caddy runs what is wanted: nothing to do, whatever a file says.
    test.apply();
    assert_eq!(test.did(), [""; 0]);
    // A gateway that lost its configuration gets it again.
    test.set(|state| state.running = "{}".to_owned());
    test.apply();
    assert_eq!(test.did(), ["load exec"]);
}

#[test]
fn a_refused_configuration_changes_nothing_and_is_not_tried_at_every_round() {
    let mut test = Test::new("refused");
    test.apply();
    test.did();
    test.set(|state| {
        state.running = "{}".to_owned();
        state.refuses = Some("Error: no such thing");
        // Nothing is left while the old configuration runs on.
        state.joined.push("other_default".to_owned());
    });
    let applied = test.apply();
    assert!(applied.problems[0].contains("no such thing"), "{applied:?}");
    assert_eq!(test.did(), ["load exec"]);
    test.apply();
    assert_eq!(test.did(), [""; 0]);
    test.set(|state| state.now += 120);
    test.apply();
    assert_eq!(test.did(), ["load exec"]);
    test.set(|state| (state.refuses, state.now) = (None, state.now + 120));
    test.apply();
    assert_eq!(
        test.did(),
        [
            "load exec",
            "docker network disconnect other_default orcargo-gateway"
        ]
    );
}

#[test]
fn a_network_that_compose_will_make_anew_is_not_joined() {
    let mut test = Test::new("in-the-way");
    test.set(|state| state.in_the_way = true);
    let applied = test.apply();
    assert!(!test.did().iter().any(|call| call.contains("connect")));
    assert!(applied.problems[0].contains("anew"), "{applied:?}");
}

#[test]
fn serve_asks_docker_only_when_something_can_be_new() {
    let mut test = Test::new("pace");
    let mut pace = Pace::default();
    let data = test.data();
    let round = |test: &mut Test, pace: &mut Pace| {
        gateway::apply(&data, &test.docker, &mut test.projects, Round::Served(pace)).unwrap();
        // Compose answers on its own thread; the round after it has the answer.
        test.projects.wait();
        test.set(|state| std::mem::take(&mut state.calls).len())
    };
    for _ in 0..3 {
        round(&mut test, &mut pace);
    }
    assert_eq!(round(&mut test, &mut pace), 0);
    pace.happened = true;
    assert!(round(&mut test, &mut pace) > 0);
    assert_eq!(round(&mut test, &mut pace), 0);
}

#[test]
fn what_is_not_ours_or_not_there_is_left_alone() {
    let mut test = Test::new("foreign");
    test.set(|state| state.mark = "/elsewhere".to_owned());
    let applied = test.apply();
    assert!(applied
        .problems
        .last()
        .unwrap()
        .contains("nothing was changed"));
    assert_eq!(test.did(), [""; 0]);
    let data = test.data();
    let error = gateway::install(
        &data,
        &test.docker,
        &mut test.projects,
        &mut Yes(Vec::new()),
        None,
    )
    .unwrap_err();
    assert!(matches!(error, GatewayError::Elsewhere(_)), "{error}");
    let error = gateway::remove(&data, &test.docker, &mut Yes(Vec::new())).unwrap_err();
    assert!(matches!(error, GatewayError::Elsewhere(_)), "{error}");
    // Without a gateway, Docker is not asked at all.
    file::write(&test.docker, &data, &file::State::default()).unwrap();
    test.set(|state| state.calls.clear());
    test.apply();
    assert_eq!(test.set(|state| state.calls.len()), 0);
}

#[test]
fn a_taken_port_starts_nothing() {
    let mut test = Test::new("port");
    test.set(|state| {
        state.mark = String::new();
        state.taken = Some(7550);
    });
    let data = test.data();
    let error = gateway::install(
        &data,
        &test.docker,
        &mut test.projects,
        &mut Yes(Vec::new()),
        NonZeroU16::new(7550),
    )
    .unwrap_err();
    assert!(matches!(error, GatewayError::PortTaken { .. }), "{error}");
    let changes = test.set(|state| {
        state
            .calls
            .iter()
            .any(|call| call.contains(" run ") || call.contains(" create "))
    });
    assert!(!changes);
}

#[test]
fn an_address_is_added_only_for_a_service_that_can_have_one_and_a_free_name() {
    let mut test = Test::new("add");
    let data = test.data();
    let add = |test: &mut Test, name: &str, service: &str| {
        let name = Name::parse(name).unwrap();
        let new = New {
            stack: "shop",
            name: &name,
            service,
            port: NonZeroU16::new(80).unwrap(),
        };
        gateway::add(
            &data,
            &test.docker,
            &mut test.projects,
            &new,
            None,
            Moment(2),
        )
        .map_err(|error| error.to_string())
    };
    for (name, service, why) in [
        ("shop.localhost", "web", "settings file already"),
        ("new.localhost", "api", "no service `api`"),
        ("new.localhost", "near", "network of the host"),
    ] {
        let error = add(&mut test, name, service).unwrap_err();
        assert!(error.contains(why), "{error}");
    }
    add(&mut test, "new.localhost", "web").unwrap();
    let error = add(&mut test, "new.localhost", "web").unwrap_err();
    assert!(error.contains("added already"), "{error}");
    let status = gateway::status(&data, &test.docker, &mut test.projects).unwrap();
    let found: Vec<_> = status.addresses.iter().map(|one| one.state).collect();
    assert_eq!(
        found,
        [AddressState::Works, AddressState::Works],
        "{}",
        status.text()
    );
    assert!(!status.broken());
    let name = Name::parse("new.localhost").unwrap();
    gateway::remove_address(
        &data,
        &test.docker,
        &mut test.projects,
        &name,
        None,
        Moment(3),
    )
    .unwrap();
    let running = test.set(|state| state.running.clone());
    assert!(!running.contains("new.localhost"), "{running}");
}

#[test]
fn check_reads_who_has_a_name_from_the_plain_file() {
    let mut test = Test::new("check");
    test.apply();
    let file = test.top.join("shop/orcargo.yaml");
    let mut stack = orcargo::config::load(&file, None).unwrap();
    stack.folder = test.top.join("shop");
    let outcomes = |stack: &Stack, data: Option<&Path>| -> Vec<Outcome> {
        gateway::findings(stack, &test.docker, data)
            .iter()
            .map(|finding| finding.outcome)
            .collect()
    };
    assert_eq!(outcomes(&stack, Some(&test.data())), [Outcome::Ok]);
    assert_eq!(outcomes(&stack, None), [Outcome::Unknown]);
    // The same settings in another folder ask for a name that is held.
    stack.folder = test.top.join("copy");
    assert_eq!(outcomes(&stack, Some(&test.data())), [Outcome::Fail]);
    stack.settings.routes[0].service = "api".to_owned();
    assert_eq!(outcomes(&stack, Some(&test.data())), [Outcome::Fail]);
}

/// A stack with as many names as one may have, which the gateway runs.
fn with_many_names(test_name: &str) -> Test {
    let mut test = Test::new(test_name);
    let mut file = "version: 1\nname: shop\nenvironments:\n  dev:\n    compose_file: compose.yaml\n    routes:\n"
        .to_owned();
    for number in 0..20 {
        writeln!(
            file,
            "      - {{name: n{number:02}.localhost, service: web, port: 8080}}"
        )
        .unwrap();
    }
    std::fs::write(test.top.join("shop/orcargo.yaml"), file).unwrap();
    assert_eq!(test.apply().problems, [""; 0]);
    test
}

#[test]
fn a_few_names_are_asked_at_once() {
    let mut test = with_many_names("at-once");
    test.docker.visits.seen.lock().unwrap().together = 8;
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    assert_eq!(status.addresses.len(), 20);
    assert!(
        status
            .addresses
            .iter()
            .all(|one| one.state == AddressState::Works),
        "{}",
        status.text()
    );
    let seen = test.docker.visits.seen.lock().unwrap();
    assert_eq!((seen.asked, seen.most), (20, 8));
}

#[test]
fn a_name_that_was_not_asked_in_the_time_for_the_whole_list_is_not_known() {
    let mut test = with_many_names("time");
    // The first visit that ends leaves no time.
    test.docker.visits.seen.lock().unwrap().takes = 60;
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    let asked = test.docker.visits.seen.lock().unwrap().asked;
    assert!((1..=8).contains(&asked), "{asked}");
    let not_known: Vec<_> = status
        .addresses
        .iter()
        .filter(|one| one.state == AddressState::Unknown)
        .collect();
    assert_eq!(not_known.len(), 20 - asked, "{}", status.text());
    let json = serde_json::to_string(&not_known).unwrap();
    assert_eq!(json.matches("was not asked").count(), 20 - asked, "{json}");
}
