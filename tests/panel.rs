//! What the web page asks and does, against a pretend stack.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use orcargo::asker::{Asker, Caller, Role};
use orcargo::config::{self, Stack};
use orcargo::job;
use orcargo::machine::{Machine, Output, RunError};
use orcargo::panel::{Ask, Launch, Panel, Refusal};
use serde_json::Value;

#[derive(Default)]
struct Docker {
    /// Every command that changes something.
    did: Mutex<Vec<String>>,
    history: Mutex<String>,
    looks: AtomicU32,
    /// Docker refuses to restart.
    refuses: AtomicBool,
    /// This program fails in a way nobody planned.
    panics: AtomicBool,
}

impl Docker {
    fn did(&self) -> Vec<String> {
        self.did.lock().unwrap().clone()
    }
}

fn good(stdout: &str) -> Output {
    Output {
        success: true,
        stdout: stdout.to_owned(),
        stderr: String::new(),
    }
}

/// Lets a test keep the pretend Docker it gave to the panel.
#[derive(Clone)]
struct Shared(Arc<Docker>);

impl Machine for Shared {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let line = format!("{program} {}", args.join(" "));
        if line.contains("docker info") {
            self.0.looks.fetch_add(1, Ordering::Relaxed);
            return Ok(good(
                r#"{"ServerVersion":"27","MemTotal":1,"DockerRootDir":"/"}"#,
            ));
        }
        if line.contains("config --format") {
            return Ok(good(
                r#"{"name":"shop","services":{"app":{},"jobs":{},"mail":{}}}"#,
            ));
        }
        if line.contains("ps -a") {
            return Ok(good(
                r#"{"Name":"shop-app-1","Service":"app","Image":"shop:1.0","State":"running","Health":"healthy","Publishers":[{"PublishedPort":8080},{"PublishedPort":8080},{"PublishedPort":0}]}
{"Name":"shop-jobs-1","Service":"jobs","Image":"shop:1.0","State":"exited","ExitCode":1}"#,
            ));
        }
        if line.starts_with("docker stats") {
            assert!(line.ends_with("{{json .}} shop-app-1"), "{line}");
            return Ok(good(
                r#"{"Name":"shop-app-1","CPUPerc":"0.07%","MemUsage":"21MiB / 7.6GiB","PIDs":"3"}"#,
            ));
        }
        if line.starts_with("docker logs") {
            return Ok(Output {
                success: true,
                stdout: "2026-12-25T10:00:01.000000000Z first\n2026-12-25T10:00:03.000000000Z key is topsecret1\n".to_owned(),
                stderr: "2026-12-25T10:00:02.000000000Z \u{1b}[31msecond\u{1b}[0m\n".to_owned(),
            });
        }
        if line.contains("df -Pk") {
            return Ok(good("head\n/dev/a 100 41 59 41% /\n"));
        }
        // Asked before an `up`, and changes nothing: this machine has no gateway.
        if line.starts_with("docker inspect --type container") {
            return Ok(Output::default());
        }
        assert!(
            !self.0.panics.load(Ordering::Relaxed),
            "planned by the test"
        );
        self.0.did.lock().unwrap().push(line);
        if self.0.refuses.load(Ordering::Relaxed) {
            return Ok(Output {
                stderr: "no such thing as topsecret1".to_owned(),
                ..Output::default()
            });
        }
        Ok(good(""))
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!("the page sends no messages")
    }
    fn step(
        &self,
        line: &str,
        _: &[(&str, &str)],
        show: &mut dyn FnMut(&str),
    ) -> Result<bool, RunError> {
        show("working with topsecret1");
        self.0.did.lock().unwrap().push(line.to_owned());
        Ok(false)
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        if path.ends_with(".env") {
            Ok("IMAGE=shop:1.0\nKEY=topsecret1\n".to_owned())
        } else if path.ends_with("history.jsonl") {
            Ok(self.0.history.lock().unwrap().clone())
        } else {
            Err(std::io::ErrorKind::NotFound.into())
        }
    }
    fn replace(&self, _: &Path, _: &str) -> std::io::Result<()> {
        Ok(())
    }
    fn create(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("only init makes a file")
    }
    fn list(&self, _: &Path) -> std::io::Result<Vec<String>> {
        unreachable!("only init lists a folder")
    }
    fn append(&self, _: &Path, line: &str) -> std::io::Result<()> {
        self.0.history.lock().unwrap().push_str(line);
        Ok(())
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

fn stack(name: &str) -> Stack {
    let folder: PathBuf =
        std::env::temp_dir().join(format!("orcargo-panel-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(config::FILE_NAME);
    std::fs::write(
        &path,
        "
version: 1
name: shop
environments:
  dev:
    compose_file: compose.yaml
    env_file: .env
    version_setting: IMAGE
    update:
      before_migrate: [stop]
      migrate: [migrate]
      after_migrate: [start]
",
    )
    .unwrap();
    config::load(&path, None).unwrap()
}

/// Carries out an order as `orcargo job` does, in a thread in the place of a program.
fn launch(name: &str, docker: &Arc<Docker>) -> Launch {
    let (name, docker) = (name.to_owned(), docker.clone());
    Box::new(move |_, number, order, file| {
        let (stack, machine) = (stack(&name), Shared(docker.clone()));
        let order = serde_json::from_str(order)?;
        std::thread::spawn(move || job::work(&stack, &machine, number, &order, &file).unwrap());
        Ok(())
    })
}

fn web() -> Caller {
    Caller::new(Asker::WebKey, Role::Operator)
}

fn ask(panel: &Panel<Shared>, path: &str, body: Option<&str>) -> Result<Value, Refusal> {
    ask_as(&web(), panel, path, body)
}

fn ask_as(
    caller: &Caller,
    panel: &Panel<Shared>,
    path: &str,
    body: Option<&str>,
) -> Result<Value, Refusal> {
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    panel
        .answer(Ask {
            caller,
            method: if body.is_some() { "POST" } else { "GET" },
            path,
            query,
            body: body.unwrap_or_default(),
        })
        .map(|text| serde_json::from_str(&text).unwrap())
}

/// Runs a test with a page for one stack. The function it gets asks for a path, with a body to post.
fn with_page(
    name: &str,
    docker: &Arc<Docker>,
    test: impl FnOnce(&dyn Fn(&str, Option<&str>) -> Result<Value, Refusal>),
) {
    drop(std::fs::remove_dir_all(stack(name).folder));
    let panel = Panel::new(
        vec![(stack(name), Shared(docker.clone()))],
        launch(name, docker),
    );
    test(&|path, body| ask(&panel, path, body));
    drop(std::fs::remove_dir_all(stack(name).folder));
}

type Page<'a> = &'a dyn Fn(&str, Option<&str>) -> Result<Value, Refusal>;

/// Waits until the job is over or asks something.
fn job(page: Page) -> Value {
    let until = Instant::now() + Duration::from_secs(10);
    loop {
        let job = page("stacks/0/job?after=0", None).unwrap();
        if job["running"] == false || !job["question"].is_null() {
            return job;
        }
        assert!(Instant::now() < until, "the job does not end: {job}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn act(page: Page, order: &str) -> Value {
    page("stacks/0/act", Some(order)).unwrap();
    job(page)
}

#[test]
fn shows_the_stacks_and_one_look_serves_every_page() {
    let docker = Arc::<Docker>::default();
    with_page("look", &docker, |page| {
        let all = page("stacks", None).unwrap();
        assert_eq!(all[0]["name"], "shop");
        assert_eq!(all[0]["version"], "1.0");
        assert_eq!(all[0]["can_update"], true);
        assert_eq!(all[0]["can_restore"], false);
        let status = page("stacks/0/status", None).unwrap();
        assert_eq!(status["services"][0]["ports"], serde_json::json!([8080]));
        assert!(status["services"][1].get("ports").is_none());
        page("stacks/0/status", None).unwrap();
        assert_eq!(docker.looks.load(Ordering::Relaxed), 1);
        let usage = page("stacks/0/usage", None).unwrap();
        assert_eq!(usage[0]["cpu"], "0.07%");
        assert_eq!(usage[0]["memory"], "21MiB / 7.6GiB");
        assert_eq!(docker.did(), Vec::<String>::new());
    });
}

#[test]
fn a_log_is_in_order_and_without_secrets() {
    let docker = Arc::<Docker>::default();
    with_page("logs", &docker, |page| {
        let lines = page("stacks/0/logs?name=shop-app-1", None).unwrap();
        let texts: Vec<&str> = lines
            .as_array()
            .unwrap()
            .iter()
            .map(|line| line["text"].as_str().unwrap())
            .collect();
        assert_eq!(texts, ["first", "second", "key is [hidden]"]);
        for other in ["other-app-1", "--help", ""] {
            let refused = page(&format!("stacks/0/logs?name={other}"), None).unwrap_err();
            assert_eq!(refused.status, StatusCode::NOT_FOUND, "{other}");
        }
    });
}

#[test]
fn starts_stops_and_restarts_only_what_belongs_to_the_stack() {
    let docker = Arc::<Docker>::default();
    with_page("act", &docker, |page| {
        for order in [
            r#"{"do":"restart","name":"shop-app-1"}"#,
            r#"{"do":"stop","name":"shop-app-1"}"#,
            r#"{"do":"start","name":"shop-jobs-1"}"#,
            r#"{"do":"start","name":"mail"}"#,
            r#"{"do":"start_all"}"#,
            r#"{"do":"stop_all"}"#,
        ] {
            assert_eq!(act(page, order)["problem"], Value::Null, "{order}");
        }
        let did = docker.did();
        assert_eq!(
            did.get(..3).unwrap(),
            [
                "docker restart shop-app-1",
                "docker stop shop-app-1",
                "docker start shop-jobs-1"
            ]
        );
        assert!(did[3].ends_with("up -d mail"), "{}", did[3]);
        assert!(did[4].ends_with("up -d"), "{}", did[4]);
        assert!(did[5].ends_with(" stop"), "{}", did[5]);
        for order in [
            r#"{"do":"stop","name":"other-app-1"}"#,
            r#"{"do":"stop","name":"mail"}"#,
            r#"{"do":"start","name":"--help"}"#,
        ] {
            let ended = act(page, order);
            assert!(
                ended["problem"].as_str().unwrap().contains("has no"),
                "{ended}"
            );
        }
        assert_eq!(docker.did().len(), 6);
    });
}

#[test]
fn a_look_after_a_change_is_a_new_one() {
    let docker = Arc::<Docker>::default();
    with_page("fresh", &docker, |page| {
        page("stacks/0/status", None).unwrap();
        act(page, r#"{"do":"restart","name":"shop-app-1"}"#);
        page("stacks/0/status", None).unwrap();
        assert_eq!(docker.looks.load(Ordering::Relaxed), 2);
    });
}

#[test]
fn what_is_not_an_order_is_refused() {
    let docker = Arc::<Docker>::default();
    with_page("orders", &docker, |page| {
        for order in [
            "",
            "{}",
            r#"{"do":"delete","name":"shop-app-1"}"#,
            r#"{"do":"update","version":"1.0; rm -rf /"}"#,
            r#"{"do":"rollback","database":"drop"}"#,
            r#"{"do":"restart"}"#,
        ] {
            let refused = page("stacks/0/act", Some(order)).unwrap_err();
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{order}");
        }
        for path in [
            "",
            "stacks/1/status",
            "stacks/x/status",
            "stacks/0",
            "stacks/0/act",
            "stacks/0/job/1",
        ] {
            assert_eq!(
                page(path, None).unwrap_err().status,
                StatusCode::NOT_FOUND,
                "{path}"
            );
        }
    });
}

#[test]
fn a_failure_is_told_without_secrets() {
    let docker = Arc::<Docker>::default();
    docker.refuses.store(true, Ordering::Relaxed);
    with_page("refuses", &docker, |page| {
        let ended = act(page, r#"{"do":"restart","name":"shop-app-1"}"#);
        assert_eq!(
            ended["problem"],
            "Docker could not do it: no such thing as [hidden]"
        );
    });
}

#[test]
fn a_change_that_breaks_off_is_over_and_the_next_one_can_begin() {
    let docker = Arc::<Docker>::default();
    docker.panics.store(true, Ordering::Relaxed);
    with_page("panics", &docker, |page| {
        let ended = act(page, r#"{"do":"stop_all"}"#);
        assert!(ended["problem"].as_str().unwrap().contains("in the middle"));
        assert_eq!(ended["finished"], Value::Null);
        docker.panics.store(false, Ordering::Relaxed);
        assert_eq!(act(page, r#"{"do":"stop_all"}"#)["problem"], Value::Null);
        // Both are written down, the newest first.
        let all = page("stacks/0/jobs", None).unwrap();
        assert_eq!((&all[0]["id"], &all[1]["id"]), (&2.into(), &1.into()));
        assert_eq!(all[0]["finished"], 1_800_000_000);
        assert_eq!(all[1]["title"], "Stop everything");
        assert!(all[1]["problem"]
            .as_str()
            .unwrap()
            .contains("in the middle"));
        let old = page("stacks/0/job?id=1&after=0", None).unwrap();
        assert_eq!(old["lines"], serde_json::json!(["> docker compose stop"]));
        assert!(page("stacks/0/job?id=9", None).is_err());
    });
    assert_eq!(docker.did().len(), 1);
}

#[test]
fn a_page_that_comes_later_can_answer_the_question() {
    let docker = Arc::<Docker>::default();
    with_page("later", &docker, |page| {
        act(page, r#"{"do":"update","version":"1.1"}"#);
        let panel = Panel::new(
            vec![(stack("later"), Shared(docker.clone()))],
            Box::new(|_, _, _, _| panic!("nothing new begins")),
        );
        let later: Page = &|path, body| ask(&panel, path, body);
        assert_eq!(job(later)["question"]["number"], 1);
        let busy = later("stacks/0/act", Some(r#"{"do":"stop_all"}"#)).unwrap_err();
        assert_eq!(busy.status, StatusCode::CONFLICT);
        later(
            "stacks/0/reply",
            Some(r#"{"job":1,"question":1,"yes":false}"#),
        )
        .unwrap();
        assert_eq!(job(page)["problem"], "nothing was changed");
    });
}

#[test]
fn a_change_that_cannot_start_says_so_and_holds_nothing() {
    let docker = Arc::<Docker>::default();
    drop(std::fs::remove_dir_all(stack("launch").folder));
    let panel = Panel::new(
        vec![(stack("launch"), Shared(docker))],
        Box::new(|_, _, _, _| Err(std::io::ErrorKind::NotFound.into())),
    );
    for _ in 0..2 {
        let refused = ask(&panel, "stacks/0/act", Some(r#"{"do":"stop_all"}"#)).unwrap_err();
        assert_eq!(refused.status, StatusCode::SERVICE_UNAVAILABLE);
    }
    let job = ask(&panel, "stacks/0/job", None).unwrap();
    assert_eq!((&job["id"], &job["running"]), (&2.into(), &false.into()));
    drop(std::fs::remove_dir_all(stack("launch").folder));
}

#[test]
fn an_update_asks_first_and_only_the_right_answer_counts() {
    let docker = Arc::<Docker>::default();
    with_page("asks", &docker, |page| {
        let asked = act(page, r#"{"do":"update","version":"1.1"}"#);
        assert_eq!(asked["question"]["number"], 1, "{asked}");
        // One change at a time, also while it waits.
        let busy = page("stacks/0/act", Some(r#"{"do":"stop_all"}"#)).unwrap_err();
        assert_eq!(busy.status, StatusCode::CONFLICT);
        for old in [
            r#"{"job":0,"question":1,"yes":true}"#,
            r#"{"job":1,"question":2,"yes":true}"#,
        ] {
            assert!(page("stacks/0/reply", Some(old)).is_err(), "{old}");
        }
        page(
            "stacks/0/reply",
            Some(r#"{"job":1,"question":1,"yes":false}"#),
        )
        .unwrap();
        let ended = job(page);
        assert_eq!(ended["problem"], "nothing was changed");
        assert_eq!(docker.did(), Vec::<String>::new());
    });
}

#[test]
fn nothing_starts_by_hand_while_an_update_is_unfinished() {
    let docker = Arc::<Docker>::default();
    docker.history.lock().unwrap().push_str(
        r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"before":null}
{"event":"database_touched","time":110}
{"event":"finished","time":120,"ending":"failed","message":"no"}
"#,
    );
    with_page("unfinished", &docker, |page| {
        for order in [
            r#"{"do":"start_all"}"#,
            r#"{"do":"start","name":"shop-jobs-1"}"#,
            r#"{"do":"restart","name":"shop-app-1"}"#,
        ] {
            let ended = act(page, order);
            assert!(
                ended["problem"]
                    .as_str()
                    .unwrap()
                    .contains("finish the update"),
                "{ended}"
            );
        }
        assert_eq!(docker.did(), Vec::<String>::new());
        // Stopping is always safe.
        assert_eq!(act(page, r#"{"do":"stop_all"}"#)["problem"], Value::Null);
    });
}

#[test]
fn a_page_gets_only_the_lines_it_does_not_have() {
    let docker = Arc::<Docker>::default();
    with_page("lines", &docker, |page| {
        let ended = act(page, r#"{"do":"stop_all"}"#);
        assert_eq!(ended["lines"], serde_json::json!(["> docker compose stop"]));
        let next = ended["next"].as_u64().unwrap();
        let rest = page(&format!("stacks/0/job?after={next}"), None).unwrap();
        assert_eq!(rest["lines"], serde_json::json!([]));
        assert!(page("stacks/0/job?after=99", None).is_ok());
    });
}

fn viewer() -> Caller {
    Caller::new(
        Asker::Person {
            id: 9,
            name: "vera".to_owned(),
        },
        Role::Viewer,
    )
}

fn key_of(id: i64) -> Caller {
    Caller::new(
        Asker::Key {
            id,
            name: "ci".to_owned(),
            person_id: 1,
            person: "olga".to_owned(),
        },
        Role::Operator,
    )
}

#[test]
fn a_viewer_gets_no_text_of_programs() {
    // What the failing step and Docker print.
    const MARKER: &str = "working with";
    let docker = Arc::<Docker>::default();
    drop(std::fs::remove_dir_all(stack("viewer").folder));
    let panel = Panel::new(
        vec![(stack("viewer"), Shared(docker.clone()))],
        launch("viewer", &docker),
    );
    let page: Page = &|path, body| ask(&panel, path, body);
    act(page, r#"{"do":"update","version":"1.1"}"#);
    page(
        "stacks/0/reply",
        Some(r#"{"job":1,"question":1,"yes":true}"#),
    )
    .unwrap();
    // The step shows its line, fails, and the history keeps why.
    let until = Instant::now() + Duration::from_secs(10);
    while page("stacks/0/job", None).unwrap()["running"] == true {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(page("stacks/0/job", None)
        .unwrap()
        .to_string()
        .contains(MARKER));
    let secret_of = |caller: &Caller, path: &str| {
        ask_as(caller, &panel, path, None)
            .map_or_else(|refusal| refusal.message, |value| value.to_string())
    };
    let history = secret_of(&web(), "stacks/0/history");
    let why = serde_json::from_str::<Value>(&history).unwrap()["attempts"][0]["message"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(why, "");
    for path in [
        "stacks",
        "problems",
        "stacks/0/status",
        "stacks/0/history",
        "stacks/0/jobs",
        "stacks/0/job",
    ] {
        let seen = secret_of(&viewer(), path);
        assert!(!seen.contains(MARKER), "{path}: {seen}");
        assert!(!seen.contains(&why), "{path}: {seen}");
    }
    let seen = secret_of(&viewer(), "stacks/0/history");
    assert!(seen.contains("an operator can read why"), "{seen}");
    assert!(seen.contains("\"ending\":"), "how it ended stays: {seen}");
    // An error on this side can hold what Docker said.
    docker.refuses.store(true, Ordering::Relaxed);
    assert!(!secret_of(&viewer(), "stacks/0/usage").contains("topsecret1"));
    // Somebody else who may read it still does, also right after a viewer looked.
    assert!(secret_of(&web(), "stacks/0/history").contains(&why));
    drop(std::fs::remove_dir_all(stack("viewer").folder));
}

#[test]
fn every_change_says_who_asked_and_who_answered() {
    let docker = Arc::<Docker>::default();
    drop(std::fs::remove_dir_all(stack("who").folder));
    let panel = Panel::new(
        vec![(stack("who"), Shared(docker.clone()))],
        launch("who", &docker),
    );
    let page: Page = &|path, body| ask(&panel, path, body);
    let act_as = |caller: &Caller, order: &str| {
        ask_as(caller, &panel, "stacks/0/act", Some(order)).unwrap();
        job(page)
    };
    let asked = act_as(&key_of(4), r#"{"do":"update","version":"1.1"}"#);
    assert_eq!(asked["by"]["kind"], "key");
    let answer = r#"{"job":1,"question":1,"yes":true}"#;
    // Another key of the same person may not answer; a person may.
    let refused = ask_as(&key_of(5), &panel, "stacks/0/reply", Some(answer)).unwrap_err();
    assert_eq!(refused.status, StatusCode::FORBIDDEN);
    let person = Caller::new(
        Asker::Person {
            id: 2,
            name: "piet".to_owned(),
        },
        Role::Operator,
    );
    ask_as(&person, &panel, "stacks/0/reply", Some(answer)).unwrap();
    let until = Instant::now() + Duration::from_secs(10);
    let ended = loop {
        let ended = page("stacks/0/job", None).unwrap();
        if ended["running"] == false {
            break ended;
        }
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(5));
    };
    assert_eq!(ended["answered_by"][0]["name"], "piet");
    let history = page("stacks/0/history", None).unwrap();
    assert_eq!(history["attempts"][0]["by"]["id"], 4);
    drop(std::fs::remove_dir_all(stack("who").folder));
}

#[test]
fn what_an_older_orcargo_wrote_still_reads() {
    let docker = Arc::<Docker>::default();
    docker.history.lock().unwrap().push_str(
        r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"before":null}"#,
    );
    with_page("old", &docker, |page| {
        let folder = stack("old").folder.join(".orcargo/dev/jobs");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(
            folder.join("1.jsonl"),
            "{\"event\":\"started\",\"time\":1,\"title\":\"Go back\"}\n\
             {\"event\":\"asked\",\"number\":1,\"text\":\"Go on?\"}\n\
             {\"event\":\"answered\"}\n\
             {\"event\":\"ended\",\"time\":2,\"problem\":null}\n",
        )
        .unwrap();
        let old = page("stacks/0/job?id=1", None).unwrap();
        assert_eq!(
            (&old["title"], &old["finished"]),
            (&"Go back".into(), &2.into())
        );
        assert!(old.get("by").is_none());
        let history = page("stacks/0/history", None).unwrap();
        assert!(history["attempts"][0].get("by").is_none());
    });
}
