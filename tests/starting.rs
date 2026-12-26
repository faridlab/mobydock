//! `init` against a folder that is only written down here.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use orcargo::config;
use orcargo::init::{self, InitError};
use orcargo::machine::{Machine, Output, RunError};

const FOLDER: &str = "/srv/shop";
const PROJECT: &str = r#"{"name":"secretname","services":{
    "app":{"ports":[{"published":"18080"}],"environment":{"PASSWORD":"topsecret"}},
    "db":{}}}"#;

struct Folder {
    files: RefCell<BTreeMap<PathBuf, String>>,
    /// Compose files that Compose refuses, with its message.
    refuses: Vec<(&'static str, &'static str)>,
    commands: RefCell<Vec<String>>,
}

impl Folder {
    fn with(names: &[&str]) -> Self {
        let files = names
            .iter()
            .map(|name| {
                let text = if name.starts_with(".env") {
                    "PASSWORD=topsecret\nSTACK=secretname\nPORT=18080\n"
                } else {
                    ""
                };
                (Path::new(FOLDER).join(name), text.to_owned())
            })
            .collect();
        Self {
            files: RefCell::new(files),
            refuses: Vec::new(),
            commands: RefCell::new(Vec::new()),
        }
    }

    fn settings(&self) -> Option<String> {
        self.files
            .borrow()
            .get(&Path::new(FOLDER).join("orcargo.yaml"))
            .cloned()
    }

    fn run_init(&self) -> Result<init::Written, InitError> {
        init::run(Path::new(FOLDER), self)
    }
}

impl Machine for Folder {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        let line = format!("{program} {}", args.join(" "));
        assert!(line.contains(" config --format json"), "{line}");
        self.commands.borrow_mut().push(line.clone());
        let refused = self
            .refuses
            .iter()
            .find(|(file, _)| line.contains(&format!("{FOLDER}/{file} ")));
        Ok(match refused {
            Some((_, message)) => Output {
                success: false,
                stdout: String::new(),
                stderr: (*message).to_owned(),
            },
            None => Output {
                success: true,
                stdout: PROJECT.to_owned(),
                stderr: String::new(),
            },
        })
    }
    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!("init sends nothing")
    }
    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!("init runs no step")
    }
    fn read(&self, path: &Path) -> std::io::Result<String> {
        self.files
            .borrow()
            .get(path)
            .cloned()
            .ok_or_else(|| ErrorKind::NotFound.into())
    }
    fn replace(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("init never writes over a file")
    }
    fn create(&self, path: &Path, text: &str) -> std::io::Result<()> {
        let mut files = self.files.borrow_mut();
        if files.contains_key(path) {
            return Err(ErrorKind::AlreadyExists.into());
        }
        files.insert(path.to_owned(), text.to_owned());
        Ok(())
    }
    fn list(&self, folder: &Path) -> std::io::Result<Vec<String>> {
        Ok(self
            .files
            .borrow()
            .keys()
            .filter(|path| path.parent() == Some(folder))
            .filter_map(|path| Some(path.file_name()?.to_str()?.to_owned()))
            .collect())
    }
    fn append(&self, _: &Path, _: &str) -> std::io::Result<()> {
        unreachable!("init writes one file")
    }
    fn has_variable(&self, _: &str) -> bool {
        false
    }
    fn locked(&self, _: &Path) -> bool {
        false
    }
    fn wait(&self, _: Duration) {}
    fn exists(&self, path: &Path) -> bool {
        self.files.borrow().contains_key(path)
    }
    fn port_in_use(&self, _: &str, _: u16) -> bool {
        false
    }
    fn now(&self) -> u64 {
        0
    }
}

fn accepted(text: &str) -> config::Config {
    let settings = config::parse(text, Path::new("/srv/shop/orcargo.yaml")).unwrap();
    for (name, environment) in settings.environments() {
        environment.verify(name).unwrap();
    }
    settings
}

/// The file with every example turned into a setting.
fn uncommented(text: &str) -> String {
    text.lines()
        .map(|line| {
            let words = line.trim_start();
            let indent = &line[..line.len() - words.len()];
            match words.strip_prefix("# ") {
                Some(rest) => format!("{indent}{rest}\n"),
                None => format!("{line}\n"),
            }
        })
        .collect()
}

#[test]
fn writes_a_file_that_orcargo_accepts_and_copies_no_value() {
    let folder = Folder::with(&["compose.yaml", ".env", ".env.example"]);
    let written = folder.run_init().unwrap();
    let text = folder.settings().unwrap();
    let settings = accepted(&text);
    assert_eq!(settings.name, "shop");
    let (name, environment) = settings.environments().next().unwrap();
    assert_eq!(name, "default");
    assert_eq!(environment.compose_file, Path::new("compose.yaml"));
    assert_eq!(environment.env_file.as_deref(), Some(Path::new(".env")));
    assert_eq!(
        environment.check.settings_example.as_deref(),
        Some(Path::new(".env.example"))
    );
    assert!(environment.update.is_none() && environment.backup.is_none());
    assert!(text.contains("## Services: app, db"), "{text}");
    assert!(text.contains("## These open a port: app"), "{text}");
    for secret in ["topsecret", "secretname", "18080"] {
        assert!(!text.contains(secret), "{text}");
        assert!(!written.text().contains(secret), "{}", written.text());
    }
}

#[test]
fn the_examples_are_settings_once_the_marks_are_gone() {
    for names in [
        &["compose.yaml"][..],
        &["compose.yaml", ".env"],
        &["compose.yaml", ".env.example"],
    ] {
        let folder = Folder::with(names);
        folder.run_init().unwrap();
        let text = uncommented(&folder.settings().unwrap());
        let settings = accepted(&text);
        let (_, environment) = settings.environments().next().unwrap();
        assert!(environment.update.is_some(), "{text}");
        assert!(environment.watch.is_some(), "{text}");
        assert_eq!(environment.routes.len(), 1, "{text}");
        assert!(environment.check.min_memory.is_some(), "{text}");
    }
}

#[test]
fn every_compose_file_is_an_environment_of_its_own() {
    let folder = Folder::with(&[
        "docker-compose.yml",
        "compose.yaml",
        "compose.override.yaml",
        "compose.dev.yaml",
        "docker-compose.true.yml",
        "compose.prod.yaml",
        ".env.dev",
        "notes.yaml",
    ]);
    let mut folder = folder;
    folder.refuses = vec![("compose.prod.yaml", "service app has no image topsecret")];
    let written = folder.run_init().unwrap();
    let settings = accepted(&folder.settings().unwrap());
    let names: Vec<_> = settings
        .environments()
        .map(|(name, e)| (name, e.compose_file.clone(), e.env_file.clone()))
        .collect();
    assert_eq!(
        names,
        [
            ("default", "compose.yaml".into(), None),
            ("dev", "compose.dev.yaml".into(), Some(".env.dev".into())),
            ("true", "docker-compose.true.yml".into(), None),
        ]
    );
    let told = written.text();
    assert!(
        told.contains("left out docker-compose.yml: compose.yaml"),
        "{told}"
    );
    assert!(
        told.contains("left out compose.prod.yaml: service app"),
        "{told}"
    );
    assert!(told.contains("--env <name>"), "{told}");
    let commands = folder.commands.borrow().join("\n");
    assert!(
        commands.contains("-f /srv/shop/compose.override.yaml"),
        "{commands}"
    );
    assert!(
        commands.contains("--env-file /srv/shop/.env.dev"),
        "{commands}"
    );
}

#[test]
fn an_env_file_that_is_not_there_yet_is_named_and_said() {
    let folder = Folder::with(&["compose.yaml", ".env.sample"]);
    let written = folder.run_init().unwrap();
    assert!(
        written.text().contains("not there yet"),
        "{}",
        written.text()
    );
    assert!(!folder.commands.borrow()[0].contains("--env-file"));
    accepted(&folder.settings().unwrap());
}

#[test]
fn a_settings_file_is_never_written_over() {
    for existing in ["orcargo.yaml", "deployment/orcargo.yaml"] {
        let folder = Folder::with(&["compose.yaml", existing]);
        let error = folder.run_init().unwrap_err();
        assert!(matches!(error, InitError::Exists(_)), "{error}");
        assert_eq!(folder.read(&Path::new(FOLDER).join(existing)).unwrap(), "");
        assert!(folder.commands.borrow().is_empty());
    }
}

#[test]
fn nothing_is_written_without_an_answer_and_no_value_is_shown() {
    let none = Folder::with(&["notes.yaml", "compose.override.yaml"]);
    let error = none.run_init().unwrap_err();
    assert!(matches!(error, InitError::NoComposeFile(_)), "{error}");

    let mut refused = Folder::with(&["compose.yaml", ".env"]);
    refused.refuses = vec![("compose.yaml", "invalid port topsecret")];
    let error = refused.run_init().unwrap_err().to_string();
    assert!(
        error.contains("compose.yaml: invalid port [hidden]"),
        "{error}"
    );
    assert!(refused.settings().is_none());
}
