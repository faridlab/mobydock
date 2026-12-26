//! What the gateway asks of Docker. Every message of Docker is shortened before it leaves here.

use std::collections::{BTreeMap, BTreeSet};
use std::net::Ipv4Addr;
use std::num::NonZeroU16;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;

use super::caddy::SOCKET;
use super::plan::{Container, Network, Subnet};
use crate::machine::{Machine, Output};
use crate::probe::message_of;
use crate::settings::Settings;

/// The name of the container, of its volume and of its network. A machine has one gateway.
pub const NAME: &str = "orcargo-gateway";
/// The Caddy that runs, pinned by a digest that covers both processors.
pub const IMAGE: &str =
    "caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7";
/// The label that marks the container, the volume and the network as ours. On the container it names
/// the data folder that writes its configuration.
pub const MARK: &str = "io.github.faridlab.orcargo.gateway";
const PORT_LABEL: &str = "io.github.faridlab.orcargo.port";
const IMAGE_LABEL: &str = "io.github.faridlab.orcargo.image";
const ADDRESS_LABEL: &str = "io.github.faridlab.orcargo.address";
/// The https port of a public gateway; a local one does not have the label.
const HTTPS_LABEL: &str = "io.github.faridlab.orcargo.https";
/// The last configuration that Caddy accepted, in the volume.
const CONFIG: &str = "/data/orcargo/caddy.json";
/// Small networks in a little-used private range, tried in this order for the gateway's own.
const OWN_NETWORKS: std::ops::Range<u8> = 217..233;

const QUICK: Duration = Duration::from_secs(15);
const CHANGE: Duration = Duration::from_secs(60);
const DOWNLOAD: Duration = Duration::from_mins(10);

/// One container of the machine, as the list of all of them shows it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Row {
    /// Its name.
    pub name: String,
    /// Its full number.
    pub id: String,
    /// `running`, `exited` and so on.
    pub state: String,
    /// Its networks.
    pub networks: Vec<String>,
    /// The Compose project, or empty.
    pub project: String,
    /// The Compose service, or empty.
    pub service: String,
    /// Whether it is a single command of Compose.
    pub one_off: bool,
    /// The folder Compose started it from.
    pub folder: String,
    /// The data folder of a gateway of ours; empty for every other container.
    pub mark: String,
    /// The port a gateway of ours was made for.
    pub port: Option<NonZeroU16>,
    /// The image a gateway of ours was made from.
    pub image: String,
    /// The address where a gateway of ours listens.
    pub address: Option<Ipv4Addr>,
    /// The ports of the machine it holds, as Docker writes them.
    pub ports: String,
    /// The https port a public gateway of ours was made for; nothing for a local one.
    pub https: Option<NonZeroU16>,
}

fn said(text: &str) -> String {
    message_of(&Settings::default(), text)
}

fn run(machine: &dyn Machine, args: &[&str], limit: Duration) -> Result<Output, String> {
    machine
        .run("docker", args, limit)
        .map_err(|error| error.to_string())
}

fn output(machine: &dyn Machine, args: &[&str], limit: Duration) -> Result<Output, String> {
    let output = run(machine, args, limit)?;
    if output.success {
        Ok(output)
    } else {
        Err(said(&output.stderr))
    }
}

fn fed(machine: &dyn Machine, args: &[&str], input: &str) -> Result<Output, String> {
    let output = machine
        .feed("docker", args, input, CHANGE)
        .map_err(|error| error.to_string())?;
    if output.success {
        Ok(output)
    } else {
        // Caddy ends with its reason; the lines before it only tell what it did.
        let reason = output
            .stderr
            .lines()
            .rfind(|line| line.starts_with("Error"));
        Err(said(reason.unwrap_or(&output.stderr)))
    }
}

/// A label as JSON: it can come from an image, and hold a tab or the end of a line.
fn label(name: &str) -> String {
    format!("{{{{json (.Label \"{name}\")}}}}")
}

/// A field written as JSON.
fn text(field: &str) -> Option<String> {
    serde_json::from_str(field).ok()
}

/// Whether every complaint is about something that is not there (any more).
fn only_gone(stderr: &str) -> bool {
    let mut lines = stderr
        .lines()
        .filter(|line| !line.trim().is_empty())
        .peekable();
    lines.peek().is_some()
        && lines.all(|line| {
            let line = line.to_ascii_lowercase();
            // Not every "no such": a Docker that is not there says "no such file or directory".
            ["no such object", "no such container", "no such network"]
                .iter()
                .any(|gone| line.contains(gone))
                || (line.contains("network ") && line.contains(" not found"))
        })
}

/// Every container of the machine, with one command, and how many lines of the answer could not be
/// read. Those are left out, so that one of them holds up nothing else.
///
/// # Errors
/// What Docker says.
pub fn containers(machine: &dyn Machine) -> Result<(Vec<Row>, usize), String> {
    let format = [
        "{{json .Names}}".to_owned(),
        "{{json .ID}}".to_owned(),
        "{{json .State}}".to_owned(),
        "{{json .Networks}}".to_owned(),
        label("com.docker.compose.project"),
        label("com.docker.compose.service"),
        label("com.docker.compose.oneoff"),
        label("com.docker.compose.project.working_dir"),
        label(MARK),
        label(PORT_LABEL),
        label(IMAGE_LABEL),
        label(ADDRESS_LABEL),
        "{{json .Ports}}".to_owned(),
        label(HTTPS_LABEL),
    ]
    .join("\t");
    let args = ["ps", "-a", "--no-trunc", "--format", &format];
    let answer = output(machine, &args, QUICK)?;
    let lines = answer.stdout.lines().filter(|line| !line.is_empty());
    let rows: Vec<Option<Row>> = lines.map(row).collect();
    let unread = rows.iter().filter(|row| row.is_none()).count();
    Ok((rows.into_iter().flatten().collect(), unread))
}

fn row(line: &str) -> Option<Row> {
    let mut fields = line.split('\t');
    let mut next = || fields.next().and_then(text);
    Some(Row {
        name: next()?,
        id: next()?,
        state: next()?,
        networks: next()?
            .split(',')
            .filter(|network| !network.is_empty())
            .map(str::to_owned)
            .collect(),
        project: next()?,
        service: next()?,
        one_off: next()?.eq_ignore_ascii_case("true"),
        folder: next()?,
        mark: next()?,
        port: next()?.parse().ok(),
        image: next()?,
        address: next()?.parse().ok(),
        ports: next()?,
        https: next()?.parse().ok(),
    })
}

/// These containers, each with its address in every network, and the addresses that network has.
/// One that is gone meanwhile is left out.
///
/// # Errors
/// What Docker says.
pub fn look(machine: &dyn Machine, its: &[&Row]) -> Result<Vec<Container>, String> {
    if its.is_empty() {
        return Ok(Vec::new());
    }
    let format = "{{.Id}}\t{{range $name, $net := .NetworkSettings.Networks}}{{$name}}={{$net.IPAddress}},{{end}}";
    let mut args = vec!["inspect", "--type", "container", "--format", format, "--"];
    args.extend(its.iter().map(|row| row.id.as_str()));
    // A container that is gone makes it fail, and the others are answered all the same. Any other
    // failure says nothing about them.
    let answer = run(machine, &args, QUICK)?;
    if !answer.success && !only_gone(&answer.stderr) {
        return Err(said(&answer.stderr));
    }
    let addresses = pairs(&answer.stdout);
    let networks: BTreeSet<&str> = addresses
        .values()
        .flat_map(|all| all.iter().map(|(network, _)| network.as_str()))
        .collect();
    let subnets = subnets(machine, &networks)?;
    Ok(its
        .iter()
        .filter_map(|row| {
            let networks = addresses.get(&row.id)?;
            Some(Container {
                id: row.id.clone(),
                name: row.name.clone(),
                project: row.project.clone(),
                service: row.service.clone(),
                folder: PathBuf::from(&row.folder),
                running: row.state == "running",
                one_off: row.one_off,
                networks: networks
                    .iter()
                    .map(|(name, address)| Network {
                        name: name.clone(),
                        address: address.parse().ok(),
                        subnets: subnets
                            .get(name)
                            .map(|all| all.iter().filter_map(|one| Subnet::parse(one)).collect())
                            .unwrap_or_default(),
                    })
                    .collect(),
            })
        })
        .collect())
}

/// Lines of `key<tab>name=value,name=value,`.
fn pairs(text: &str) -> BTreeMap<String, Vec<(String, String)>> {
    text.lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(key, all)| {
            let all = all
                .split(',')
                .filter_map(|one| one.split_once('='))
                .map(|(name, value)| (name.to_owned(), value.to_owned()))
                .collect();
            (key.to_owned(), all)
        })
        .collect()
}

/// The addresses of each of these networks, as Docker writes them.
fn subnets(
    machine: &dyn Machine,
    networks: &BTreeSet<&str>,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    if networks.is_empty() {
        return Ok(BTreeMap::new());
    }
    let format = "{{.Name}}\t{{range .IPAM.Config}}{{.Subnet}},{{end}}";
    let mut args = vec!["network", "inspect", "--format", format, "--"];
    args.extend(networks.iter().copied());
    let answer = run(machine, &args, QUICK)?;
    if !answer.success && !only_gone(&answer.stderr) {
        return Err(said(&answer.stderr));
    }
    Ok(answer
        .stdout
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(name, all)| {
            let all = all.split(',').filter(|one| !one.is_empty());
            (name.to_owned(), all.map(str::to_owned).collect())
        })
        .collect())
}

/// The names that each of these containers answers to in each of its networks: its own, and the
/// ones it was given. Gives the container, the network and the name.
///
/// # Errors
/// What Docker says.
pub fn names(machine: &dyn Machine, its: &[&Row]) -> Result<Vec<(String, String, String)>, String> {
    if its.is_empty() {
        return Ok(Vec::new());
    }
    let format = "{{json .Name}}\t{{json .NetworkSettings.Networks}}\t{{json .Config.Hostname}}";
    let mut args = vec!["inspect", "--type", "container", "--format", format, "--"];
    args.extend(its.iter().map(|row| row.id.as_str()));
    let answer = run(machine, &args, QUICK)?;
    if !answer.success && !only_gone(&answer.stderr) {
        return Err(said(&answer.stderr));
    }
    let mut names = Vec::new();
    for line in answer.stdout.lines().filter(|line| !line.is_empty()) {
        let unread = || "cannot read what `docker inspect` says about networks".to_owned();
        let mut fields = line.split('\t');
        let mut next = || fields.next().ok_or_else(unread);
        let (container, networks, host) = (next()?, next()?, next()?);
        let container = text(container).ok_or_else(unread)?;
        let container = container.trim_start_matches('/').to_owned();
        let networks: Value = serde_json::from_str(networks).map_err(|_| unread())?;
        // Docker answers to the host name in every network, and lists it with none of them.
        let host = text(host).ok_or_else(unread)?;
        for (network, about) in networks.as_object().ok_or_else(unread)? {
            let given = ["Aliases", "DNSNames"]
                .iter()
                .filter_map(|key| about.get(*key)?.as_array())
                .flatten()
                .filter_map(Value::as_str);
            for name in given.chain([container.as_str(), host.as_str()]) {
                names.push((container.clone(), network.clone(), name.to_owned()));
            }
        }
    }
    Ok(names)
}

/// # Errors
/// What Docker says.
pub fn connect(machine: &dyn Machine, network: &str) -> Result<(), String> {
    let args = ["network", "connect", "--", network, NAME];
    output(machine, &args, CHANGE).map(drop)
}

/// Takes the gateway out of a network. That somebody else did so a moment before is no failure.
///
/// # Errors
/// What Docker says, when the gateway is still in it or nobody can tell.
pub fn disconnect(machine: &dyn Machine, network: &str) -> Result<(), String> {
    let args = ["network", "disconnect", "--", network, NAME];
    let Err(why) = output(machine, &args, CHANGE) else {
        return Ok(());
    };
    match networks(machine) {
        Ok(joined) if !joined.iter().any(|one| one == network) => Ok(()),
        _ => Err(why),
    }
}

/// The configuration that the Caddy which runs says it has.
///
/// # Errors
/// What Docker or Caddy says.
pub fn running(machine: &dyn Machine) -> Result<Value, String> {
    let args = [
        "exec",
        NAME,
        "curl",
        "--disable",
        "--silent",
        "--show-error",
        "--fail",
        "--max-time",
        "5",
        "--unix-socket",
        SOCKET,
        "http://localhost/config/",
    ];
    let answer = output(machine, &args, QUICK)?;
    serde_json::from_str(&answer.stdout)
        .map_err(|error| format!("cannot read what Caddy says: {error}"))
}

/// Gives the running Caddy a configuration through its input. It is kept in the volume, for the next
/// start, only when Caddy takes it; else the one that runs and the one that is kept stay.
///
/// # Errors
/// What Caddy or Docker says.
pub fn load(machine: &dyn Machine, config: &str) -> Result<(), String> {
    let script = format!(
        "set -e; cat > {CONFIG}.new; \
         caddy reload --config - --address unix/{SOCKET} < {CONFIG}.new; mv {CONFIG}.new {CONFIG}"
    );
    fed(machine, &["exec", "-i", NAME, "sh", "-c", &script], config).map(drop)
}

/// The mark of the volume or network of our name: nothing when there is none, empty when it is not
/// ours.
fn mark(machine: &dyn Machine, kind: &str) -> Result<Option<String>, String> {
    let filter = format!("name={NAME}");
    let format = format!("{{{{json .Name}}}}\t{}", label(MARK));
    let args = [kind, "ls", "--filter", &filter, "--format", &format];
    Ok(output(machine, &args, QUICK)?
        .stdout
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .filter_map(|(name, mark)| Some((text(name)?, text(mark)?)))
        .find(|(name, _)| name == NAME)
        .map(|(_, mark)| mark))
}

/// # Errors
/// What Docker says.
pub fn volume(machine: &dyn Machine) -> Result<Option<String>, String> {
    mark(machine, "volume")
}

/// # Errors
/// What Docker says.
pub fn network(machine: &dyn Machine) -> Result<Option<String>, String> {
    mark(machine, "network")
}

/// # Errors
/// What Docker says.
pub fn make_volume(machine: &dyn Machine, data: &str) -> Result<(), String> {
    let mark = format!("{MARK}={data}");
    let args = ["volume", "create", "--label", &mark, NAME];
    output(machine, &args, CHANGE).map(drop)
}

/// Makes the gateway's own network, in the first small range that no network of Docker holds.
///
/// # Errors
/// What Docker says.
pub fn make_network(machine: &dyn Machine, data: &str) -> Result<(), String> {
    let mark = format!("{MARK}={data}");
    let mut last = String::new();
    for third in OWN_NETWORKS {
        let subnet = format!("10.213.{third}.0/29");
        let args = [
            "network", "create", "--subnet", &subnet, "--label", &mark, NAME,
        ];
        match output(machine, &args, CHANGE) {
            Ok(_) => return Ok(()),
            // Docker refuses a range that overlaps one it has.
            Err(error) if error.contains("overlap") => last = error,
            Err(error) => return Err(error),
        }
    }
    Err(last)
}

/// The address the gateway gets in its own network: the second of the range, after Docker's own.
///
/// # Errors
/// What Docker says, or that the network has no range to read.
pub fn own_address(machine: &dyn Machine) -> Result<Ipv4Addr, String> {
    let all = subnets(machine, &BTreeSet::from([NAME]))?;
    all.get(NAME)
        .into_iter()
        .flatten()
        .find_map(|subnet| {
            let (base, _) = subnet.split_once('/')?;
            let base: Ipv4Addr = base.parse().ok()?;
            u32::from(base).checked_add(2).map(Ipv4Addr::from)
        })
        .ok_or_else(|| format!("the network {NAME} has no range of addresses"))
}

/// Downloads the image when it is not on this machine.
///
/// # Errors
/// What Docker says.
pub fn fetch(machine: &dyn Machine) -> Result<(), String> {
    if output(
        machine,
        &["image", "inspect", "--format", "ok", IMAGE],
        QUICK,
    )
    .is_ok()
    {
        return Ok(());
    }
    output(machine, &["pull", "--quiet", IMAGE], DOWNLOAD).map(drop)
}

/// Writes the first configuration into the volume, so that the gateway has one when it starts.
///
/// # Errors
/// What Docker says.
pub fn seed(machine: &dyn Machine, config: &str) -> Result<(), String> {
    let volume = format!("{NAME}:/data");
    let script = format!("set -e; mkdir -p /data/orcargo; cat > {CONFIG}");
    let args = [
        "run",
        "--rm",
        "-i",
        "--network",
        "none",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "-v",
        &volume,
        "--entrypoint",
        "sh",
        IMAGE,
        "-c",
        &script,
    ];
    fed(machine, &args, config).map(drop)
}

/// What the container is made with.
#[derive(Debug)]
pub struct Made<'a> {
    /// The data folder that writes its configuration.
    pub data: &'a str,
    /// The port on this machine for http.
    pub port: NonZeroU16,
    /// For a public gateway, the port for https.
    pub https: Option<NonZeroU16>,
    /// Its address in its own network.
    pub address: Ipv4Addr,
}

/// Makes the container and gives its full number; [`start`] starts it. A name that is taken is an
/// error, and nothing else changes. The container listens on this machine only, unless it is public.
/// It passes on no packets, and gets nothing but a place for its certificates and the right to listen
/// on a low port.
///
/// # Errors
/// What Docker says.
pub fn create(machine: &dyn Machine, made: &Made<'_>, ipv6: bool) -> Result<String, String> {
    let Made {
        data,
        port,
        https,
        address,
    } = made;
    let mark = format!("{MARK}={data}");
    let port_label = format!("{PORT_LABEL}={port}");
    let image_label = format!("{IMAGE_LABEL}={IMAGE}");
    let address_label = format!("{ADDRESS_LABEL}={address}");
    let address = address.to_string();
    let publish = match https {
        None => {
            let mut publish = vec![format!("127.0.0.1:{port}:80")];
            if ipv6 {
                publish.push(format!("[::1]:{port}:80"));
            }
            publish
        }
        // Without an address Docker listens on all of them, IPv4 and IPv6.
        Some(https) => {
            let mut publish = vec![format!("{port}:80"), format!("{https}:443")];
            // HTTP/3 is offered on 443 only; see the configuration.
            if https.get() == 443 {
                publish.push("443:443/udp".to_owned());
            }
            publish
        }
    };
    let https_label = https.map(|https| format!("{HTTPS_LABEL}={https}"));
    let volume = format!("{NAME}:/data");
    let mut args = vec![
        "create",
        "--name",
        NAME,
        "--label",
        &mark,
        "--label",
        &port_label,
        "--label",
        &image_label,
        "--label",
        &address_label,
        "--restart",
        "unless-stopped",
        "--log-driver",
        "local",
        "--network",
        NAME,
        "--ip",
        &address,
        "--sysctl",
        "net.ipv4.ip_forward=0",
        "--read-only",
        "--tmpfs",
        "/run",
        "--tmpfs",
        "/config",
        "--cap-drop",
        "ALL",
        "--cap-add",
        "NET_BIND_SERVICE",
        "--security-opt",
        "no-new-privileges",
        "--volume",
        &volume,
    ];
    for one in &publish {
        args.extend(["--publish", one.as_str()]);
    }
    if let Some(label) = &https_label {
        args.extend(["--label", label.as_str()]);
    }
    args.extend([IMAGE, "caddy", "run", "--config", CONFIG]);
    let answer = output(machine, &args, CHANGE)?;
    Ok(answer.stdout.trim().to_owned())
}

/// What the gateway wrote in the last two hours.
///
/// # Errors
/// What Docker says.
pub fn log(machine: &dyn Machine) -> Result<String, String> {
    let args = ["logs", "--since", "2h", "--tail", "2000", NAME];
    let answer = run(machine, &args, QUICK)?;
    Ok(answer.stderr)
}

/// Starts the container of this number.
///
/// # Errors
/// What Docker says.
pub fn start(machine: &dyn Machine, id: &str) -> Result<(), String> {
    output(machine, &["start", "--", id], CHANGE).map(drop)
}

/// Removes the container of this number; its volume stays. Never by name: the name can belong to
/// another one by now.
///
/// # Errors
/// What Docker says.
pub fn remove(machine: &dyn Machine, id: &str) -> Result<(), String> {
    output(machine, &["rm", "--force", "--", id], CHANGE).map(drop)
}

/// # Errors
/// What Docker says.
pub fn remove_network(machine: &dyn Machine) -> Result<(), String> {
    output(machine, &["network", "rm", NAME], CHANGE).map(drop)
}

/// The networks a gateway of Orcargo's is in; nothing when there is none, when the container of that
/// name is somebody else's, or when Docker does not say.
#[must_use]
pub fn joined(machine: &dyn Machine) -> Vec<String> {
    networks(machine).unwrap_or_default()
}

/// The networks a gateway of Orcargo's is in; none when there is no such container.
fn networks(machine: &dyn Machine) -> Result<Vec<String>, String> {
    let format = format!(
        "{{{{json (index .Config.Labels \"{MARK}\")}}}}\t{{{{range $name, $net := .NetworkSettings.Networks}}}}{{{{$name}}}},{{{{end}}}}"
    );
    let args = ["inspect", "--type", "container", "--format", &format, NAME];
    let answer = run(machine, &args, QUICK)?;
    if !answer.success {
        return if only_gone(&answer.stderr) {
            Ok(Vec::new())
        } else {
            Err(said(&answer.stderr))
        };
    }
    let (mark, networks) = answer
        .stdout
        .trim()
        .split_once('\t')
        .ok_or("cannot read the answer of docker inspect")?;
    // A container without the label gives `""`.
    if text(mark).is_none_or(|mark| mark.is_empty()) {
        return Ok(Vec::new());
    }
    Ok(networks
        .split(',')
        .filter(|name| !name.is_empty() && *name != NAME)
        .map(str::to_owned)
        .collect())
}

/// The networks that Compose made for a project.
///
/// # Errors
/// What Docker says.
pub fn networks_of(machine: &dyn Machine, project: &str) -> Result<Vec<String>, String> {
    let filter = format!("label=com.docker.compose.project={project}");
    let args = [
        "network",
        "ls",
        "--filter",
        &filter,
        "--format",
        "{{.Name}}",
    ];
    let answer = output(machine, &args, QUICK)?;
    Ok(answer.stdout.lines().map(str::to_owned).collect())
}

/// The program, not of Docker, that listens on a port, when this system says.
#[must_use]
pub fn listener(machine: &dyn Machine, port: NonZeroU16) -> Option<String> {
    let filter = format!("-iTCP:{port}");
    let args = ["-nP", &filter, "-sTCP:LISTEN", "-Fc"];
    let output = machine.run("lsof", &args, QUICK).ok()?;
    output
        .stdout
        .lines()
        .find_map(|line| line.strip_prefix('c'))
        .map(said)
}

/// Whether a data folder can be written into a label and read back.
#[must_use]
pub fn mark_of(data: &Path) -> Option<&str> {
    data.to_str()
        .filter(|text| !text.chars().any(char::is_control))
}
