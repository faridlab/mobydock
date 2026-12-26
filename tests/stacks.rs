//! `orcargo stacks`, on real folders with real rights, through the program itself.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::fs::Permissions;
use std::io::{BufRead as _, BufReader};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use orcargo::apps::{self, Name, Source};
use orcargo::machine::Local;
use orcargo::people::Moment;
use orcargo::store::Store;
use serde_json::Value;

const SETTINGS: &str = "
version: 1
name: NAME
environments:
  dev: {compose_file: compose.yaml}
  production: {compose_file: compose.yaml}
";

fn allow(path: &Path, mode: u32) {
    std::fs::set_permissions(path, Permissions::from_mode(mode)).unwrap();
}

/// The folders of one test. They are made where the build puts its files, because a settings file
/// under a shared folder such as `/tmp` is refused; the folders above the build must be writable by
/// their owner only, as those of a stack must be.
struct Machine(PathBuf);

impl Machine {
    fn new(name: &str) -> Self {
        let top = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("stacks-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&top).unwrap();
        allow(Path::new(env!("CARGO_TARGET_TMPDIR")), 0o755);
        allow(&top, 0o755);
        Self(top.canonicalize().unwrap())
    }

    fn stack(&self, folder: &str, name: &str) -> PathBuf {
        let folder = self.0.join(folder);
        std::fs::create_dir_all(&folder).unwrap();
        allow(&folder, 0o755);
        let file = folder.join("orcargo.yaml");
        std::fs::write(&file, SETTINGS.replace("NAME", name)).unwrap();
        allow(&file, 0o644);
        folder
    }

    fn orcargo(&self, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_orcargo"));
        command
            .args(args)
            .current_dir(&self.0)
            .env("ORCARGO_DATA", self.0.join("data"))
            .env("HOME", self.0.join("home"));
        command
    }

    /// The exit code, and what was said.
    fn run(&self, args: &[&str]) -> (i32, String) {
        let output = self.orcargo(args).output().unwrap();
        let text = [output.stdout, output.stderr].concat();
        (
            output.status.code().unwrap(),
            String::from_utf8(text).unwrap(),
        )
    }

    fn list(&self) -> (i32, Vec<Value>) {
        let (code, text) = self.run(&["stacks", "--json"]);
        let mut value: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(value["format"], 1);
        let Value::Array(stacks) = value["stacks"].take() else {
            panic!("{text}")
        };
        (code, stacks)
    }
}

impl Drop for Machine {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn a_managed_app_has_ordinary_private_files_and_is_in_the_stack_list() {
    let machine = Machine::new("managed");
    let root = machine.0.join("data");
    let mut store = Store::create(&root).unwrap();
    let local = Local::new(machine.0.clone());
    let compose = "services: {web: {image: alpine, env_file: .env}}\n";
    let secret = "a-setting-that-must-not-be-in-the-database";
    let env = format!("APP_SECRET={secret}\n");
    let app = apps::make(
        &mut store,
        &local,
        Name::parse("Example".into()).unwrap(),
        Source { compose, env: &env },
        None,
        Moment(42),
    )
    .unwrap();
    assert!(app.stack.is_some());
    assert_eq!(
        std::fs::read_to_string(app.folder.join("compose.yaml")).unwrap(),
        compose
    );
    let dotenv = app.folder.join(".env");
    assert_eq!(std::fs::read_to_string(&dotenv).unwrap(), env);
    assert_eq!(
        std::fs::metadata(dotenv).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert_eq!(
        std::fs::metadata(&app.folder).unwrap().permissions().mode() & 0o777,
        0o700
    );
    for file in ["orcargo.db", "orcargo.db-wal"] {
        let bytes = std::fs::read(root.join(file)).unwrap();
        assert!(!bytes
            .windows(secret.len())
            .any(|part| part == secret.as_bytes()));
    }
    let (code, list) = machine.list();
    assert_eq!(code, 0);
    assert_eq!(list[0]["name"], "Example");
    assert_eq!(list[0]["managed"], true);
    assert_eq!(list[0]["state"], "ok");
}

#[test]
fn stacks_are_added_listed_and_removed() {
    let machine = Machine::new("list");
    let shop = machine.stack("shop", "shop");
    machine.stack("blog", "blog");

    let (code, text) = machine.run(&["stacks"]);
    assert_eq!(code, 0, "{text}");
    assert!(text.contains("No stacks"), "{text}");
    assert!(!machine.0.join("data").exists(), "looking makes nothing");

    let (code, text) = machine.run(&["stacks", "add", "shop"]);
    assert_eq!(code, 2, "two environments and none named: {text}");
    assert!(text.contains("dev, production"), "{text}");
    let (code, text) = machine.run(&["stacks", "add", "shop:production"]);
    assert_eq!(code, 0, "{text}");
    assert!(text.contains("number 1: shop production"), "{text}");
    for again in ["shop:production", "./blog/../shop:production"] {
        let (code, text) = machine.run(&["stacks", "add", again]);
        assert_eq!(code, 2, "{text}");
        assert!(text.contains("number 1 in the list already"), "{text}");
    }
    assert_eq!(machine.run(&["stacks", "add", "shop:dev"]).0, 0);
    assert_eq!(machine.run(&["stacks", "add", "blog:dev"]).0, 0);

    let (code, stacks) = machine.list();
    assert_eq!(code, 0);
    assert_eq!(stacks.len(), 3);
    assert_eq!(stacks[0]["number"], 1);
    assert_eq!(stacks[0]["state"], "ok");
    assert_eq!(stacks[0]["folder"], shop.to_str().unwrap());

    let (code, text) = machine.run(&["stacks", "remove", "shop"]);
    assert_eq!(code, 2, "{text}");
    assert!(text.contains("numbers 1, 2"), "{text}");
    let (code, text) = machine.run(&["stacks", "remove", "blog"]);
    assert_eq!(code, 0, "{text}");
    assert!(text.contains("Nothing of the stack was touched"), "{text}");
    assert!(machine.0.join("blog/orcargo.yaml").exists());
    assert_eq!(machine.run(&["stacks", "remove", "blog"]).0, 2);

    // The last number is not given again.
    let (code, text) = machine.run(&["stacks", "add", "blog:dev"]);
    assert_eq!(code, 0, "{text}");
    assert!(text.contains("number 4:"), "{text}");
}

#[test]
fn a_stack_that_cannot_be_used_is_shown_and_not_dropped() {
    let machine = Machine::new("broken");
    for name in ["moved", "bare", "typo", "open", "fine"] {
        machine.stack(name, name);
        let (code, text) = machine.run(&["stacks", "add", &format!("{name}:dev")]);
        assert_eq!(code, 0, "{text}");
    }
    std::fs::rename(machine.0.join("moved"), machine.0.join("elsewhere")).unwrap();
    std::fs::remove_file(machine.0.join("bare/orcargo.yaml")).unwrap();
    std::fs::write(machine.0.join("typo/orcargo.yaml"), "version: [").unwrap();
    allow(&machine.0.join("open"), 0o775);

    let (code, stacks) = machine.list();
    assert_eq!(code, 1);
    let states: Vec<_> = stacks.iter().map(|stack| &stack["state"]).collect();
    assert_eq!(
        states,
        [
            "folder_gone",
            "settings_gone",
            "unreadable",
            "refused",
            "ok"
        ]
    );
    assert_eq!(stacks[0]["name"], "moved");
    let (code, text) = machine.run(&["stacks"]);
    assert_eq!(code, 1, "{text}");
    assert!(text.contains("the folder is not there"), "{text}");
    assert!(text.contains("chmod go-w"), "{text}");
    // It can still be taken off the list.
    assert_eq!(machine.run(&["stacks", "remove", "moved"]).0, 0);
}

#[test]
fn a_settings_file_that_is_not_valid_is_explained_once() {
    let machine = Machine::new("invalid");
    let folder = machine.stack("shop", "shop");
    std::fs::write(folder.join("orcargo.yaml"), "version: 1\nproject: shop\n").unwrap();
    let (code, text) = machine.run(&["stacks", "add", "shop"]);
    assert_ne!(code, 0);
    assert!(text.contains("is not valid"), "{text}");
    assert_eq!(text.matches("--> ").count(), 1, "{text}");
}

#[test]
fn a_settings_file_that_others_can_write_is_not_added() {
    let machine = Machine::new("trust");
    let folder = machine.stack("shop", "shop");
    for (path, good) in [
        (folder.join("orcargo.yaml"), 0o644),
        (folder.clone(), 0o755),
        (machine.0.clone(), 0o755),
    ] {
        allow(&path, good | 0o020);
        let (code, text) = machine.run(&["stacks", "add", "shop:dev"]);
        assert_eq!(code, 2, "{text}");
        assert!(text.contains("chmod go-w"), "{text}");
        allow(&path, good);
    }
    allow(&folder, 0o1777);
    let (code, text) = machine.run(&["stacks", "add", "shop:dev"]);
    assert_eq!(code, 2, "{text}");
    assert!(text.contains("others write in too"), "{text}");
    assert_eq!(machine.list().1.len(), 0);
}

#[test]
fn the_page_shows_the_list_where_there_is_no_settings_file() {
    let machine = Machine::new("page");
    std::fs::create_dir_all(machine.0.join("home/.config/orcargo")).unwrap();
    let (code, text) = machine.run(&["web", "--port", "0"]);
    assert_eq!(code, 2, "an empty list is as before: {text}");
    assert!(text.contains("no orcargo.yaml"), "{text}");
    assert!(!machine.0.join("data").exists());

    for name in ["gone", "shop"] {
        machine.stack(name, name);
        assert_eq!(machine.run(&["stacks", "add", &format!("{name}:dev")]).0, 0);
    }
    std::fs::remove_dir_all(machine.0.join("gone")).unwrap();
    let mut page = machine
        .orcargo(&["web", "--port", "0"])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut shown = String::new();
    let mut lines = BufReader::new(page.stdout.take().unwrap());
    // The last line before it waits for requests says where it listens.
    while !shown.contains("http://127.0.0.1:") {
        assert_ne!(lines.read_line(&mut shown).unwrap(), 0, "{shown}");
    }
    page.kill().unwrap();
    page.wait().unwrap();
    // One that cannot be read is named with why, and the page shows it too.
    assert!(shown.contains("shop  dev"), "{shown}");
    assert!(shown.contains("gone  dev"), "{shown}");
    assert!(shown.contains("FAIL  the folder is not there"), "{shown}");
}

#[test]
fn what_a_terminal_does_to_the_list_is_in_the_activity_by_the_user_of_the_system() {
    use orcargo::asker::{Asker, Role};
    use orcargo::store::{Store, What};

    let machine = Machine::new("activity");
    let folder = machine.stack("shop", "shop");
    let shop = format!("{}:dev", folder.display());
    assert_eq!(machine.run(&["stacks", "add", &shop]).0, 0);
    assert_eq!(machine.run(&["stacks", "remove", "shop"]).0, 0);
    let store = Store::create(&machine.0.join("data")).unwrap();
    let entries = store.activity(Role::Viewer, None, 10).unwrap();
    let what: Vec<_> = entries.iter().map(|entry| entry.what).collect();
    assert_eq!(what, [What::StackRemoved, What::StackAdded]);
    for entry in &entries {
        let by = entry.by.as_ref();
        assert!(matches!(by, Some(Asker::Terminal { .. })), "{by:?}");
        assert_eq!(entry.about, "1: shop dev");
        assert!(entry.at.0 > 1_700_000_000);
    }
}
