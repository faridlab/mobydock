//! The gateway against a pretend Docker: what `apply` and the commands ask of it, and what they
//! leave alone. The data folder and the settings files are real.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::fs::Permissions;
use std::num::NonZeroU16;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use orcargo::config::Stack;
use orcargo::gateway::name::Name;
use orcargo::gateway::{self, file, AddressState, GatewayError, New, Pace, Projects, Round};
use orcargo::machine::{Held, Local, Machine, Output, RunError};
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
    /// The line of `docker ps` that cannot be read.
    odd_row: OddRow,
    /// What `docker inspect` of containers says when it fails.
    inspect_fails: Option<&'static str>,
    /// Somebody else makes a container of the gateway's name first.
    outrun: bool,
    /// The data folder of the volume of the gateway's name, when there is one.
    volume_of: Option<&'static str>,
}

#[derive(Default, PartialEq, Eq)]
enum OddRow {
    #[default]
    None,
    /// One more, of a container nobody asked about.
    Another,
    /// The one about the container of the stack.
    OfTheStack,
}

#[derive(Clone)]
struct Docker {
    state: Arc<Mutex<State>>,
    disk: Arc<Local>,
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
    #[allow(
        clippy::too_many_lines,
        reason = "one pretend Docker: the answers read best in one place"
    )]
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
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
        // As Docker writes the fields: as JSON where the format asks for that.
        let json = line.contains("{{json");
        let row = |fields: &[&str]| {
            let written: Vec<String> = fields
                .iter()
                .map(|one| {
                    if json {
                        serde_json::to_string(one).unwrap()
                    } else {
                        (*one).to_owned()
                    }
                })
                .collect();
            written.join("\t") + "\n"
        };
        Ok(match args {
            ["ps", ..] => {
                let mut rows = row(&[
                    "shop-web-1",
                    "c1",
                    "running",
                    "shop_default",
                    "shop",
                    "web",
                    "False",
                    &folder,
                    "",
                    "",
                    "",
                    "",
                    "",
                ]);
                if state.odd_row == OddRow::OfTheStack {
                    "what\tis this\n".clone_into(&mut rows);
                }
                if !state.mark.is_empty() {
                    let networks = ["orcargo-gateway".to_owned()]
                        .into_iter()
                        .chain(state.joined.clone())
                        .collect::<Vec<_>>()
                        .join(",");
                    rows += &row(&[
                        "orcargo-gateway",
                        "g1",
                        state.runs_as,
                        &networks,
                        "",
                        "",
                        "",
                        "",
                        &state.mark,
                        "80",
                        gateway::docker::IMAGE,
                        "10.213.217.2",
                        "127.0.0.1:80->80/tcp",
                    ]);
                }
                if state.odd_row == OddRow::Another {
                    rows += "what\tis this\n";
                }
                said(rows)
            }
            ["inspect", ..] => match state.inspect_fails {
                Some(why) => failed(why),
                None => said("c1\tshop_default=172.20.0.2,\n"),
            },
            ["network", "inspect", .., "orcargo-gateway"] => {
                said("orcargo-gateway\t10.213.217.0/29,\n")
            }
            ["network", "inspect", ..] => said("shop_default\t172.20.0.0/16,\n"),
            ["network", "connect", .., network, _] => {
                state.joined.push((*network).to_owned());
                said("")
            }
            ["network", "disconnect", .., network, _] => {
                state.joined.retain(|one| one != network);
                said("")
            }
            ["exec", _, "curl", ..] => said(state.running.clone()),
            ["volume", "ls", ..] => said(state.volume_of.map_or_else(String::new, |data| {
                row(&["orcargo-gateway", data])
            })),
            ["network", "create", ..] if state.outrun => {
                failed("Error response from daemon: network with name orcargo-gateway already exists")
            }
            ["network", "ls", ..]
            | ["image", "inspect", ..]
            | ["volume" | "network", "create", ..] => said(""),
            ["run", "--detach", ..] | ["create", ..] if state.outrun => failed(
                "Error response from daemon: Conflict. The container name \"/orcargo-gateway\" is already in use",
            ),
            _ if program == "curl" => said("HTTP/1.1 200 OK\r\n"),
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

    fn hold(&self, path: &Path, wait: Duration) -> std::io::Result<Option<Held>> {
        self.disk.hold(path, wait)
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
            "docker network connect -- shop_default orcargo-gateway",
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
            "docker network disconnect -- other_default orcargo-gateway"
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

#[test]
fn a_row_that_cannot_be_read_does_not_hold_up_the_others() {
    let mut test = Test::new("row");
    test.set(|state| state.odd_row = OddRow::Another);
    let applied = test.apply();
    assert!(
        applied
            .problems
            .iter()
            .any(|one| one.contains("could not be read")),
        "{applied:?}"
    );
    assert!(test
        .set(|state| state.running.clone())
        .contains("172.20.0.2:8080"));
}

#[test]
fn a_docker_that_does_not_answer_takes_no_name_down() {
    let mut test = Test::new("inspect");
    test.apply();
    test.did();
    test.set(|state| state.inspect_fails = Some("Error: permission denied"));
    let applied = test.apply();
    assert!(
        applied
            .problems
            .iter()
            .any(|one| one.contains("permission denied")),
        "{applied:?}"
    );
    assert_eq!(test.did(), [""; 0]);
    // A container that is gone meanwhile is no such failure.
    test.set(|state| {
        state.inspect_fails = Some("Error response from daemon: No such container: c1");
    });
    test.apply();
    assert_eq!(test.did()[0], "load exec");
}

#[test]
fn a_network_is_not_joined_while_a_step_of_a_change_runs() {
    let mut test = Test::new("step");
    let folder = test.top.join("shop/.orcargo/dev");
    std::fs::create_dir_all(&folder).unwrap();
    let step = std::fs::File::create(folder.join("step.lock")).unwrap();
    step.lock().unwrap();
    let mut pace = Pace::default();
    let round = |test: &mut Test, pace: &mut Pace| {
        let data = test.data();
        gateway::apply(&data, &test.docker, &mut test.projects, Round::Served(pace)).unwrap()
    };
    let mut applied = round(&mut test, &mut pace);
    // The first rounds may still wait for what Compose says.
    for _ in 0..200 {
        if applied
            .problems
            .iter()
            .any(|one| one.contains("a step of an update"))
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
        applied = round(&mut test, &mut pace);
    }
    assert!(
        applied
            .problems
            .iter()
            .any(|one| one.contains("a step of an update")),
        "{applied:?}"
    );
    assert!(!test.did().iter().any(|call| call.contains("connect")));
    // Nothing happened in Docker since, and it is joined all the same.
    drop(step);
    round(&mut test, &mut pace);
    assert!(test
        .did()
        .iter()
        .any(|call| call.contains("network connect")));
}

#[test]
fn a_docker_that_cannot_be_reached_is_not_a_container_that_is_gone() {
    let mut test = Test::new("socket");
    test.apply();
    test.did();
    test.set(|state| {
        state.inspect_fails = Some(
            "failed to connect to the docker API at unix:///run/docker.sock: dial unix \
             /run/docker.sock: connect: no such file or directory",
        );
    });
    test.apply();
    assert_eq!(test.did(), [""; 0]);
}

#[test]
fn a_stack_whose_row_cannot_be_read_keeps_its_name_and_its_visitors() {
    let mut test = Test::new("unread");
    test.apply();
    test.did();
    test.set(|state| state.odd_row = OddRow::OfTheStack);
    let applied = test.apply();
    assert!(
        applied
            .problems
            .iter()
            .any(|one| one.contains("left as it was")),
        "{applied:?}"
    );
    assert_eq!(test.did(), [""; 0]);
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    assert_eq!(status.addresses[0].state, AddressState::Unknown);
}

#[test]
fn an_install_that_somebody_else_outran_removes_nothing() {
    let mut test = Test::new("race");
    test.set(|state| {
        state.mark = String::new();
        state.outrun = true;
    });
    let error = gateway::install(
        &test.data(),
        &test.docker,
        &mut test.projects,
        &mut Yes(Vec::new()),
        None,
    )
    .unwrap_err();
    assert!(error.to_string().contains("already exists"), "{error}");
    // Who did not get the network makes nothing else, so that two installs cannot each hold a half.
    let made: Vec<String> = test.set(|state| {
        let changes = |call: &&String| {
            call.starts_with("docker rm ")
                || call.starts_with("docker create ")
                || call.starts_with("docker volume create")
        };
        state.calls.iter().filter(changes).cloned().collect()
    });
    assert_eq!(made, [""; 0]);
}

#[test]
fn a_volume_of_another_data_folder_is_refused() {
    let mut test = Test::new("volume");
    test.set(|state| {
        state.mark = String::new();
        state.volume_of = Some("/elsewhere");
    });
    let error = gateway::install(
        &test.data(),
        &test.docker,
        &mut test.projects,
        &mut Yes(Vec::new()),
        None,
    )
    .unwrap_err();
    // There may be no gateway any more that `gateway remove` could be run for.
    let error = error.to_string();
    assert!(
        error.contains("/elsewhere") && error.contains("docker volume rm"),
        "{error}"
    );
}

#[test]
fn removing_without_a_database_says_what_was_not_done() {
    let test = Test::new("nodb");
    let data = test.top.join("empty");
    test.set(|state| state.mark = data.display().to_string());
    let mut person = Yes(Vec::new());
    gateway::remove(&data, &test.docker, &mut person).unwrap();
    assert!(
        person
            .0
            .iter()
            .any(|line| line.contains("Nothing was removed")),
        "{:?}",
        person.0
    );
}
