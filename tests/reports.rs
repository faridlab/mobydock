//! `check` and `status` against a machine whose answers are written down here.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use orcargo::config::{self, Stack};
use orcargo::machine::{Machine, Output, RunError};
use orcargo::report::{Outcome, Report};
use orcargo::{check, status};

const NOW: u64 = 1_800_000_000;

struct Fake {
    /// The start of a command line, and its answer.
    answers: Vec<(&'static str, Output)>,
    files: HashMap<PathBuf, &'static str>,
    ports: Vec<u16>,
    override_file: bool,
}

impl Machine for Fake {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let line = format!("{program} {}", args.join(" "));
        self.answers
            .iter()
            .find(|(part, _)| line.contains(part))
            .map(|(_, output)| output.clone())
            .ok_or_else(|| RunError::Missing(program.to_owned()))
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!("only watch sends messages")
    }
    fn locked(&self, _: &Path) -> bool {
        unreachable!("only watch looks at the lock")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        self.files
            .get(path)
            .map(|text| (*text).to_owned())
            .ok_or_else(|| std::io::ErrorKind::NotFound.into())
    }
    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("check and status change nothing")
    }
    fn replace(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("check and status change nothing")
    }
    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("only init makes a file")
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!("only init lists a folder")
    }
    fn append(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("check and status change nothing")
    }
    fn has_variable(&self, _: &str) -> bool {
        false
    }
    fn wait(&self, _: Duration) {}
    fn exists(&self, path: &Path) -> bool {
        path == Path::new("/var/lib/docker")
            || (self.override_file && path == Path::new("/srv/shop/compose.override.yaml"))
    }
    fn port_in_use(&self, _: &str, port: u16) -> bool {
        self.ports.contains(&port)
    }
    fn now(&self) -> u64 {
        NOW
    }
}

fn good(stdout: impl Into<String>) -> Output {
    Output {
        success: true,
        stdout: stdout.into(),
        stderr: String::new(),
    }
}

fn bad(stderr: &str) -> Output {
    Output {
        success: false,
        stdout: String::new(),
        stderr: stderr.to_owned(),
    }
}

fn container(service: &str, state: &str, health: &str, code: i32) -> String {
    format!(
        r#"{{"Name":"shop-{service}-1","Service":"{service}","Image":"shop:1.4.0","State":"{state}","Health":"{health}","ExitCode":{code},"Status":"Up 3 days","Publishers":[]}}"#
    )
}

const PROJECT: &str = r#"{"services":{
    "app":{"ports":[{"published":"8080","host_ip":"127.0.0.1","protocol":"tcp"},
                    {"published":"8080","host_ip":"::1","protocol":"tcp"}],
           "depends_on":{"init":{"condition":"service_completed_successfully"}}},
    "init":{}}}"#;

/// A stack where everything is good, unless `ps` or an earlier answer says otherwise.
fn machine(first: Vec<(&'static str, Output)>, ps: &[String]) -> Fake {
    let mut answers = first;
    answers.extend([
        ("docker info", good(r#"{"ServerVersion":"27.5.1","MemTotal":8000000000,"DockerRootDir":"/var/lib/docker"}"#)),
        ("config --format json", good(PROJECT)),
        ("ps -a --format json", good(ps.join("\n"))),
        ("df -Pk /var/lib/docker", good("Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/sda1 100000000 41000000 59000000 41% /\n")),
        ("--verbose", Output { stderr: "* expire date: Jan  1 00:00:00 2030 GMT\n".to_owned(), ..good("") }),
        ("curl", good("200")),
        ("last-backup", good(format!("{}\n", NOW - 6 * 3600))),
        ("preflight", good("")),
    ]);
    Fake {
        answers,
        files: HashMap::from([
            (
                "/srv/shop/.env".into(),
                "KEY=topsecret\nURL=https://shop.example.com\n",
            ),
            (
                "/srv/shop/.env.example".into(),
                "KEY=\nURL=https://example.com\n",
            ),
        ]),
        ports: Vec::new(),
        override_file: false,
    }
}

fn stack() -> Stack {
    let folder =
        std::env::temp_dir().join(format!("orcargo-test-{:?}", std::thread::current().id()));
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
    check: {settings_example: .env.example, min_free_disk: 10GB, min_memory: 4GB, commands: [./preflight.sh]}
    health: {url: 'https://shop.example.com/up'}
    backup: {max_age: 26h, last_backup_command: ./last-backup.sh}
",
    )
    .unwrap();
    let mut stack = config::load(&path, None).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    stack.folder = "/srv/shop".into();
    stack
}

fn running() -> Vec<String> {
    vec![
        container("app", "running", "healthy", 0),
        container("init", "exited", "", 0),
    ]
}

fn finding(report: &Report, label: &str) -> (Outcome, String) {
    let finding = report
        .findings
        .iter()
        .find(|finding| finding.label == label)
        .unwrap_or_else(|| panic!("no finding `{label}` in {report:?}"));
    (finding.outcome, finding.detail.to_string())
}

#[test]
fn a_good_stack_is_good() {
    let machine = machine(vec![], &running());
    for report in [
        status::run(&stack(), &machine),
        check::run(&stack(), &machine),
    ] {
        assert_eq!(report.outcome, Outcome::Ok, "{}", report.text());
    }
}

#[test]
fn status_tells_every_bad_state_apart_from_good() {
    for (state, health, code, expected) in [
        ("running", "", 0, Outcome::Unknown),
        ("running", "starting", 0, Outcome::Warn),
        ("running", "unhealthy", 0, Outcome::Fail),
        ("restarting", "", 1, Outcome::Fail),
        ("exited", "", 0, Outcome::Fail),
        ("exited", "", 137, Outcome::Fail),
        ("paused", "", 0, Outcome::Fail),
    ] {
        let ps = [
            container("app", state, health, code),
            container("init", "exited", "", 0),
        ];
        let report = status::run(&stack(), &machine(vec![], &ps));
        assert_eq!(report.outcome, expected, "{state} {health} {code}");
    }
}

#[test]
fn a_service_that_should_finish_must_finish_well() {
    let ps = [
        container("app", "running", "healthy", 0),
        container("init", "exited", "", 1),
    ];
    assert_eq!(
        status::run(&stack(), &machine(vec![], &ps)).outcome,
        Outcome::Fail
    );
}

#[test]
fn an_optional_service_may_be_off() {
    for (code, expected) in [(0, Outcome::Ok), (255, Outcome::Warn)] {
        let mut ps = running();
        ps.push(container("tools", "exited", "", code));
        let report = status::run(&stack(), &machine(vec![], &ps));
        assert_eq!(report.outcome, expected, "{}", report.text());
    }
}

#[test]
fn a_service_without_a_container_is_reported() {
    let ps = [container("init", "exited", "", 0)];
    let report = status::run(&stack(), &machine(vec![], &ps));
    assert_eq!(report.outcome, Outcome::Fail);
    assert!(report.text().contains("not started"), "{}", report.text());
}

#[test]
fn docker_that_does_not_answer_fails_both_commands() {
    let answers = || vec![("docker", bad("Cannot connect to the Docker daemon"))];
    let machine = machine(answers(), &[]);
    for report in [
        status::run(&stack(), &machine),
        check::run(&stack(), &machine),
    ] {
        let (outcome, detail) = finding(&report, "docker");
        assert_eq!(outcome, Outcome::Fail);
        assert!(detail.contains("Cannot connect"), "{detail}");
    }
}

#[test]
fn an_old_unreadable_or_future_backup_is_reported() {
    for (answer, words) in [
        (good((NOW - 30 * 3600).to_string()), "at most 26 hours"),
        (good("yesterday"), "seconds since 1970"),
        (good((NOW + 60).to_string()), "in the future"),
        (bad("no such bucket"), "no such bucket"),
    ] {
        let report = status::run(
            &stack(),
            &machine(vec![("last-backup", answer)], &running()),
        );
        let (outcome, detail) = finding(&report, "backup");
        assert_eq!(outcome, Outcome::Fail);
        assert!(detail.contains(words), "{detail}");
    }
}

#[test]
fn what_is_not_set_up_is_said_and_not_called_good() {
    let mut stack = stack();
    stack.settings.backup = None;
    stack.settings.health.url = None;
    let report = status::run(&stack, &machine(vec![], &running()));
    assert_eq!(report.outcome, Outcome::Unknown);
    assert!(
        report.text().ends_with("2 not checked.\n"),
        "{}",
        report.text()
    );
}

#[test]
fn an_address_must_answer_with_success() {
    let report = |answer| status::run(&stack(), &machine(vec![("curl", answer)], &running()));
    assert_eq!(finding(&report(good("503")), "address").0, Outcome::Fail);
    assert_eq!(finding(&report(good("302")), "address").0, Outcome::Fail);
    assert_eq!(
        finding(&report(bad("curl: (7) refused")), "address").0,
        Outcome::Fail
    );
}

#[test]
fn a_port_of_another_program_is_reported_and_our_own_is_not() {
    let mut taken = machine(vec![], &[]);
    taken.ports = vec![8080];
    assert_eq!(
        finding(&check::run(&stack(), &taken), "port 8080").0,
        Outcome::Fail
    );

    let report = check::run(&stack(), &taken);
    assert_eq!(
        report
            .findings
            .iter()
            .filter(|f| f.label == "port 8080")
            .count(),
        1
    );

    let ours = running()[0].replace("[]", r#"[{"PublishedPort":8080}]"#);
    let mut held = machine(vec![], &[ours]);
    held.ports = vec![8080];
    assert_eq!(
        finding(&check::run(&stack(), &held), "port 8080").0,
        Outcome::Ok
    );
}

#[test]
fn an_override_file_beside_the_compose_file_counts_as_it_does_for_compose() {
    let with = "-f /srv/shop/compose.yaml -f /srv/shop/compose.override.yaml --env-file /srv/shop/.env ps -a";
    let answers = || vec![(with, good(container("app", "running", "unhealthy", 0)))];
    let mut machine = machine(answers(), &running());
    assert_eq!(status::run(&stack(), &machine).outcome, Outcome::Ok);
    machine.override_file = true;
    assert_eq!(status::run(&stack(), &machine).outcome, Outcome::Fail);
}

#[test]
fn too_little_room_is_reported() {
    let mut stack = stack();
    stack.settings.check.min_free_disk = Some("100GB".parse().unwrap());
    stack.settings.check.min_memory = Some("16GB".parse().unwrap());
    let report = check::run(&stack, &machine(vec![], &running()));
    assert_eq!(finding(&report, "disk").0, Outcome::Fail);
    assert_eq!(finding(&report, "memory").0, Outcome::Fail);
}

#[test]
fn missing_and_unfilled_settings_are_named() {
    let mut machine = machine(vec![], &running());
    machine
        .files
        .insert("/srv/shop/.env".into(), "KEY=<your key>\n");
    let report = check::run(&stack(), &machine);
    let text = report.text();
    assert_eq!(report.outcome, Outcome::Fail);
    assert!(text.contains("still to be filled in: KEY"), "{text}");
    assert!(text.contains("missing here: URL"), "{text}");
}

#[test]
fn no_report_ever_holds_the_value_of_a_setting() {
    let leak = || bad("invalid value topsecret for https://shop.example.com");
    let machine = machine(
        vec![
            ("config --format json", leak()),
            ("ps -a", leak()),
            ("preflight", leak()),
            ("last-backup", leak()),
        ],
        &[],
    );
    let mut stack = stack();
    stack.settings.health.url = None;
    stack.settings.health.command = Some("./preflight.sh".to_owned());
    stack.settings.check.commands = vec!["./preflight.sh topsecret".to_owned()];
    for report in [status::run(&stack, &machine), check::run(&stack, &machine)] {
        assert_eq!(report.outcome, Outcome::Fail);
        let all = report.text() + &serde_json::to_string(&report).unwrap();
        assert!(all.contains("[hidden]"), "{all}");
        assert!(
            !all.contains("topsecret") && !all.contains("shop.example.com"),
            "{all}"
        );
    }
}

#[test]
fn a_missing_env_file_is_a_problem_in_both_commands() {
    let mut machine = machine(vec![], &running());
    machine.files.clear();
    for report in [
        status::run(&stack(), &machine),
        check::run(&stack(), &machine),
    ] {
        assert_eq!(finding(&report, "settings").0, Outcome::Fail);
    }
}
