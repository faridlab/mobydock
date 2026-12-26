//! `orcargo gateway status`: the gateway, and each address. It changes nothing.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::num::NonZeroU16;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use super::leads::Leads;
use super::name::Name;
use super::plan::{self, Address, Plan, Standing};
use super::{
    caddy, commands, config, docker, file, gather, given, looked_at, unserved, url, way,
    GatewayError, Gathered, Projects, HOUR, NEW_IN_AN_HOUR,
};
use crate::machine::Machine;
use crate::probe::message_of;
use crate::report::Outcome;
use crate::settings::Settings;
use crate::store::{Certificate, Number, Store};
use crate::text::ProgramText;

const PROBE: Duration = Duration::from_secs(10);

/// How the gateway itself stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GatewayState {
    /// It was not installed, or was removed.
    NotInstalled,
    /// It runs.
    Running,
    /// It is there and does not run.
    Stopped,
    /// It was installed and is not there.
    Missing,
    /// A container of its name is somebody else's.
    Foreign,
    /// Docker could not be asked.
    Unknown,
}

/// How one address stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AddressState {
    /// A request through the gateway got an answer of the app.
    Works,
    /// A request through the gateway got the gateway's own page.
    NotAnswering,
    /// No container of the service runs.
    Stopped,
    /// Another stack has the name.
    NameTaken,
    /// The name became free and waits for `gateway give`.
    NameFree,
    /// More names than a stack or the machine may have.
    TooMany,
    /// The Compose file has no such service.
    NoService,
    /// Its containers cannot be reached.
    NotReachable,
    /// It waits to be applied: `serve` does that, or `orcargo gateway apply`.
    Waiting,
    /// The gateway refused the configuration that has it.
    Refused,
    /// A gateway of this kind does not serve such a name.
    NotServed,
    /// The name does not lead here yet.
    WaitsForDns,
    /// Whether the name leads here could not be told.
    DnsUnknown,
    /// The name leads here and has no certificate yet.
    WaitsForCertificate,
    /// The certificate authority did not give a certificate.
    CertificateFailed,
    /// The gateway does not run.
    GatewayDown,
    /// It could not be looked at.
    Unknown,
}

impl AddressState {
    /// Whether something must be fixed.
    fn broken(self) -> bool {
        !matches!(
            self,
            Self::Works
                | Self::Stopped
                | Self::Waiting
                | Self::WaitsForDns
                | Self::DnsUnknown
                | Self::WaitsForCertificate
                | Self::Unknown
        )
    }

    fn words(self) -> &'static str {
        match self {
            Self::Works => "works",
            Self::NotAnswering => "the app does not answer",
            Self::Stopped => "stack stopped",
            Self::NameTaken => "name taken",
            Self::NameFree => "name free, not given",
            Self::TooMany => "too many names",
            Self::NoService => "no such service",
            Self::NotReachable => "out of reach",
            Self::Waiting => "waits to be applied",
            Self::Refused => "refused",
            Self::NotServed => "not served",
            Self::WaitsForDns => "waits for DNS",
            Self::DnsUnknown => "not known whether it leads here",
            Self::WaitsForCertificate => "waits for a certificate",
            Self::CertificateFailed => "certificate failed",
            Self::GatewayDown => "gateway not running",
            Self::Unknown => "not known",
        }
    }
}

/// The gateway, for people and programs.
#[derive(Debug, Serialize)]
pub struct Gateway {
    /// How it stands.
    pub state: GatewayState,
    /// Its port on this machine; 0 before there was one.
    pub port: u16,
    /// Whether it is open to everybody.
    pub public: bool,
    /// Its port for https, when it is public.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub https_port: Option<u16>,
    /// Whether it runs the Caddy this program would make it with.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current: Option<bool>,
    /// What it said when it refused the last configuration.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refused: Option<ProgramText>,
    /// Why it is not known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<ProgramText>,
}

/// A stack, as an address names it.
#[derive(Debug, Serialize)]
pub struct StackName {
    /// Its number in the list.
    pub number: Number,
    /// Its name.
    pub name: String,
    /// Its environment.
    pub environment: String,
}

/// One address.
#[derive(Debug, Serialize)]
pub struct View {
    /// Its number when a person added it; nothing for one of a settings file.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    /// The name.
    pub name: String,
    /// The name with its `xn--` parts read, for one that has any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decoded: Option<String>,
    /// What a person types.
    pub url: String,
    /// The stack.
    pub stack: StackName,
    /// The service.
    pub service: String,
    /// The port inside its containers.
    pub port: u16,
    /// `settings_file` or `added`.
    pub from: &'static str,
    /// How it stands.
    pub state: AddressState,
    /// The stack that has the name instead.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taken_by: Option<StackName>,
    /// Why, when the state does not say all.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<ProgramText>,
    /// The DNS records to make, for a public name that does not lead here.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub record: Vec<String>,
    /// How long its certificate still holds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub certificate: Option<String>,
}

/// The answer of `gateway status`.
#[derive(Debug, Serialize)]
pub struct Status {
    /// The version of this format; it changes when a field changes its meaning or goes away.
    pub format: u32,
    /// The gateway.
    pub gateway: Gateway,
    /// Every address that is asked for, in the order of the names.
    pub addresses: Vec<View>,
    /// What a person should do besides.
    pub notes: Vec<String>,
}

fn named(stack: &plan::StackRef) -> StackName {
    StackName {
        number: stack.number,
        name: stack.name.clone(),
        environment: stack.environment.clone(),
    }
}

/// Asks the address through the gateway, as a visitor would. `https` is the port for a public
/// name.
fn visit(
    host: &dyn Machine,
    name: &str,
    port: u16,
    https: Option<u16>,
) -> (AddressState, Option<String>) {
    let header = format!("Host: {name}");
    let address = https.map_or_else(
        || format!("http://127.0.0.1:{port}/"),
        |port| format!("https://{name}:{port}/"),
    );
    let resolve = https.map(|port| format!("{name}:{port}:127.0.0.1"));
    let mut args = vec![
        "--disable",
        "--silent",
        "--show-error",
        "--max-time",
        "5",
        "--noproxy",
        "*",
        "--output",
        "/dev/null",
        "--dump-header",
        "-",
    ];
    match &resolve {
        Some(resolve) => args.extend(["--resolve", resolve.as_str()]),
        None => args.extend(["--header", header.as_str()]),
    }
    args.extend(["--url", &address]);
    match host.run("curl", &args, PROBE) {
        Ok(output) if output.success => {
            let own = output.stdout.lines().any(|line| {
                line.split_once(':')
                    .is_some_and(|(header, _)| header.eq_ignore_ascii_case(caddy::OWN))
            });
            let state = if own {
                AddressState::NotAnswering
            } else {
                AddressState::Works
            };
            (state, None)
        }
        Ok(output) => {
            // 35 is a handshake that failed, 60 a certificate that is not trusted.
            let no_certificate = https.is_some()
                && ["(35)", "(60)"]
                    .iter()
                    .any(|code| output.stderr.contains(code));
            let state = if no_certificate {
                AddressState::WaitsForCertificate
            } else {
                AddressState::Unknown
            };
            let why = message_of(&Settings::default(), &output.stderr);
            (state, Some(why))
        }
        Err(error) => (AddressState::Unknown, Some(error.to_string())),
    }
}

/// Why the certificate authority gave no certificate for a name, as Caddy last wrote it. Nothing
/// when it gave one since.
fn failure(log: &str, name: &str) -> Option<String> {
    let lines = log.lines().rev();
    let mut entries = lines.filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok());
    let last = entries.find(|entry| {
        let text = |key: &str| entry.get(key).and_then(serde_json::Value::as_str);
        let given = text("msg").is_some_and(|msg| {
            msg == "certificate obtained successfully" || msg == "certificate renewed successfully"
        });
        // An order that a new configuration broke off is made again at once.
        let failed = text("level") == Some("error")
            && text("error").is_some_and(|error| !error.contains("context canceled"));
        (given || failed)
            && text("logger").is_some_and(|logger| logger.starts_with("tls."))
            && text("identifier") == Some(name)
    })?;
    let error = last.get("error")?.as_str()?;
    message_of(&Settings::default(), error).into()
}

/// What the gateway is doing with what the plan asks.
struct Now<'a> {
    gateway: GatewayState,
    row: Option<&'a docker::Row>,
    /// Whether Caddy runs what the plan asks for; nothing when it does not say.
    applied: Option<bool>,
    state: &'a file::State,
    /// The https port when the gateway is public.
    https: Option<NonZeroU16>,
    certificates: &'a BTreeMap<Name, Certificate>,
    /// How many names were given a certificate in the last hour.
    lately: usize,
    /// What Caddy wrote lately.
    log: String,
}

/// The state of one address, and what explains it.
#[derive(Default)]
struct Said {
    detail: Option<String>,
    record: Vec<String>,
}

/// How a public name stands that was not given to Caddy yet.
fn before_certificate(
    leads: Option<Leads>,
    told: bool,
    now: &Now<'_>,
    said: &mut Said,
) -> AddressState {
    let leads = if told { Some(Leads::Here) } else { leads };
    match leads {
        Some(Leads::Here) => {
            said.detail = Some(if now.lately >= NEW_IN_AN_HOUR {
                format!("{NEW_IN_AN_HOUR} new names were given a certificate in the last hour")
            } else {
                "`serve` asks for it, or `orcargo gateway apply`".to_owned()
            });
            AddressState::WaitsForCertificate
        }
        Some(Leads::NotYet { why, records }) => {
            (said.detail, said.record) = (Some(why), records);
            AddressState::WaitsForDns
        }
        Some(Leads::NotKnown { why, records }) => {
            (said.detail, said.record) = (Some(why), records);
            AddressState::DnsUnknown
        }
        None => {
            said.detail = Some("DNS did not answer in time".to_owned());
            AddressState::DnsUnknown
        }
    }
}

/// How an address stands whose containers run, on a gateway that runs.
fn running_address(
    host: &dyn Machine,
    name: &Name,
    joined: bool,
    now: &Now<'_>,
    said: &mut Said,
) -> AddressState {
    match now.applied {
        Some(true) if joined => {
            let https = now.https.filter(|_| !name.is_local()).map(NonZeroU16::get);
            let (state, why) = visit(host, name.as_str(), now.state.port, https);
            said.detail = why;
            if state != AddressState::WaitsForCertificate {
                return state;
            }
            match failure(&now.log, name.as_str()) {
                Some(why) => {
                    said.detail = Some(why);
                    AddressState::CertificateFailed
                }
                None => state,
            }
        }
        None => AddressState::Unknown,
        Some(_) if now.state.refused.is_some() => AddressState::Refused,
        Some(_) => AddressState::Waiting,
    }
}

fn view<M: Machine + Send + 'static>(
    host: &dyn Machine,
    projects: &Projects<M>,
    plan: &Plan,
    one: &Address,
    now: &Now<'_>,
) -> View {
    let name = &one.claim.name;
    let held = plan
        .held
        .iter()
        .find(|held| held.name == *name && held.stack == Some(one.stack.number));
    let joined = || {
        let has = |network: &String| now.row.is_some_and(|row| row.networks.contains(network));
        held.is_some_and(|held| held.upstreams.iter().all(|up| has(&up.network)))
    };
    let public = now.gateway == GatewayState::Running && now.https.is_some();
    let given = given(now.certificates, name);
    let mut taken_by = None;
    let mut said = Said::default();
    let state = match &one.standing {
        Standing::Taken(by) => {
            taken_by = Some(named(by));
            AddressState::NameTaken
        }
        Standing::Free => AddressState::NameFree,
        Standing::TooMany => AddressState::TooMany,
        Standing::NoService => AddressState::NoService,
        Standing::NotReachable(why) => {
            said.detail = Some(why.clone());
            AddressState::NotReachable
        }
        _ if now.gateway == GatewayState::Unknown => AddressState::Unknown,
        _ if now.gateway != GatewayState::Running => AddressState::GatewayDown,
        _ if unserved(name, public).is_some() => {
            said.detail = unserved(name, public).map(str::to_owned);
            AddressState::NotServed
        }
        // A person wants to know the record also while the stack is stopped.
        _ if !name.is_local() && !given => {
            let told = now.certificates.get(name).is_some_and(|one| one.told);
            before_certificate(projects.leads(name), told, now, &mut said)
        }
        Standing::Unknown(why) => {
            said.detail = Some(why.clone());
            AddressState::Unknown
        }
        Standing::Stopped => AddressState::Stopped,
        Standing::Running => running_address(host, name, joined(), now, &mut said),
    };
    let certificate = now
        .https
        .filter(|_| public && !name.is_local() && given)
        .map(|port| commands::certificate(host, name, port.get()))
        .filter(|finding| finding.outcome != Outcome::Unknown)
        .map(|finding| finding.detail.into_string());
    View {
        id: one.claim.added,
        name: name.to_string(),
        decoded: name.decoded(),
        url: url(name, now.state.port, now.https.map_or(0, NonZeroU16::get)),
        stack: named(&one.stack),
        service: one.claim.service.clone(),
        port: one.claim.port.get(),
        from: if one.claim.added.is_some() {
            "added"
        } else {
            "settings_file"
        },
        state,
        taken_by,
        detail: said.detail.map(ProgramText::from),
        record: said.record,
        certificate,
    }
}

/// Looks up the public names that have no certificate yet. The answers are only read.
fn look_up<M: Machine + Send + 'static>(
    projects: &mut Projects<M>,
    gathered: &Gathered,
    plan: &Plan,
    now: &Now<'_>,
) {
    let ipv6 = now.row.is_some_and(|row| row.ports.contains("[::]:"));
    for held in &plan.held {
        let name = &held.name;
        let told = now.certificates.get(name).is_some_and(|one| one.told);
        if name.is_local() || told || given(now.certificates, name) {
            continue;
        }
        if let Some((_, stack)) = gathered
            .used
            .iter()
            .find(|(number, _)| Some(*number) == held.stack)
        {
            projects.lead(name, stack, now.state.question.as_ref(), ipv6);
        }
    }
    projects.wait_for_names();
}

/// The stacks whose Compose file asks for another network than there is while the gateway is in it.
fn in_the_way(host: &dyn Machine, gathered: &Gathered, row: &docker::Row) -> Vec<String> {
    let mut notes = Vec::new();
    for (number, stack) in &gathered.used {
        let project = gathered
            .stacks
            .iter()
            .find(|one| one.at.number == *number)
            .and_then(|one| one.project.as_ref()?.as_ref().ok());
        let joined = project.is_some_and(|project| {
            let mut services = project.services.values();
            services.any(|service| {
                service
                    .networks
                    .iter()
                    .any(|one| row.networks.contains(one))
            })
        });
        if !joined {
            continue;
        }
        let Ok(changed) = way::in_the_way(stack, host) else {
            continue;
        };
        if changed.iter().any(|network| row.networks.contains(network)) {
            notes.push(format!(
                "The networks of {} ({}) changed in its Compose file. `docker compose up` would stop it and fail with \
                 \"has active endpoints\": run `orcargo gateway leave {number}` first. If it failed already, run \
                 `docker compose down` and then `up`.",
                stack.name, stack.environment
            ));
        }
    }
    notes
}

/// What else to say about a gateway: what is in the way of a stack, what of Docker could not be
/// read, and the networks a running gateway keeps out of.
fn notes_of(
    host: &dyn Machine,
    gathered: &Gathered,
    row: Option<&docker::Row>,
    (rows, skipped): (&[docker::Row], usize),
    plan: &Plan,
) -> Vec<String> {
    let mut notes = row.map_or_else(Vec::new, |row| in_the_way(host, gathered, row));
    notes.extend(super::left_out(skipped));
    if let Some(row) = row.filter(|row| row.state == "running") {
        let closed = super::closed_to(host, row.https.is_some(), rows, plan, row);
        notes.extend(
            closed
                .into_iter()
                .map(|(network, why)| format!("the network {network} is not joined: {why}")),
        );
    }
    notes
}

/// Looks, and changes nothing: not the gateway, and not the data folder.
///
/// # Errors
/// When the store or the plain file cannot be used.
pub fn status<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
) -> Result<Status, GatewayError> {
    let state = file::read(host, data).map_err(GatewayError::File)?;
    let gathered = match Store::existing(data)? {
        Some(store) => gather(&store, projects, true, None)?,
        None => Gathered::empty(),
    };
    let mut why = None;
    let mut skipped = 0;
    let mut rows = Vec::new();
    let mut containers = None;
    if state.installed {
        let looked = docker::containers(host).and_then(|(all, unread)| {
            let seen = looked_at(host, &all, &gathered)?;
            Ok((all, unread, seen))
        });
        match looked {
            Ok((all, unread, seen)) => {
                (rows, containers) = (all, Some(seen));
                skipped = unread;
            }
            Err(error) => why = Some(error),
        }
    }
    let row = rows.iter().find(|row| row.name == docker::NAME);
    let gateway = match row {
        _ if !state.installed => GatewayState::NotInstalled,
        _ if why.is_some() => GatewayState::Unknown,
        None => GatewayState::Missing,
        Some(row) if Some(row.mark.as_str()) != docker::mark_of(data) => GatewayState::Foreign,
        Some(row) if row.state == "running" => GatewayState::Running,
        Some(_) => GatewayState::Stopped,
    };
    let plan = super::decided(&gathered, containers.as_deref(), skipped);
    let https = match row {
        Some(row) => row.https,
        None => NonZeroU16::new(state.https_port).filter(|_| state.public),
    };
    let wanted = row
        .and_then(|row| row.address)
        .filter(|_| gateway == GatewayState::Running)
        .map(|address| config(address, &plan, https, &gathered.certificates, &state));
    let applied = match wanted {
        Some(wanted) => match docker::running(host) {
            Ok(running) => Some(running == wanted),
            Err(error) => {
                why = Some(error);
                None
            }
        },
        None => None,
    };
    let public = gateway == GatewayState::Running && https.is_some();
    let clock = host.now();
    let lately = gathered
        .certificates
        .values()
        .filter_map(|one| one.given)
        .filter(|at| clock.saturating_sub(*at) < HOUR)
        .count();
    let now = Now {
        gateway,
        row,
        applied,
        state: &state,
        https,
        certificates: &gathered.certificates,
        lately,
        // Without it a failure is only a wait; nothing else depends on it.
        log: if public {
            docker::log(host).unwrap_or_default()
        } else {
            String::new()
        },
    };
    if public {
        look_up(projects, &gathered, &plan, &now);
    }
    let addresses = plan
        .addresses
        .iter()
        .map(|one| view(host, projects, &plan, one, &now))
        .collect();
    let notes = notes_of(host, &gathered, row, (&rows, skipped), &plan);
    let images: BTreeSet<&str> = row.iter().map(|row| row.image.as_str()).collect();
    Ok(Status {
        format: 1,
        gateway: Gateway {
            state: gateway,
            port: state.port,
            public: https.is_some(),
            https_port: https.map(NonZeroU16::get),
            current: row.map(|_| images.contains(docker::IMAGE)),
            refused: state
                .refused
                .as_ref()
                .map(|refused| refused.message.clone().into()),
            detail: why.map(ProgramText::from),
        },
        addresses,
        notes,
    })
}

impl Status {
    /// Whether something must be fixed. Without a gateway only the names themselves can be wrong.
    #[must_use]
    pub fn broken(&self) -> bool {
        matches!(
            self.gateway.state,
            GatewayState::Stopped | GatewayState::Missing | GatewayState::Foreign
        ) || self.gateway.refused.is_some()
            || !self.notes.is_empty()
            || self.addresses.iter().any(|one| {
                one.state.broken()
                    && (self.gateway.state != GatewayState::NotInstalled
                        || one.state != AddressState::GatewayDown)
            })
    }

    /// The status for a terminal.
    #[must_use]
    pub fn text(&self) -> String {
        let port = self.gateway.port;
        let mut text = match self.gateway.state {
            GatewayState::NotInstalled => {
                "There is no gateway. `orcargo gateway install` makes one.".to_owned()
            }
            GatewayState::Running => match self.gateway.https_port {
                Some(https) => {
                    format!("The gateway runs and is public, on ports {port} and {https}.")
                }
                None => format!("The gateway runs, on 127.0.0.1 and ::1, port {port}."),
            },
            GatewayState::Stopped => {
                "The gateway is there and does not run. `orcargo gateway install` makes it anew."
                    .to_owned()
            }
            GatewayState::Missing => {
                "The gateway is gone. `orcargo gateway install` makes it again.".to_owned()
            }
            GatewayState::Foreign => format!(
                "A container called `{}` is not this data folder's gateway; it is left alone.",
                docker::NAME
            ),
            GatewayState::Unknown => "Docker could not be asked about the gateway.".to_owned(),
        };
        // Writing to a String cannot fail.
        if let Some(why) = &self.gateway.detail {
            let _: std::fmt::Result = write!(text, "\n{why}");
        }
        if self.gateway.current == Some(false) {
            let public = if self.gateway.public { " --public" } else { "" };
            let _: std::fmt::Result = write!(
                text,
                "\nA newer Caddy is ready: `orcargo gateway install{public}` takes it."
            );
        }
        if let Some(why) = &self.gateway.refused {
            let _: std::fmt::Result = write!(
                text,
                "\nIt refused the last configuration and keeps the one before: {why}"
            );
        }
        text.push('\n');
        if self.addresses.is_empty() {
            text.push_str(
                "\nNo address yet: add `routes` to an orcargo.yaml, or `orcargo gateway add`.\n",
            );
        } else {
            text.push('\n');
        }
        let wide = self.addresses.iter().map(|one| one.url.len()).max();
        let wide = wide.unwrap_or(0);
        for one in &self.addresses {
            let stack = &one.stack;
            let _: std::fmt::Result = write!(
                text,
                "  {:wide$}  {} {} ({}) {}:{}  {}",
                one.url,
                stack.number,
                stack.name,
                stack.environment,
                one.service,
                one.port,
                one.state.words(),
            );
            if let Some(by) = &one.taken_by {
                let _: std::fmt::Result = write!(text, " by {} ({})", by.name, by.environment);
            }
            if let Some(read) = &one.decoded {
                let _: std::fmt::Result = write!(text, " [the name reads {read}]");
            }
            if let Some(why) = &one.detail {
                let _: std::fmt::Result = write!(text, ": {why}");
            }
            if let Some(certificate) = &one.certificate {
                let _: std::fmt::Result = write!(text, "; certificate {certificate}");
            }
            text.push('\n');
            for record in &one.record {
                let _: std::fmt::Result = writeln!(text, "  {:wide$}  make: {record}", "");
            }
        }
        for note in &self.notes {
            let _: std::fmt::Result = write!(text, "\n{note}\n");
        }
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn why_a_certificate_failed_is_the_last_error_about_that_name() {
        let log = concat!(
            r#"{"level":"error","logger":"tls.obtain","identifier":"shop.example.com","error":"old"}"#,
            "\n",
            r#"{"level":"error","logger":"tls.obtain","identifier":"shop.example.com","error":"HTTP 403 unauthorized"}"#,
            "\n",
            r#"{"level":"error","logger":"tls.obtain","identifier":"blog.example.com","error":"other"}"#,
            "\n",
            r#"{"level":"info","logger":"tls.obtain","identifier":"shop.example.com","error":"not one"}"#,
            "\nnot json\n",
        );
        assert_eq!(
            failure(log, "shop.example.com").as_deref(),
            Some("HTTP 403 unauthorized")
        );
        assert_eq!(failure(log, "other.example.com"), None);
    }

    #[test]
    fn a_failure_before_a_certificate_that_was_given_says_nothing() {
        let log = concat!(
            r#"{"level":"error","logger":"tls.obtain","identifier":"shop.example.com","error":"refused"}"#,
            "\n",
            r#"{"level":"info","logger":"tls.obtain","msg":"certificate obtained successfully","identifier":"shop.example.com"}"#,
            "\n",
        );
        assert_eq!(failure(log, "shop.example.com"), None);
        let renewal = r#"{"level":"error","logger":"tls.renew","identifier":"shop.example.com","error":"later"}"#;
        assert_eq!(
            failure(&format!("{log}{renewal}"), "shop.example.com").as_deref(),
            Some("later")
        );
        // A new configuration that breaks off an order is no failure of the authority.
        let broken_off = r#"{"level":"error","logger":"tls.obtain","identifier":"shop.example.com","error":"performing request: context canceled"}"#;
        assert_eq!(failure(broken_off, "shop.example.com"), None);
        assert_eq!(
            failure(&format!("{renewal}\n{broken_off}"), "shop.example.com").as_deref(),
            Some("later")
        );
    }
}
