//! `orcargo gateway status`: the gateway, and each address. It changes nothing.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;

use super::plan::{self, Address, Plan, Standing};
use super::{
    caddy, config, docker, file, gather, looked_at, url, way, GatewayError, Gathered, Projects,
};
use crate::machine::Machine;
use crate::probe::message_of;
use crate::settings::Settings;
use crate::store::{Number, Store};
use crate::text::ProgramText;

const PROBE: Duration = Duration::from_secs(10);
/// Names that are asked at once.
const AT_ONCE: usize = 8;
/// Seconds in which the page's list asks its names; who is not reached by then is not known. A visit that began in time
/// still ends, so the list takes a few seconds more at most.
const FOR_THE_PAGE: u64 = 15;
/// The same for `orcargo gateway status`, where somebody waits for every name: enough for as many as a machine may have,
/// when none of them answers.
const FOR_A_TERMINAL: u64 = 120;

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
            Self::Works | Self::Stopped | Self::Waiting | Self::Unknown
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

/// Asks the address through the gateway, as a visitor would.
fn visit(host: &dyn Machine, name: &str, port: u16) -> (AddressState, Option<String>) {
    let header = format!("Host: {name}");
    let address = format!("http://127.0.0.1:{port}/");
    let args = [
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
        "--header",
        &header,
        "--url",
        &address,
    ];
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
        Ok(output) => (
            AddressState::Unknown,
            Some(message_of(&Settings::default(), &output.stderr)),
        ),
        Err(error) => (AddressState::Unknown, Some(error.to_string())),
    }
}

/// What the gateway is doing with what the plan asks.
struct Now<'a> {
    gateway: GatewayState,
    row: Option<&'a docker::Row>,
    /// Whether Caddy runs what the plan asks for; nothing when it does not say.
    applied: Option<bool>,
    state: &'a file::State,
}

/// What became of asking one name, in the order in which the next look takes them up.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Came {
    /// It said how it stands, which costs little to ask again.
    Answered,
    /// The time ran out before it.
    NotReached,
    /// It was waited for in vain, so it goes behind those that wait for their turn.
    NoAnswer,
}

/// The order in which one look after another asks the names, so that those that do not answer cannot keep the others
/// from ever being asked. Who looks again and again keeps it.
#[derive(Debug, Default)]
pub struct Turns(Vec<String>);

impl Turns {
    /// Where a name stands; one that was never here is asked first.
    fn place(&self, name: &str) -> usize {
        let place = self.0.iter().position(|one| one == name);
        place.map_or(0, |place| place + 1)
    }
}

/// Asks each of these names through the gateway, a few at once and in this order, for `seconds` in all, and writes on it
/// how it stands.
fn visit_all(
    host: &(dyn Machine + Sync),
    port: u16,
    seconds: u64,
    views: Vec<(&mut View, &mut Came)>,
) {
    let end = host.now().saturating_add(seconds);
    let at_once = AT_ONCE.min(views.len());
    let queue = Mutex::new(views.into_iter());
    std::thread::scope(|scope| {
        for _ in 0..at_once {
            scope.spawn(|| loop {
                // The time is read while the queue is held, so that the first name is always asked.
                let next = {
                    let mut queue = queue.lock().unwrap_or_else(PoisonError::into_inner);
                    queue.next().map(|next| (next, host.now() < end))
                };
                let Some(((view, came), in_time)) = next else {
                    break;
                };
                let (state, why) = if in_time {
                    visit(host, &view.name, port)
                } else {
                    let why = format!(
                        "it was not asked: the names before it took the {seconds} seconds that one list has"
                    );
                    (AddressState::Unknown, Some(why))
                };
                *came = match state {
                    _ if !in_time => Came::NotReached,
                    AddressState::Unknown => Came::NoAnswer,
                    _ => Came::Answered,
                };
                view.state = state;
                view.detail = why.map(ProgramText::from);
            });
        }
    });
}

/// An address as the plan and the gateway have it, and whether its name must still be asked.
fn view(plan: &Plan, one: &Address, now: &Now<'_>) -> (View, Option<Came>) {
    let held = plan
        .held
        .iter()
        .find(|held| held.name == one.claim.name && held.stack == Some(one.stack.number));
    let joined = || {
        let has = |network: &String| now.row.is_some_and(|row| row.networks.contains(network));
        held.is_some_and(|held| held.upstreams.iter().all(|up| has(&up.network)))
    };
    let mut taken_by = None;
    let mut detail = None;
    let mut ask = None;
    let state = match &one.standing {
        Standing::Taken(by) => {
            taken_by = Some(named(by));
            AddressState::NameTaken
        }
        Standing::Free => AddressState::NameFree,
        Standing::TooMany => AddressState::TooMany,
        Standing::NoService => AddressState::NoService,
        Standing::NotReachable(why) => {
            detail = Some(why.clone());
            AddressState::NotReachable
        }
        _ if now.gateway == GatewayState::Unknown => AddressState::Unknown,
        _ if now.gateway != GatewayState::Running => AddressState::GatewayDown,
        Standing::Unknown(why) => {
            detail = Some(why.clone());
            AddressState::Unknown
        }
        Standing::Stopped => AddressState::Stopped,
        Standing::Running => match now.applied {
            Some(true) if joined() => {
                ask = Some(Came::NotReached);
                AddressState::Unknown
            }
            None => AddressState::Unknown,
            Some(_) if now.state.refused.is_some() => AddressState::Refused,
            Some(_) => AddressState::Waiting,
        },
    };
    let view = View {
        id: one.claim.added,
        name: one.claim.name.to_string(),
        decoded: one.claim.name.decoded(),
        url: url(&one.claim.name, now.state.port),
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
        detail: detail.map(ProgramText::from),
    };
    (view, ask)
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

/// Looks, and changes nothing: not the gateway, and not the data folder. It takes the time that asking the names needs,
/// up to two minutes.
///
/// # Errors
/// When the store or the plain file cannot be used.
pub fn status<M: Machine + Send + 'static>(
    data: &Path,
    host: &(dyn Machine + Sync),
    projects: &mut Projects<M>,
) -> Result<Status, GatewayError> {
    look(data, host, projects, FOR_A_TERMINAL, &mut Turns::default())
}

/// As [`status`], for one who cannot wait and looks again: names are asked for a few seconds, and `turns` says which come
/// first. The rest are not known this time.
///
/// # Errors
/// As [`status`].
pub fn status_in_turns<M: Machine + Send + 'static>(
    data: &Path,
    host: &(dyn Machine + Sync),
    projects: &mut Projects<M>,
    turns: &mut Turns,
) -> Result<Status, GatewayError> {
    look(data, host, projects, FOR_THE_PAGE, turns)
}

fn look<M: Machine + Send + 'static>(
    data: &Path,
    host: &(dyn Machine + Sync),
    projects: &mut Projects<M>,
    seconds: u64,
    turns: &mut Turns,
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
    let plan = plan::decide(&gathered.stacks, containers.as_deref(), &gathered.held);
    let wanted = row
        .and_then(|row| row.address)
        .filter(|_| gateway == GatewayState::Running)
        .map(|address| config(address, &plan));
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
    let now = Now {
        gateway,
        row,
        applied,
        state: &state,
    };
    let mut views: Vec<_> = plan
        .addresses
        .iter()
        .map(|one| view(&plan, one, &now))
        .collect();
    let mut to_ask: Vec<_> = views
        .iter_mut()
        .filter_map(|(view, ask)| ask.as_mut().map(|came| (view, came)))
        .collect();
    to_ask.sort_by_key(|(view, _)| turns.place(&view.name));
    visit_all(host, state.port, seconds, to_ask);
    let mut next: Vec<_> = views
        .iter()
        .filter_map(|(view, came)| came.map(|came| (came, turns.place(&view.name), &view.name)))
        .collect();
    next.sort_unstable();
    *turns = Turns(next.into_iter().map(|(_, _, name)| name.clone()).collect());
    let addresses = views.into_iter().map(|(view, _)| view).collect();
    let mut notes = row.map_or_else(Vec::new, |row| in_the_way(host, &gathered, row));
    notes.extend(super::left_out(skipped));
    let images: BTreeSet<&str> = row.iter().map(|row| row.image.as_str()).collect();
    Ok(Status {
        format: 1,
        gateway: Gateway {
            state: gateway,
            port: state.port,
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
            GatewayState::Running => {
                format!("The gateway runs, on 127.0.0.1 and ::1, port {port}.")
            }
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
            text.push_str("\nA newer Caddy is ready: `orcargo gateway install` takes it.");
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
            text.push('\n');
        }
        for note in &self.notes {
            let _: std::fmt::Result = write!(text, "\n{note}\n");
        }
        text
    }
}
