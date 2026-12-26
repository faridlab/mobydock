//! The gateway against a pretend Docker: what `apply` and the commands ask of it, and what they
//! leave alone. The data folder and the settings files are real.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::fmt::Write as _;
use std::fs::Permissions;
use std::net::IpAddr;
use std::num::NonZeroU16;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use orcargo::addresses::{AddressBook as _, Addresses};
use orcargo::config::Stack;
use orcargo::gateway::name::Name;
use orcargo::gateway::{
    self, file, AddressState, GatewayError, Install, New, Pace, Projects, Round, Turns,
};
use orcargo::machine::{Held, Local, Machine, Output, RunError};
use orcargo::people::Moment;
use orcargo::report::Outcome;
use orcargo::stacks::{self, ListError, Which};
use orcargo::store::{Number, Store};
use orcargo::update::Person;

/// What the pretend Docker holds.
#[derive(Default)]
#[allow(
    clippy::struct_excessive_bools,
    reason = "switches of a pretend Docker"
)]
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
    /// The gateway is public.
    public: bool,
    /// What DNS answers for every name.
    dns: Vec<&'static str>,
    /// How often DNS was asked.
    resolved: usize,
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
    /// Another name that the container of the stack answers to in its network.
    alias: Option<&'static str>,
    /// `docker inspect` says this when asked which names containers take.
    names_fail: Option<&'static str>,
    /// The address of the container of the stack, when it is not the usual one.
    moved: Option<&'static str>,
    /// The host name of the container of the stack.
    hostname: Option<&'static str>,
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
    /// Every name but this one gives no answer, and only those take that long.
    only_answers: Option<&'static str>,
    /// Each name answers with a redirect to this address.
    sends_to: Option<&'static str>,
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
        if program == "curl" {
            return Ok(self.visit(args));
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
                        if state.public { "443" } else { "" },
                    ]);
                }
                if state.odd_row == OddRow::Another {
                    rows += "what\tis this\n";
                }
                said(rows)
            }
            ["inspect", ..] if line.contains("{{json .NetworkSettings.Networks}}") => {
                if let Some(why) = state.names_fail {
                    return Ok(failed(why));
                }
                let aliases = serde_json::json!([state.alias.unwrap_or("web")]);
                said(format!(
                    "\"/shop-web-1\"\t{}\t\"{}\"\n",
                    serde_json::json!({"shop_default": {"Aliases": aliases, "DNSNames": null}}),
                    state.hostname.unwrap_or("c1")
                ))
            }
            ["inspect", ..] if state.moved.is_some() => said(format!(
                "c1\tshop_default={},\n",
                state.moved.unwrap_or_default()
            )),
            ["inspect", ..] => match state.inspect_fails {
                Some(why) => failed(why),
                None => said("c1\tshop_default=172.20.0.2,\n"),
            },
            ["network", "inspect", .., "orcargo-gateway"] => {
                said("orcargo-gateway\t10.213.217.0/29,\n")
            }
            ["network", "inspect", ..] => said("shop_default\t172.20.0.0/16,\n"),
            ["network", "connect", .., network, _]
                if state.joined.iter().any(|one| one == network) =>
            {
                failed("Error response from daemon: endpoint already exists in network")
            }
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
    fn resolve(&self, _: &str) -> Result<Vec<IpAddr>, String> {
        let mut state = self.state.lock().unwrap();
        state.resolved += 1;
        Ok(state.dns.iter().map(|one| one.parse().unwrap()).collect())
    }
    fn source_address(&self, to: IpAddr) -> Option<IpAddr> {
        // The machine has this one address of the internet.
        let mine: IpAddr = "93.184.216.34".parse().unwrap();
        (to.is_ipv4()).then_some(mine)
    }
}

impl Docker {
    fn visit(&self, args: &[&str]) -> Output {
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
        let answers = seen
            .only_answers
            .is_none_or(|name| args.contains(&format!("Host: {name}").as_str()));
        if answers && seen.only_answers.is_some() {
            return said("HTTP/1.1 200 OK\r\n");
        }
        self.state.lock().unwrap().now += seen.takes;
        if let Some(to) = seen.sends_to {
            return said(format!(
                "HTTP/1.1 308 Permanent Redirect\r\nLocation: {to}\r\n"
            ));
        }
        if answers {
            said("HTTP/1.1 200 OK\r\n")
        } else {
            failed("curl: (28) Operation timed out")
        }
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
        &Install::default(),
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
        &Install {
            http_port: NonZeroU16::new(7550),
            ..Install::default()
        },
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
            stack: Which::Written("shop"),
            name: &name,
            service,
            port: NonZeroU16::new(80).unwrap(),
            leads_here: false,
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
    let status = gateway::status_in_turns(
        &test.data(),
        &test.docker,
        &mut test.projects,
        &mut Turns::default(),
    )
    .unwrap();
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

#[test]
fn check_does_not_call_a_route_good_when_no_gateway_serves_it() {
    let mut test = Test::new("served");
    test.apply();
    let stack = loaded_stack(&test);
    let data = test.data();
    let outcome = |test: &Test| gateway::findings(&stack, &test.docker, Some(&data))[0].outcome;
    assert_eq!(outcome(&test), Outcome::Ok);
    // Installed, and it does not run.
    test.set(|state| state.runs_as = "exited");
    assert_eq!(outcome(&test), Outcome::Fail);
    let running = gateway::running(&stack, &test.docker, Some(&data)).unwrap();
    assert_eq!(running.outcome, Outcome::Fail, "{}", running.detail);
    // The file says local, and the container that runs is public.
    test.set(|state| state.runs_as = "running");
    test.set(|state| state.public = true);
    assert_eq!(outcome(&test), Outcome::Fail);
    // None was ever made.
    test.set(|state| state.mark = String::new());
    std::fs::remove_file(data.join("gateway.json")).unwrap();
    assert_eq!(outcome(&test), Outcome::Warn);
    assert!(gateway::running(&stack, &test.docker, Some(&data)).is_none());
}

fn loaded_stack(test: &Test) -> Stack {
    let mut stack = orcargo::config::load(&test.top.join("shop/orcargo.yaml"), None).unwrap();
    stack.folder = test.top.join("shop");
    stack
}

#[test]
fn a_name_added_while_the_gateway_is_stopped_is_watched_at_once() {
    let mut test = Test::new("late");
    test.set(|state| state.runs_as = "exited");
    let applied = test.apply();
    assert!(
        applied
            .problems
            .iter()
            .any(|one| one.contains("does not run")),
        "{applied:?}"
    );
    // As a stack whose only names were added in the panel or with `gateway add`.
    let mut stack = loaded_stack(&test);
    stack.settings.routes.clear();
    let found = gateway::running(&stack, &test.docker, Some(&test.data()));
    assert_eq!(found.map(|one| one.outcome), Some(Outcome::Fail));
}

#[test]
fn a_file_of_the_gateway_that_cannot_be_read_is_said() {
    let mut test = Test::new("broken");
    test.apply();
    let data = test.data();
    std::fs::write(data.join("gateway.json"), "{").unwrap();
    let findings = gateway::certificates(&loaded_stack(&test), &test.docker, Some(&data));
    let outcomes: Vec<Outcome> = findings.iter().map(|finding| finding.outcome).collect();
    assert_eq!(outcomes, [Outcome::Unknown]);
}

#[test]
fn a_network_where_a_container_takes_the_name_of_an_authority_is_not_joined() {
    let mut test = Test::new("authority");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.alias = Some("ACME-v02.api.letsencrypt.org."));
    let applied = test.apply();
    let said = applied.problems.join("\n");
    assert!(said.contains("shop-web-1 answers to the name"), "{said}");
    assert!(!test
        .did()
        .iter()
        .any(|call| call.contains("network connect")));
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    assert!(
        status.notes.join("\n").contains("answers to the name"),
        "{:?}",
        status.notes
    );
    // One that was joined before the name appeared stays: leaving could take a running site down.
    test.set(|state| state.alias = None);
    test.apply();
    test.set(|state| state.alias = Some("api.zerossl.com"));
    test.did();
    let applied = test.apply();
    let did = test.did();
    assert!(
        !did.iter().any(|call| call.contains("network disconnect")),
        "{did:?}"
    );
    let said = applied.problems.join("\n");
    assert!(said.contains("shop-web-1 answers to the name"), "{said}");
    let stack = loaded_stack(&test);
    let found = gateway::authorities(&stack, &test.docker, Some(&test.data()));
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].outcome, Outcome::Fail);
    assert!(found[0].detail.clone().into_string().contains("shop-web-1"));
}

#[test]
fn a_note_of_the_status_holds_no_text_of_docker() {
    let mut test = Test::new("unnamed");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.names_fail = Some("Error: the words of Docker"));
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    let notes = status.notes.join("\n");
    assert!(notes.contains("cannot tell which names"), "{notes}");
    assert!(!notes.contains("words of Docker"), "{notes}");
}

#[test]
fn new_configurations_wait_while_a_first_certificate_is_asked_for() {
    let mut test = Test::new("order");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.dns = vec!["93.184.216.34"]);
    let mut pace = Pace::default();
    let round = |test: &mut Test, pace: &mut Pace| {
        let data = test.data();
        pace.happened = true;
        gateway::apply(&data, &test.docker, &mut test.projects, Round::Served(pace)).unwrap()
    };
    let loads = |test: &Test| {
        test.did()
            .iter()
            .filter(|call| *call == "load exec")
            .count()
    };
    for _ in 0..200 {
        round(&mut test, &mut pace);
        if test.set(|state| state.running.contains("automate")) {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    test.did();
    // The container got another address a few seconds after that load, and no certificate is there.
    test.set(|state| state.moved = Some("172.20.0.9"));
    test.set(|state| state.now += 5);
    let applied = round(&mut test, &mut pace);
    assert!(applied.again, "{applied:?}");
    assert_eq!(loads(&test), 0, "{applied:?}");
    test.set(|state| state.now += 30);
    round(&mut test, &mut pace);
    assert_eq!(loads(&test), 1);
    // A clock that was set back holds nothing up.
    test.set(|state| state.now -= 500);
    test.set(|state| state.moved = Some("172.20.0.11"));
    round(&mut test, &mut pace);
    assert_eq!(loads(&test), 1);
}

/// Makes the pretend gateway public and gives the stack these routes besides `shop.localhost`.
fn make_public(test: &Test, names: &[&str]) {
    let file = test.top.join("shop/orcargo.yaml");
    let mut yaml = std::fs::read_to_string(&file).unwrap();
    for name in names {
        writeln!(yaml, "      - {{name: {name}, service: web, port: 8080}}").unwrap();
    }
    std::fs::write(&file, yaml).unwrap();
    test.set(|state| state.public = true);
    let state = file::State {
        installed: true,
        port: 80,
        public: true,
        https_port: 443,
        question: Some(file::Question {
            path: "asked".to_owned(),
            answer: "ours".to_owned(),
        }),
        ..file::State::default()
    };
    file::write(&test.docker, &test.data(), &state).unwrap();
}

/// What the pretend Caddy was last given.
fn loaded(test: &Test) -> serde_json::Value {
    serde_json::from_str(&test.set(|state| state.running.clone())).unwrap()
}

#[test]
fn a_public_name_is_given_a_certificate_only_once_it_leads_here() {
    let mut test = Test::new("public");
    make_public(&test, &["shop.example.com"]);
    // DNS leads somewhere the internet cannot reach: it waits, and Caddy is not told.
    test.set(|state| state.dns = vec!["192.168.1.9"]);
    let applied = test.apply();
    let said = applied.problems.join("\n");
    assert!(said.contains("shop.example.com waits for DNS"), "{said}");
    assert!(
        said.contains("A shop.example.com → 93.184.216.34"),
        "{said}"
    );
    assert!(
        said.contains(
            "shop.localhost of shop (dev): a public gateway serves no `.localhost` names"
        ),
        "{said}"
    );
    let config = loaded(&test);
    assert!(config["apps"].get("tls").is_none(), "{config}");
    let given = config.to_string();
    assert!(!given.contains("shop.localhost"), "{given}");
    // Its names are open to everybody, so it asks no visitor where it came from.
    assert!(!given.contains("remote_ip"), "{given}");
    assert!(given.contains("/.well-known/orcargo/asked"), "{given}");
    // Nothing is sent to https that has no certificate to come.
    assert!(!given.contains("308"), "{given}");

    // Later it leads here: the certificate is asked for, http goes to https.
    test.set(|state| state.dns = vec!["93.184.216.34"]);
    let mut projects = fresh(&test);
    gateway::apply(&test.data(), &test.docker, &mut projects, Round::Now).unwrap();
    let config = loaded(&test);
    assert_eq!(
        config["apps"]["tls"]["certificates"]["automate"],
        serde_json::json!(["shop.example.com"])
    );
    let given = config.to_string();
    assert!(given.contains("10.213.217.2:443"), "{given}");
    assert!(
        given.contains("https://{http.request.host}{http.request.uri}"),
        "{given}"
    );
    let holders = file::read(&test.docker, &test.data()).unwrap().names;
    assert!(holders.iter().any(|one| one.certificate), "{holders:?}");

    // DNS that changes later takes nothing back: Caddy goes on renewing.
    test.set(|state| state.dns = vec!["192.168.1.9"]);
    let mut projects = fresh(&test);
    gateway::apply(&test.data(), &test.docker, &mut projects, Round::Now).unwrap();
    assert_eq!(loaded(&test)["apps"]["tls"], config["apps"]["tls"]);
}

/// What a new run of a command knows: nothing.
fn fresh(test: &Test) -> Projects<Docker> {
    let theirs = test.docker.clone();
    Projects::new(move |_: &Stack| theirs.clone())
}

#[test]
fn a_certificate_given_at_once_joins_no_network_twice() {
    let mut test = Test::new("twice");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.dns = vec!["93.184.216.34"]);
    let applied = test.apply();
    assert_eq!(
        applied
            .problems
            .iter()
            .find(|one| one.contains("cannot join")),
        None
    );
}

#[test]
fn ten_new_names_an_hour_are_given_and_the_others_wait() {
    let mut test = Test::new("hour");
    let names: Vec<String> = (10..22).map(|n| format!("a{n}.example.com")).collect();
    make_public(&test, &names.iter().map(String::as_str).collect::<Vec<_>>());
    test.set(|state| state.dns = vec!["93.184.216.34"]);
    let automated = |test: &Test| {
        loaded(test)["apps"]["tls"]["certificates"]["automate"]
            .as_array()
            .unwrap()
            .len()
    };
    let applied = test.apply();
    assert_eq!(automated(&test), 10);
    let waits = applied
        .problems
        .iter()
        .filter(|line| line.contains("10 new names"))
        .count();
    assert_eq!(waits, 2, "{applied:?}");
    // Also a program that starts anew counts them, from the database.
    test.set(|state| state.now += 3_000);
    let mut projects = fresh(&test);
    gateway::apply(&test.data(), &test.docker, &mut projects, Round::Now).unwrap();
    assert_eq!(automated(&test), 10);
    test.set(|state| state.now += 700);
    let mut projects = fresh(&test);
    gateway::apply(&test.data(), &test.docker, &mut projects, Round::Now).unwrap();
    assert_eq!(automated(&test), 12);
}

#[test]
fn a_person_can_say_that_a_name_leads_here() {
    let mut test = Test::new("told");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.dns = vec!["192.168.1.9"]);
    let data = test.data();
    let add = |test: &mut Test, name: &str| {
        let name = Name::parse(name).unwrap();
        let new = New {
            stack: Which::Written("shop"),
            name: &name,
            service: "web",
            port: NonZeroU16::new(8080).unwrap(),
            leads_here: true,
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
    let error = add(&mut test, "other.localhost").unwrap_err();
    assert!(error.contains("public name"), "{error}");
    // For a name of the settings file it only says that it leads here.
    add(&mut test, "shop.example.com").unwrap();
    assert_eq!(
        loaded(&test)["apps"]["tls"]["certificates"]["automate"],
        serde_json::json!(["shop.example.com"])
    );
    assert_eq!(
        Store::existing(&data)
            .unwrap()
            .unwrap()
            .added_addresses()
            .unwrap(),
        []
    );
}

/// How `name` stands when the app answers it with a redirect to `to`.
fn sent_to(test: &mut Test, name: &str, to: &'static str) -> (AddressState, String) {
    test.docker.visits.seen.lock().unwrap().sends_to = Some(to);
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    let one = status
        .addresses
        .iter()
        .find(|one| one.name == name)
        .unwrap();
    let json = serde_json::to_value(one).unwrap();
    let detail = json["detail"].as_str().unwrap_or_default().to_owned();
    (one.state, detail)
}

#[test]
fn a_redirect_to_the_very_address_that_was_asked_for_is_not_an_answer() {
    let mut test = Test::new("circle");
    make_public(&test, &["shop.example.com"]);
    let name = Name::parse("shop.example.com").unwrap();
    let new = New {
        stack: Which::Written("shop"),
        name: &name,
        service: "web",
        port: NonZeroU16::new(8080).unwrap(),
        leads_here: true,
    };
    let data = test.data();
    gateway::add(
        &data,
        &test.docker,
        &mut test.projects,
        &new,
        None,
        Moment(2),
    )
    .unwrap();
    let asked = "shop.example.com";
    for to in [
        "https://shop.example.com/",
        "https://Shop.Example.com",
        "https://shop.example.com.:443/",
    ] {
        let (state, detail) = sent_to(&mut test, asked, to);
        assert_eq!(state, AddressState::NotAnswering, "{to}");
        assert!(detail.contains("`http://shop.example.com`"), "{detail}");
        assert!(detail.contains("X-Forwarded-Proto"), "{detail}");
    }
    for to in [
        "https://shop.example.com/login",
        "https://shop.example.com/?from=1",
        "https://www.shop.example.com/",
        "https://shop.example.com:8443/",
        "http://shop.example.com/",
        "/",
    ] {
        assert_eq!(sent_to(&mut test, asked, to).0, AddressState::Works, "{to}");
    }
}

#[test]
fn a_redirect_to_https_leads_nowhere_on_a_gateway_for_this_machine() {
    let mut test = Test::new("circle-local");
    test.apply();
    let (state, detail) = sent_to(&mut test, "shop.localhost", "https://shop.localhost/");
    assert_eq!(state, AddressState::NotAnswering);
    assert!(detail.contains("without https"), "{detail}");
    assert!(detail.contains("`http://shop.localhost`"), "{detail}");
}

#[test]
fn a_public_name_on_a_local_gateway_is_not_served() {
    let mut test = Test::new("local");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.public = false);
    test.set(|state| state.dns = vec!["93.184.216.34"]);
    let applied = test.apply();
    let said = applied.problems.join("\n");
    assert!(
        said.contains("needs `orcargo gateway install --public`"),
        "{said}"
    );
    let given = test.set(|state| state.running.clone());
    assert!(!given.contains("example.com"), "{given}");
    assert!(given.contains("shop.localhost"), "{given}");
}

#[test]
fn status_names_the_record_and_changes_nothing() {
    let mut test = Test::new("record");
    make_public(&test, &["shop.example.com"]);
    test.apply();
    test.did();
    let before = file::read(&test.docker, &test.data()).unwrap();
    let status = gateway::status(&test.data(), &test.docker, &mut test.projects).unwrap();
    let one = status
        .addresses
        .iter()
        .find(|one| one.name == "shop.example.com")
        .unwrap();
    assert_eq!(one.state, AddressState::WaitsForDns);
    assert_eq!(one.url, "https://shop.example.com");
    let record: Vec<String> = one.record.iter().map(ToString::to_string).collect();
    assert_eq!(record, ["A shop.example.com → 93.184.216.34"]);
    assert_eq!(
        serde_json::to_value(&one.record).unwrap(),
        serde_json::json!([{ "type": "A", "name": "shop.example.com", "value": "93.184.216.34" }])
    );
    let local = status
        .addresses
        .iter()
        .find(|one| one.name == "shop.localhost")
        .unwrap();
    assert_eq!(local.state, AddressState::NotServed);
    assert!(status.gateway.public);
    assert_eq!(status.gateway.https_port, Some(443));
    assert_eq!(test.did(), [""; 0]);
    assert_eq!(file::read(&test.docker, &test.data()).unwrap(), before);
}

#[test]
fn looking_again_asks_dns_once_a_minute_and_says_when_it_was_too_soon() {
    let mut test = Test::new("look-again");
    make_public(&test, &[]);
    test.set(|state| state.dns = vec!["192.168.1.9"]);
    test.apply();
    let name = Name::parse("shop.example.com").unwrap();
    let new = New {
        stack: Which::Written("shop"),
        name: &name,
        service: "web",
        port: NonZeroU16::new(8080).unwrap(),
        leads_here: false,
    };
    let data = test.data();
    let id = gateway::keep_added(
        &data,
        &mut test.projects,
        &new,
        None,
        Moment(1),
        &|_| Ok(()),
    )
    .unwrap();
    test.apply();
    let docker = test.docker.clone();
    let addresses = Addresses::new(data, test.docker.clone(), move |_| docker.clone());
    test.set(|state| state.resolved = 0);
    let listed: serde_json::Value = serde_json::from_str(&addresses.list(None).unwrap()).unwrap();
    assert!(listed.get("dns_again_in_seconds").is_none(), "{listed}");
    assert_eq!(test.set(|state| state.resolved), 1);
    for _ in 0..3 {
        let looked: serde_json::Value =
            serde_json::from_str(&addresses.look(id, None).unwrap()).unwrap();
        let again = looked["dns_again_in_seconds"].as_u64();
        assert!(
            again.is_some_and(|seconds| (1..=60).contains(&seconds)),
            "{looked}"
        );
    }
    assert_eq!(test.set(|state| state.resolved), 1);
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
        &Install::default(),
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
        &Install::default(),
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

#[test]
fn a_name_behind_many_that_do_not_answer_is_reached_and_then_stays_known() {
    let mut test = with_many_names("turns");
    {
        let mut seen = test.docker.visits.seen.lock().unwrap();
        // Each that does not answer takes all the time there is, so that few are asked at each look.
        (seen.takes, seen.only_answers) = (60, Some("n19.localhost"));
    }
    let (data, mut turns) = (test.data(), Turns::default());
    let mut look = || {
        let status =
            gateway::status_in_turns(&data, &test.docker, &mut test.projects, &mut turns).unwrap();
        let healthy = status
            .addresses
            .iter()
            .find(|one| one.name == "n19.localhost");
        healthy.unwrap().state
    };
    let reached = (0..20).any(|_| look() == AddressState::Works);
    assert!(reached);
    for _ in 0..3 {
        assert_eq!(look(), AddressState::Works);
    }
}

#[test]
fn a_stack_that_leaves_the_list_while_its_address_is_added_is_said_to_be_unknown() {
    let mut test = Test::new("gone");
    let name = Name::parse("new.localhost").unwrap();
    let new = New {
        stack: Which::Written("1"),
        name: &name,
        service: "web",
        port: NonZeroU16::new(80).unwrap(),
        leads_here: false,
    };
    let data = test.data();
    // Stands for somebody who takes the stack off after it was looked at.
    let error = gateway::keep_added(
        &data,
        &mut test.projects,
        &new,
        None,
        Moment(2),
        &|change| Ok(change.remove_stack(Number(1))?),
    )
    .unwrap_err();
    assert!(
        matches!(error, GatewayError::List(ListError::Unknown(_))),
        "{error}"
    );
}

#[test]
fn a_host_name_of_a_container_counts_as_a_name_it_answers_to() {
    let mut test = Test::new("hostname");
    make_public(&test, &["shop.example.com"]);
    test.set(|state| state.hostname = Some("acme.zerossl.com"));
    let applied = test.apply();
    let said = applied.problems.join("\n");
    assert!(
        said.contains("answers to the name acme.zerossl.com"),
        "{said}"
    );
}
