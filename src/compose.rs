//! What Docker Compose tells about a stack.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::config::Stack;
use crate::machine::{Machine, Output};

const LIMIT: Duration = Duration::from_secs(30);
/// Starting can fetch or build images first.
const START_LIMIT: Duration = Duration::from_mins(10);
/// Docker gives a program ten seconds to stop by itself; a stack may ask for more.
const STOP_LIMIT: Duration = Duration::from_mins(5);

/// One container, as `docker compose ps` describes it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Container {
    /// Its own name.
    pub name: String,
    /// Its service in the Compose file.
    pub service: String,
    /// The image it runs.
    #[serde(default)]
    pub image: String,
    /// `running`, `exited`, `restarting` and so on.
    pub state: String,
    /// `healthy`, `unhealthy`, `starting`, or empty without a health check.
    #[serde(default)]
    pub health: String,
    /// The exit code when it stopped.
    #[serde(default)]
    pub exit_code: i64,
    /// Docker's sentence about it, such as `Up 3 days (healthy)`.
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    publishers: Option<Vec<Publisher>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Publisher {
    #[serde(default)]
    published_port: u32,
}

impl Container {
    /// Whether it holds this port of the machine.
    #[must_use]
    pub fn publishes(&self, port: u16) -> bool {
        self.publishers
            .iter()
            .flatten()
            .any(|publisher| publisher.published_port == u32::from(port))
    }

    /// The ports of the machine it holds.
    #[must_use]
    pub fn ports(&self) -> BTreeSet<u16> {
        self.publishers
            .iter()
            .flatten()
            .filter_map(|publisher| u16::try_from(publisher.published_port).ok())
            .filter(|port| *port != 0)
            .collect()
    }

    /// The version part of the image: `1.4.0` of `registry:5000/shop:1.4.0@sha256:…`.
    #[must_use]
    pub fn version(&self) -> &str {
        let image = self.image.split('@').next().unwrap_or(&self.image);
        let name = image.rsplit('/').next().unwrap_or(image);
        name.split_once(':')
            .map_or("latest", |(_, version)| version)
    }
}

/// The volumes that belong to a project, also when nothing runs.
///
/// # Errors
/// Why Docker did not say.
pub fn volumes(machine: &dyn Machine, project: &str) -> Result<Vec<String>, String> {
    let filter = format!("label=com.docker.compose.project={project}");
    let output = machine
        .run(
            "docker",
            &["volume", "ls", "-q", "--filter", &filter],
            LIMIT,
        )
        .map_err(|error| error.to_string())?;
    if output.success {
        Ok(output.stdout.lines().map(ToOwned::to_owned).collect())
    } else {
        Err(output.stderr)
    }
}

/// How often Docker restarted each container since it was made. A container that is gone by now is
/// left out.
#[must_use]
pub fn restarts(machine: &dyn Machine, containers: &[&str]) -> Vec<(String, u64)> {
    if containers.is_empty() {
        return Vec::new();
    }
    let mut args = vec!["inspect", "--format", "{{.RestartCount}} {{.Name}}"];
    args.extend(containers);
    let Ok(output) = machine.run("docker", &args, LIMIT) else {
        return Vec::new();
    };
    output
        .stdout
        .lines()
        .filter_map(|line| {
            let (count, name) = line.split_once(' ')?;
            let name = name.strip_prefix('/').unwrap_or(name);
            Some((name.to_owned(), count.parse().ok()?))
        })
        .collect()
}

/// The Compose file after its settings are filled in. Only the parts used here are read, so the
/// values of the settings are dropped at once.
#[derive(Debug, Deserialize)]
pub struct Project {
    /// The name that Compose gives to everything of the stack.
    #[serde(default)]
    pub name: String,
    /// The services that take part, without those of a profile that is off.
    #[serde(default)]
    pub services: BTreeMap<String, ServiceSpec>,
    /// The networks, by their names in the file.
    #[serde(default)]
    pub networks: BTreeMap<String, NetworkSpec>,
}

/// One network of the Compose file.
#[derive(Debug, Default, Deserialize)]
pub struct NetworkSpec {
    /// The name Docker has for it.
    #[serde(default)]
    pub name: String,
}

/// One service of the Compose file.
#[derive(Debug, Default, Deserialize)]
pub struct ServiceSpec {
    /// The ports it opens on the machine.
    #[serde(default)]
    pub ports: Vec<Port>,
    #[serde(default)]
    depends_on: BTreeMap<String, Dependency>,
    /// `host`, `bridge`, `service:<name>` and so on; empty when the service has networks of the file.
    #[serde(default)]
    pub network_mode: String,
    /// Its networks, by their names in the file.
    #[serde(default)]
    pub networks: BTreeMap<String, serde_json::Value>,
    /// The ports of its containers that the file names without opening them.
    #[serde(default)]
    pub expose: Vec<String>,
}

/// A port a service opens on the machine.
#[derive(Debug, Deserialize)]
pub struct Port {
    /// The port inside the container.
    #[serde(default)]
    pub target: Option<u16>,
    /// The port, or a range such as `8000-8010`. Absent when Docker picks one.
    pub published: Option<String>,
    /// The address it listens on; every address when absent.
    pub host_ip: Option<String>,
    /// `tcp` or `udp`.
    #[serde(default)]
    pub protocol: String,
}

#[derive(Debug, Deserialize)]
struct Dependency {
    #[serde(default)]
    condition: String,
}

impl Project {
    /// Services others wait for until they have finished: they are meant to stop.
    #[must_use]
    pub fn finishing(&self) -> BTreeSet<&str> {
        self.services
            .values()
            .flat_map(|service| &service.depends_on)
            .filter(|(_, dependency)| dependency.condition == "service_completed_successfully")
            .map(|(name, _)| name.as_str())
            .collect()
    }
}

/// The override file Compose would read by itself beside a Compose file with a standard name. Naming
/// the file with `-f` turns that off, and an override can say which volume holds the live database.
fn override_file(file: &Path, machine: &dyn Machine) -> Option<PathBuf> {
    let standard = [
        "compose.yaml",
        "compose.yml",
        "docker-compose.yaml",
        "docker-compose.yml",
    ];
    if !standard.iter().any(|name| file.ends_with(name)) {
        return None;
    }
    [
        "compose.override.yaml",
        "compose.override.yml",
        "docker-compose.override.yaml",
        "docker-compose.override.yml",
    ]
    .iter()
    .map(|name| file.with_file_name(name))
    .find(|path| machine.exists(path))
}

/// What `up` would do with networks, in Compose's words, without doing it.
///
/// # Errors
/// The message of Docker. It can hold values of settings.
pub(crate) fn would_up(stack: &Stack, machine: &dyn Machine) -> Result<String, String> {
    // Without `--no-start` the dry run waits for services to become healthy, for many minutes.
    let args = ["--dry-run", "up", "--no-start"];
    let output = compose_output(stack, machine, &args, LIMIT)?;
    if output.success {
        Ok(output.stdout + &output.stderr)
    } else {
        Err(output.stderr)
    }
}

/// Runs `docker compose` for the stack and gives its result, or its message when it fails.
fn compose(
    stack: &Stack,
    machine: &dyn Machine,
    args: &[&str],
    limit: Duration,
) -> Result<String, String> {
    let output = compose_output(stack, machine, args, limit)?;
    if output.success {
        Ok(output.stdout)
    } else {
        Err(output.stderr)
    }
}

fn compose_output(
    stack: &Stack,
    machine: &dyn Machine,
    args: &[&str],
    limit: Duration,
) -> Result<Output, String> {
    let file = stack.path(&stack.settings.compose_file);
    let file = file.to_string_lossy();
    let env_file = stack
        .settings
        .env_file
        .as_ref()
        .map(|path| stack.path(path));
    let env_file = env_file.as_ref().map(|path| path.to_string_lossy());
    let extra = override_file(&stack.path(&stack.settings.compose_file), machine);
    let extra = extra.as_ref().map(|path| path.to_string_lossy());
    let mut all = vec!["compose", "-f", &file];
    if let Some(extra) = &extra {
        all.extend(["-f", extra]);
    }
    if let Some(env_file) = &env_file {
        all.extend(["--env-file", env_file]);
    }
    all.extend(args);
    machine
        .run("docker", &all, limit)
        .map_err(|error| error.to_string())
}

/// The containers of the stack, also the stopped ones.
///
/// # Errors
/// The message of Docker, or why its answer cannot be read. It can hold values of settings.
pub fn containers(stack: &Stack, machine: &dyn Machine) -> Result<Vec<Container>, String> {
    parse_containers(&compose(
        stack,
        machine,
        &["ps", "-a", "--format", "json"],
        LIMIT,
    )?)
    .map_err(|error| format!("cannot read the answer of docker compose ps: {error}"))
}

/// The Compose file with its settings filled in.
///
/// # Errors
/// The message of Docker, or why its answer cannot be read. It can hold values of settings.
pub fn project(stack: &Stack, machine: &dyn Machine) -> Result<Project, String> {
    serde_json::from_str(&compose(
        stack,
        machine,
        &["config", "--format", "json"],
        LIMIT,
    )?)
    .map_err(|error| format!("cannot read the answer of docker compose config: {error}"))
}

/// The exact container IDs for a Compose project, refusing a project shared with another folder.
pub(crate) fn owned_container_ids(
    stack: &Stack,
    machine: &dyn Machine,
) -> Result<Vec<String>, String> {
    let project = project(stack, machine)?;
    let folder = stack
        .folder
        .to_str()
        .ok_or_else(|| "the app folder is not text".to_owned())?;
    let filter = format!("label=com.docker.compose.project={}", project.name);
    let rows = docker(
        machine,
        &[
            "ps",
            "-a",
            "--no-trunc",
            "--filter",
            &filter,
            "--format",
            r#"{{json .ID}}{{"\t"}}{{json (.Label "com.docker.compose.project.working_dir")}}"#,
        ],
        LIMIT,
    )?;
    if !rows.success {
        return Err(rows.stderr);
    }
    rows.stdout
        .lines()
        .map(|line| {
            let (id, owner) = line
                .split_once('\t')
                .ok_or("Docker returned an unreadable container")?;
            let owner: String =
                serde_json::from_str(owner).map_err(|_| "Docker returned no app folder")?;
            if owner != folder {
                return Err(
                    "the Compose project contains a container from another folder".to_owned(),
                );
            }
            let id: String =
                serde_json::from_str(id).map_err(|_| "Docker returned no container ID")?;
            if id.len() != 64 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err("Docker gave an invalid container ID".to_owned());
            }
            Ok(id)
        })
        .collect()
}

/// Starts the stack as its files describe it now.
///
/// # Errors
/// The message of Docker. It can hold values of settings.
pub fn up(stack: &Stack, machine: &dyn Machine) -> Result<(), String> {
    compose(stack, machine, &["up", "-d"], START_LIMIT).map(drop)
}

/// Starts one service and what it needs.
///
/// # Errors
/// The message of Docker. It can hold values of settings.
pub fn up_one(stack: &Stack, machine: &dyn Machine, service: &str) -> Result<(), String> {
    compose(stack, machine, &["up", "-d", service], START_LIMIT).map(drop)
}

/// Stops every container of the stack and keeps them.
///
/// # Errors
/// The message of Docker. It can hold values of settings.
pub fn stop(stack: &Stack, machine: &dyn Machine) -> Result<(), String> {
    compose(stack, machine, &["stop"], STOP_LIMIT).map(drop)
}

/// Runs `docker start`, `stop` or `restart` for one container.
///
/// # Errors
/// The message of Docker.
pub fn control(machine: &dyn Machine, verb: &str, container: &str) -> Result<(), String> {
    docker(machine, &[verb, container], STOP_LIMIT).map(drop)
}

fn docker(machine: &dyn Machine, args: &[&str], limit: Duration) -> Result<Output, String> {
    let output = machine
        .run("docker", args, limit)
        .map_err(|error| error.to_string())?;
    if output.success {
        Ok(output)
    } else {
        Err(output.stderr)
    }
}

/// What a container uses now.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all(deserialize = "PascalCase", serialize = "snake_case"))]
pub struct Usage {
    /// The container.
    pub name: String,
    /// The processor, such as `0.07%` of one core.
    #[serde(rename(deserialize = "CPUPerc"))]
    pub cpu: String,
    /// The memory and its limit, such as `21MiB / 7.6GiB`.
    #[serde(rename(deserialize = "MemUsage"))]
    pub memory: String,
}

/// What these running containers use. Docker measures for about two seconds.
///
/// # Errors
/// The message of Docker, or why its answer cannot be read.
pub fn usage(machine: &dyn Machine, containers: &[&str]) -> Result<Vec<Usage>, String> {
    if containers.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec!["stats", "--no-stream", "--format", "{{json .}}"];
    args.extend(containers);
    docker(machine, &args, LIMIT)?
        .stdout
        .lines()
        .map(|line| {
            serde_json::from_str(line)
                .map_err(|error| format!("cannot read the answer of docker stats: {error}"))
        })
        .collect()
}

/// The last lines a container wrote, oldest first, each with its time in front. They can hold values
/// of settings.
///
/// # Errors
/// The message of Docker.
pub fn logs(machine: &dyn Machine, container: &str, lines: u32) -> Result<Vec<String>, String> {
    let lines = lines.to_string();
    let args = ["logs", "--timestamps", "--tail", &lines, container];
    let output = docker(machine, &args, LIMIT)?;
    let mut all: Vec<String> = output
        .stdout
        .lines()
        .chain(output.stderr.lines())
        .map(ToOwned::to_owned)
        .collect();
    // A program writes to two streams; the times, all of one length, put them back in order.
    all.sort_by(|a, b| a.split(' ').next().cmp(&b.split(' ').next()));
    Ok(all)
}

/// Compose writes one object per line; before version 2.21 it wrote one list.
fn parse_containers(text: &str) -> Result<Vec<Container>, serde_json::Error> {
    if text.trim_start().starts_with('[') {
        return serde_json::from_str(text);
    }
    text.lines()
        .filter(|line| !line.trim().is_empty())
        .map(serde_json::from_str)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = r#"{"Name":"shop-app-1","Service":"app","Image":"registry:5000/shop:1.4.0@sha256:ab","State":"running","Health":"healthy","ExitCode":0,"Status":"Up 3 days (healthy)","Publishers":[{"URL":"0.0.0.0","TargetPort":8000,"PublishedPort":8080,"Protocol":"tcp"}]}"#;
    const JOBS: &str = r#"{"Name":"shop-jobs-1","Service":"jobs","Image":"shop","State":"exited","ExitCode":1,"Publishers":null}"#;

    #[test]
    fn reads_both_forms_of_the_answer() {
        for text in [format!("{APP}\n{JOBS}\n"), format!("[{APP},{JOBS}]")] {
            let containers = parse_containers(&text).unwrap();
            assert_eq!(containers.len(), 2);
            assert_eq!(containers[0].version(), "1.4.0");
            assert_eq!(containers[1].version(), "latest");
            assert!(containers[0].publishes(8080));
            assert!(!containers[1].publishes(8080));
        }
        assert!(parse_containers("").unwrap().is_empty());
        assert!(parse_containers("not json").is_err());
    }

    #[test]
    fn knows_which_services_are_meant_to_stop() {
        let project: Project = serde_json::from_str(
            r#"{"name":"shop","services":{
                "app":{"image":"shop","depends_on":{"init":{"condition":"service_completed_successfully","required":true},"db":{"condition":"service_healthy"}}},
                "init":{}}}"#,
        )
        .unwrap();
        assert_eq!(
            project.finishing().into_iter().collect::<Vec<_>>(),
            ["init"]
        );
    }
}
