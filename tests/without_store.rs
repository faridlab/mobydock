//! Looking at a stack and changing it never needs the data folder. The program itself runs here,
//! against a `docker` that is a small script, with a data folder that is missing or broken.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::fs::Permissions;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Says that the app runs and is healthy, and writes down what it was given.
const DOCKER: &str = r#"#!/bin/sh
echo "docker ${ORCARGO_SECRET-none}" >>"$SEEN"
case "$*" in
  *"ps -a"*)
    image=$(sed -n 's/^IMAGE=//p' .env)
    echo "{\"Name\":\"app\",\"Service\":\"app\",\"Image\":\"$image\",\"State\":\"running\",\"Health\":\"healthy\"}" ;;
  *"config --format"*) echo '{"name":"shop","services":{"app":{}}}' ;;
  info*|*" info "*) echo '{"ServerVersion":"27","MemTotal":1,"DockerRootDir":"/"}' ;;
esac
"#;

const SETTINGS: &str = r#"
version: 1
name: shop
environments:
  production:
    compose_file: compose.yaml
    env_file: .env
    version_setting: IMAGE
    confirm: false
    update:
      before_migrate: ['echo "step ${ORCARGO_SECRET-none}" >>"$SEEN"']
      after_migrate: ['true']
"#;

struct Server(PathBuf);

impl Server {
    fn new(name: &str) -> Self {
        let top =
            std::env::temp_dir().join(format!("orcargo-without-{}-{name}", std::process::id()));
        for folder in ["shop", "bin"] {
            std::fs::create_dir_all(top.join(folder)).unwrap();
        }
        std::fs::write(top.join("shop/orcargo.yaml"), SETTINGS).unwrap();
        std::fs::write(top.join("shop/compose.yaml"), "services: {}\n").unwrap();
        std::fs::write(top.join("shop/.env"), "IMAGE=shop:1.0\n").unwrap();
        let docker = top.join("bin/docker");
        std::fs::write(&docker, DOCKER).unwrap();
        std::fs::set_permissions(&docker, Permissions::from_mode(0o755)).unwrap();
        Self(top)
    }

    fn run(&self, data: &Path, args: &[&str]) -> (i32, String) {
        let path = std::env::var("PATH").unwrap();
        let output = Command::new(env!("CARGO_BIN_EXE_orcargo"))
            .args(args)
            .current_dir(self.0.join("shop"))
            .env("PATH", format!("{}:{path}", self.0.join("bin").display()))
            .env("SEEN", self.0.join("seen"))
            .env("HOME", self.0.join("home"))
            .env("ORCARGO_DATA", data)
            .env("ORCARGO_SECRET", "a-passphrase-for-nobody-else")
            .output()
            .unwrap();
        let text = [output.stdout, output.stderr].concat();
        (
            output.status.code().unwrap(),
            String::from_utf8(text).unwrap(),
        )
    }

    /// Updates, goes back, and looks.
    fn works(&self, data: &Path) {
        for args in [
            ["update", "1.1", "--yes"].as_slice(),
            &["rollback", "--database", "keep", "--yes"],
            &["status"],
            &["history"],
        ] {
            let (code, text) = self.run(data, args);
            assert_eq!(code, 0, "{args:?}: {text}");
        }
        let env = std::fs::read_to_string(self.0.join("shop/.env")).unwrap();
        assert_eq!(env, "IMAGE=shop:1.0\n");
        // No program that was started got the passphrase.
        let seen = std::fs::read_to_string(self.0.join("seen")).unwrap();
        assert!(
            seen.contains("step none") && seen.contains("docker none"),
            "{seen}"
        );
        assert!(!seen.contains("passphrase"), "{seen}");
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn an_update_and_a_rollback_work_without_the_data_folder() {
    let server = Server::new("missing");
    let data = server.0.join("data");
    server.works(&data);
    assert!(!data.exists(), "nothing made it");
}

#[test]
fn an_update_and_a_rollback_work_with_a_broken_data_folder() {
    let server = Server::new("broken");
    let data = server.0.join("data");
    std::fs::create_dir(&data).unwrap();
    let database = data.join("orcargo.db");
    let garbage = "not a database".repeat(100);
    std::fs::write(&database, &garbage).unwrap();
    // Others can read it too: everything that opens the store would refuse.
    server.works(&data);
    assert_eq!(std::fs::read_to_string(&database).unwrap(), garbage);
    let (code, text) = server.run(&data, &["stacks"]);
    assert_eq!(code, 2, "the list itself needs it: {text}");
    assert!(text.contains("chmod"), "{text}");
}
