//! Names for stacks: one Caddy container for the machine takes the visitors and passes them on.
//! Orcargo writes its configuration and never carries traffic itself. `docs/addresses.md` holds the
//! rules.
//!
//! [`plan`], [`caddy`] and [`leads`] decide without touching anything. One function, [`apply`], does what they
//! decide, for `serve` and for the commands, under one lock.

pub mod caddy;
mod commands;
pub mod docker;
pub mod file;
mod follow;
pub mod leads;
pub mod name;
pub mod plan;
mod projects;
mod status;
pub mod way;

use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, BTreeSet};
use std::hash::{Hash as _, Hasher as _};
use std::io::ErrorKind;
use std::net::Ipv4Addr;
use std::num::NonZeroU16;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;
use thiserror::Error;

use crate::config::Stack;
use crate::lock::{self, LockError};
use crate::machine::Machine;
use crate::report::Outcome;
use crate::stacks::{self, ListError, Listed};
use crate::store::{AccessError, Added, Certificate, Number, Store, StoreError};
pub use commands::{
    add, authorities, certificates, findings, forget_added, give, install, keep_added, keep_given,
    leave_stack, remove, remove_address, running, Install, New, Still,
};
pub(crate) use commands::{of_names, CERTIFICATES, RUNNING};
pub use follow::follow;
use leads::{Leads, Listens};
use name::Name;
use plan::{Claim, Container, Held, Plan, StackRef, Standing, PER_MACHINE, PER_STACK};
pub use projects::Projects;
pub use status::{status, status_in_turns, AddressState, GatewayState, Status, Turns, View};

/// The port of a gateway that none was given for.
const PORT: u16 = 80;
const HTTPS_PORT: u16 = 443;
/// At most so many names that have no certificate yet are given to Caddy in an hour, so that one
/// stack cannot use up what a certificate authority allows.
const NEW_IN_AN_HOUR: usize = 10;
const HOUR: u64 = 3600;
/// A configuration that was refused is tried again after this long.
const AGAIN: u64 = 60;
/// Without an event of Docker and without a change, Docker is looked at again after this long.
const LOOK: Duration = Duration::from_mins(1);
/// How often containers that change during a load are looked at again.
const ROUNDS: usize = 3;
/// How long a command waits for the dry run of one stack while it holds the lock, and how long
/// `serve` does: a slow one is picked up at a later round, and holds up no other meanwhile.
const DRY_RUN_WAIT: Duration = Duration::from_secs(10);
const DRY_RUN_GLANCE: Duration = Duration::from_secs(2);
/// Why a stack whose Compose file was not read yet is left as it was.
const NOT_YET: &str = "Docker Compose has not answered yet";

/// Why something about the gateway could not be done.
#[derive(Debug, Error)]
pub enum GatewayError {
    /// The store cannot be used.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// Whoever asks for a change may not make it.
    #[error(transparent)]
    Access(#[from] AccessError),
    /// The list cannot be used.
    #[error(transparent)]
    List(#[from] ListError),
    /// A file cannot be locked.
    #[error(transparent)]
    Lock(#[from] LockError),
    /// The plain file of the gateway cannot be used.
    #[error("{0}")]
    File(String),
    /// Docker said no.
    #[error("Docker could not do it: {0}")]
    Docker(String),
    /// A data folder that a label cannot hold.
    #[error("the data folder has a name that is not plain text, which the gateway cannot keep")]
    Folder,
    /// A container, volume or network of our name that somebody else made.
    #[error(
        "there is a {0} called `{name}` that Orcargo did not make; it was left alone. Rename or remove it first",
        name = docker::NAME
    )]
    Foreign(&'static str),
    /// The gateway of another data folder.
    #[error(
        "the gateway of this machine belongs to the data folder {0}; use that one (ORCARGO_DATA, or the same user), \
         or remove it from there with `orcargo gateway remove`"
    )]
    Elsewhere(String),
    /// The volume of a gateway that is gone, of another data folder.
    #[error(
        "the volume `{name}` was left by a gateway of the data folder {0}, which is gone; nothing was changed. If \
         nobody needs it any more, `docker volume rm {name}` removes it",
        name = docker::NAME
    )]
    VolumeElsewhere(String),
    /// Something holds the port.
    #[error(
        "port {port} is taken by {by}; nothing was started. Stop that first, or choose another port with --http-port, or --https-port for https"
    )]
    PortTaken {
        /// The port.
        port: NonZeroU16,
        /// Who holds it.
        by: String,
    },
    /// The person said no, or could not be asked.
    #[error("nothing was changed")]
    NotAgreed,
    /// An address that cannot be added, given or removed.
    #[error("{0}")]
    Address(String),
}

/// What [`apply`] did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Applied {
    /// What was changed.
    pub changes: Vec<String>,
    /// What could not be done, or is not right.
    pub problems: Vec<String>,
    /// Something is only not ready yet, so it is worth to look again soon.
    pub again: bool,
}

/// The line for a configuration that was loaded.
const LOADED: &str = "gave the gateway its new configuration";

/// What one round of `serve` saw, so that the next one asks Docker only when something can be new.
#[derive(Debug, Default)]
pub struct Pace {
    seen: Option<(u64, Instant, Vec<String>)>,
    /// Docker said something happened.
    pub happened: bool,
    /// When a configuration was last loaded.
    loaded: Option<u64>,
}

/// How [`apply`] is to run.
#[derive(Debug)]
pub enum Round<'a> {
    /// For a command: waits for Compose, and looks at Docker.
    Now,
    /// For `serve`: waits for nobody, and leaves Docker alone when nothing can be new.
    Served(&'a mut Pace),
}

/// The addresses of the settings file of a stack of the list.
fn routes(stack: &Stack) -> Vec<Claim> {
    let claims = stack.settings.routes.iter().map(|route| Claim {
        name: route.name.clone(),
        service: route.service.clone(),
        port: route.port,
        added: None,
    });
    claims.collect()
}

fn claim_of(added: &Added) -> Claim {
    Claim {
        name: added.name.clone(),
        service: added.service.clone(),
        port: added.port,
        added: Some(added.number),
    }
}

/// What the list, the settings files, the database and Compose say now.
struct Gathered {
    stacks: Vec<plan::Stack>,
    held: Vec<Held>,
    certificates: BTreeMap<Name, Certificate>,
    /// The stacks with a name, as they are used.
    used: Vec<(Number, Arc<Stack>)>,
}

impl Gathered {
    fn empty() -> Self {
        Self {
            stacks: Vec::new(),
            held: Vec::new(),
            certificates: BTreeMap::new(),
            used: Vec::new(),
        }
    }

    /// The names of the Compose projects that have addresses.
    fn projects(&self) -> BTreeSet<&str> {
        self.stacks
            .iter()
            .filter_map(|stack| stack.project.as_ref()?.as_ref().ok())
            .map(|project| project.name.as_str())
            .collect()
    }
}

/// With `wait`, every answer of Compose is waited for; without, what is not in yet is not known.
/// `also` is a stack to ask about although it has no name yet.
fn gather<M: Machine + Send + 'static>(
    store: &Store,
    projects: &mut Projects<M>,
    wait: bool,
    also: Option<Number>,
) -> Result<Gathered, StoreError> {
    let held = store.held_names()?;
    let added = store.added_addresses()?;
    let mut gathered = Gathered::empty();
    for listed in stacks::listed(store)? {
        let at = reference(&listed);
        let added: Vec<Claim> = added
            .iter()
            .filter(|one| one.stack == listed.number)
            .map(claim_of)
            .collect();
        let routes = listed.stack.as_ref().map(routes);
        let has_names = also == Some(listed.number)
            || !added.is_empty()
            || routes.as_ref().is_some_and(|all| !all.is_empty())
            || held.iter().any(|one| one.stack == Some(listed.number));
        let why = listed.state.sentence().map(str::to_owned);
        if let Some(stack) = listed.stack.filter(|_| has_names) {
            let stack = Arc::new(stack);
            projects.look(at.number, Arc::clone(&stack));
            gathered.used.push((at.number, stack));
        }
        gathered.stacks.push(plan::Stack {
            at,
            routes,
            added,
            project: why.map(Err),
        });
    }
    if wait {
        projects.wait();
    }
    for stack in &mut gathered.stacks {
        if stack.project.is_none() {
            stack.project = projects.answer(stack.at.number);
        }
    }
    gathered.held = held;
    gathered.certificates = store.certificates()?;
    Ok(gathered)
}

fn reference(listed: &Listed) -> StackRef {
    StackRef {
        number: listed.number,
        name: listed.name.clone(),
        environment: listed.environment.clone(),
        folder: listed.folder.clone(),
    }
}

/// The containers that matter: those of the projects with addresses, and those a name led to.
fn looked_at(
    host: &dyn Machine,
    rows: &[docker::Row],
    gathered: &Gathered,
) -> Result<Vec<Container>, String> {
    let projects = gathered.projects();
    let led: BTreeSet<&str> = gathered
        .held
        .iter()
        .flat_map(|held| &held.upstreams)
        .map(|upstream| upstream.container.as_str())
        .collect();
    let wanted: Vec<&docker::Row> = rows
        .iter()
        .filter(|row| projects.contains(row.project.as_str()) || led.contains(row.id.as_str()))
        .collect();
    docker::look(host, &wanted)
}

/// Whether a gateway serves this name: a public one no `.localhost` name, a local one no other.
fn served(name: &Name, public: bool) -> bool {
    name.is_local() != public
}

/// Whether the name has, or is to get, a certificate.
fn given(certificates: &BTreeMap<Name, Certificate>, name: &Name) -> bool {
    certificates
        .get(name)
        .is_some_and(|one| one.given.is_some())
}

/// The configuration that the plan asks for. `https` is the port of a public gateway.
fn config(
    listen: Ipv4Addr,
    plan: &Plan,
    https: Option<NonZeroU16>,
    certificates: &BTreeMap<Name, Certificate>,
    state: &file::State,
) -> Value {
    let routes: Vec<caddy::Route<'_>> = plan
        .held
        .iter()
        .filter(|held| held.stack.is_some() && served(&held.name, https.is_some()))
        .map(|held| caddy::Route {
            name: &held.name,
            upstreams: &held.upstreams,
            port: held.port,
        })
        .collect();
    let public = https.map(|https| caddy::Public {
        https_port: https.get(),
        certificates: routes
            .iter()
            .map(|route| route.name)
            .filter(|name| given(certificates, name))
            .collect(),
        email: state.email.as_deref(),
        question: state.question.as_ref(),
    });
    caddy::config(listen, &routes, public.as_ref())
}

fn holders(
    plan: &Plan,
    stacks: &[plan::Stack],
    certificates: &BTreeMap<Name, Certificate>,
) -> Vec<file::Holder> {
    plan.held
        .iter()
        .filter_map(|held| {
            let stack = stacks
                .iter()
                .find(|stack| Some(stack.at.number) == held.stack)?;
            Some(file::Holder {
                name: held.name.clone(),
                stack: stack.at.name.clone(),
                environment: stack.at.environment.clone(),
                folder: stack.at.folder.clone(),
                certificate: given(certificates, &held.name),
                given: certificates.get(&held.name).and_then(|one| one.given),
            })
        })
        .collect()
}

/// Why a gateway of this kind does not serve a name, when it does not.
fn unserved(name: &Name, public: bool) -> Option<&'static str> {
    if served(name, public) {
        None
    } else if public {
        Some("a public gateway serves no `.localhost` names")
    } else {
        Some("a public name needs `orcargo gateway install --public`")
    }
}

/// The public names that a person spoke for, or that lead here, are given to Caddy, a few in an
/// hour. The others are looked up. Says what still waits, and whether a name was given.
fn give_certificates<M: Machine + Send + 'static>(
    host: &dyn Machine,
    store: &mut Store,
    projects: &mut Projects<M>,
    gathered: &mut Gathered,
    plan: &Plan,
    ask: &Asking<'_>,
) -> Result<(Vec<String>, bool), StoreError> {
    let waits: Vec<(&Name, &Arc<Stack>, bool)> = plan
        .held
        .iter()
        .filter(|held| !held.name.is_local() && !given(&gathered.certificates, &held.name))
        .filter_map(|held| {
            let (_, stack) = gathered
                .used
                .iter()
                .find(|(number, _)| Some(*number) == held.stack)?;
            let told = gathered
                .certificates
                .get(&held.name)
                .is_some_and(|one| one.told);
            Some((&held.name, stack, told))
        })
        .collect();
    for (name, stack, told) in &waits {
        if !told {
            projects.lead(name, stack, ask.question, ask.gateway);
        }
    }
    if ask.wait {
        projects.wait_for_names(Duration::MAX);
    }
    let now = host.now();
    let mut lately = gathered
        .certificates
        .values()
        .filter_map(|one| one.given)
        .filter(|at| within(now, *at, HOUR))
        .count();
    let mut lines = Vec::new();
    let mut any = false;
    for (name, _, told) in waits {
        let leads = if told {
            Some(Leads::Here)
        } else {
            projects.leads(name)
        };
        let line = match leads {
            Some(Leads::Here) if lately < NEW_IN_AN_HOUR => {
                store.change(|change| change.give_certificate(name, now))?;
                gathered.certificates.entry(name.clone()).or_default().given = Some(now);
                lately += 1;
                any = true;
                continue;
            }
            Some(Leads::Here) => format!(
                "{name} waits for a certificate: {NEW_IN_AN_HOUR} new names were given one in the last hour"
            ),
            Some(Leads::NotYet { why, records }) => {
                format!("{name} waits for DNS: {why}. Make: {}", in_a_line(&records))
            }
            Some(Leads::NotKnown { why, records }) => format!(
                "whether {name} leads here is not known: {why}. The record it needs: {}. If it does, `orcargo gateway \
                 add <stack> {name} --service <service> --port <port> --leads-here` says so",
                in_a_line(&records)
            ),
            None => continue,
        };
        lines.push(line);
    }
    Ok((lines, any))
}

/// Records on one line, as a sentence names them.
fn in_a_line(records: &[leads::Record]) -> String {
    let all: Vec<String> = records.iter().map(ToString::to_string).collect();
    all.join(", ")
}

/// What is needed to look up names.
struct Asking<'a> {
    question: Option<&'a file::Question>,
    gateway: Listens,
    /// Whether to wait for the answers.
    wait: bool,
}

/// Where the gateway of this row takes its visitors.
fn listens(row: Option<&docker::Row>) -> Listens {
    Listens {
        ipv6: row.is_some_and(|row| row.ports.contains("[::]:")),
        on_80: row.is_some_and(|row| row.port.is_some_and(|port| port.get() == 80)),
    }
}

/// What is to be, by the containers that were seen and the number of those that could not be read.
fn decided(gathered: &Gathered, containers: Option<&[Container]>, unread: usize) -> Plan {
    let plan = plan::decide(&gathered.stacks, containers, &gathered.held);
    if unread > 0 {
        plan.with_unread(&gathered.held)
    } else {
        plan
    }
}

/// What to say when lines of `docker ps` could not be read.
fn left_out(unread: usize) -> Option<String> {
    (unread > 0).then(|| {
        format!("{unread} line(s) of `docker ps` could not be read; those containers were left out")
    })
}

/// What is wrong with the addresses of a plan, one sentence each. What is only not running is not
/// wrong.
fn troubles(plan: &Plan, public: Option<bool>) -> Vec<String> {
    plan.addresses
        .iter()
        .filter_map(|one| {
            let (name, stack) = (&one.claim.name, &one.stack);
            let why = match &one.standing {
                Standing::Taken(by) => {
                    format!("{} ({}) has the name already", by.name, by.environment)
                }
                Standing::Free => format!(
                    "the name is free; `orcargo gateway give {name} {}` gives it to this stack",
                    stack.number
                ),
                Standing::TooMany => {
                    format!("a stack has at most {PER_STACK} names, and the machine {PER_MACHINE}")
                }
                Standing::NoService => {
                    format!("the Compose file has no service `{}`", one.claim.service)
                }
                Standing::NotReachable(why) => why.clone(),
                Standing::Unknown(why) if why != NOT_YET => format!("left as it was: {why}"),
                Standing::Unknown(_) | Standing::Stopped | Standing::Running => {
                    unserved(name, public?)?.to_owned()
                }
            };
            Some(format!(
                "{name} of {} ({}): {why}",
                stack.name, stack.environment
            ))
        })
        .collect()
}

/// A short form of everything that was wanted, and of the answers about names, to see whether it
/// changed.
fn fingerprint<M: Machine + Send + 'static>(
    gathered: &Gathered,
    projects: &Projects<M>,
    state: &file::State,
) -> u64 {
    let mut hasher = DefaultHasher::new();
    let leads: Vec<_> = gathered
        .held
        .iter()
        .map(|held| projects.leads(&held.name))
        .collect();
    format!(
        "{:?}{:?}{:?}{leads:?}{state:?}",
        gathered.stacks, gathered.held, gathered.certificates
    )
    .hash(&mut hasher);
    hasher.finish()
}

/// Does what the list and the settings ask: decides who holds each name, joins the networks the
/// gateway lacks, gives Caddy the configuration when it runs another one, and leaves the networks
/// nothing needs. Without a gateway only the names are decided.
///
/// # Errors
/// When the store or the plain file cannot be used. What Docker or Caddy refuses is a problem in
/// the answer.
pub fn apply<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
    round: Round<'_>,
) -> Result<Applied, GatewayError> {
    let mut applied = Applied::default();
    let Some(store) = Store::existing(data)? else {
        return Ok(applied);
    };
    // A command waits for Compose before it takes the lock, so that a slow stack holds up no other.
    if matches!(round, Round::Now) {
        gather(&store, projects, true, None)?;
    }
    let _lock = lock::gateway(data)?;
    let Some(mut store) = Store::existing(data)? else {
        return Ok(applied);
    };
    let before = file::read(host, data).map_err(GatewayError::File)?;
    let mut state = before.clone();
    let wait = matches!(round, Round::Now);
    let mut gathered = gather(&store, projects, wait, None)?;
    let mut pace = match round {
        Round::Now => None,
        Round::Served(pace) => Some(pace),
    };
    if let Some(pace) = pace.as_deref_mut() {
        let key = fingerprint(&gathered, projects, &state);
        let happened = std::mem::take(&mut pace.happened);
        if let Some((seen, at, problems)) = &pace.seen {
            if !happened && *seen == key && at.elapsed() < LOOK {
                applied.problems.clone_from(problems);
                return Ok(applied);
            }
        }
    }
    if state.installed {
        let round = Carried {
            data,
            host,
            wait,
            loaded: pace.as_ref().and_then(|pace| pace.loaded),
            store: &mut store,
            gathered: &mut gathered,
            state: &mut state,
            applied: &mut applied,
        };
        if let Err(why) = round.out(projects)? {
            applied.problems.push(why);
        }
    } else {
        let plan = plan::decide(&gathered.stacks, None, &gathered.held);
        keep(&mut store, &mut gathered, &plan)?;
        state.names = holders(&plan, &gathered.stacks, &gathered.certificates);
    }
    if state != before {
        file::write(host, data, &state).map_err(GatewayError::File)?;
    }
    if let Some(pace) = pace {
        if applied.changes.iter().any(|change| change == LOADED) {
            pace.loaded = Some(host.now());
        }
        let key = fingerprint(&gathered, projects, &state);
        pace.seen = (!applied.again).then(|| (key, Instant::now(), applied.problems.clone()));
    }
    Ok(applied)
}

/// Writes who holds which name, when that changed.
fn keep(store: &mut Store, gathered: &mut Gathered, plan: &Plan) -> Result<(), StoreError> {
    if plan.held != gathered.held {
        store.change(|change| change.hold_names(&plan.held))?;
        gathered.held.clone_from(&plan.held);
    }
    Ok(())
}

/// The gateway of this data folder when it runs, or why nothing can be given to it.
fn ours<'a>(data: &Path, rows: &'a [docker::Row]) -> Result<(&'a docker::Row, Ipv4Addr), String> {
    let gateway = rows
        .iter()
        .find(|row| row.name == docker::NAME)
        .ok_or("the gateway is not there; `orcargo gateway install` makes it again")?;
    if Some(gateway.mark.as_str()) != docker::mark_of(data) {
        return Err(
            "the gateway of this machine belongs to another data folder, or is not Orcargo's; nothing was changed"
                .to_owned(),
        );
    }
    if gateway.state != "running" {
        return Err(format!(
            "the gateway does not run ({}); `orcargo gateway install` starts it",
            gateway.state
        ));
    }
    let address = gateway.address.ok_or(
        "the gateway does not say where it listens; `orcargo gateway install` makes it anew",
    )?;
    Ok((gateway, address))
}

/// The part of [`apply`] that changes the gateway itself.
struct Carried<'a> {
    data: &'a Path,
    host: &'a dyn Machine,
    wait: bool,
    /// When `serve` last loaded a configuration.
    loaded: Option<u64>,
    store: &'a mut Store,
    gathered: &'a mut Gathered,
    state: &'a mut file::State,
    applied: &'a mut Applied,
}

impl Carried<'_> {
    fn look(&self) -> Result<(Vec<docker::Row>, usize, Vec<Container>), String> {
        let ask = |why| format!("cannot ask Docker: {why}");
        let (rows, unread) = docker::containers(self.host).map_err(ask)?;
        let containers = looked_at(self.host, &rows, self.gathered).map_err(ask)?;
        Ok((rows, unread, containers))
    }

    /// The containers are looked at once more after a load, and it starts again when they changed
    /// meanwhile, or when a name was given a certificate.
    fn out<M: Machine + Send + 'static>(
        self,
        projects: &mut Projects<M>,
    ) -> Result<Result<(), String>, GatewayError> {
        let limit = if self.wait {
            DRY_RUN_WAIT
        } else {
            DRY_RUN_GLANCE
        };
        let mut seen = match self.look() {
            Ok(seen) => seen,
            Err(why) => return Ok(Err(why)),
        };
        // What waits for DNS or a certificate, from the last time the names were looked at.
        let mut waiting = Vec::new();
        for round in 0..ROUNDS {
            let (rows, unread, containers) = &seen;
            let plan = decided(self.gathered, Some(containers), *unread);
            keep(self.store, self.gathered, &plan)?;
            // Before the gateway itself is looked at: the alerts are to know the names of one that stopped.
            self.state.names = holders(&plan, &self.gathered.stacks, &self.gathered.certificates);
            let (gateway, address) = match ours(self.data, rows) {
                Ok(ours) => ours,
                Err(why) => {
                    self.applied.problems = troubles(&plan, None);
                    return Ok(Err(why));
                }
            };
            let public = gateway.https.is_some();
            self.applied.problems = troubles(&plan, Some(public));
            self.applied.problems.extend(left_out(*unread));
            self.applied.problems.append(&mut waiting.clone());
            let asked = (&*self.gathered, &mut *projects, limit);
            let (closed, said) = closed_to(self.host, public, rows, &plan, gateway);
            let said = said.map(|said| format!("asked which names containers take: {said}"));
            self.applied.problems.extend(said);
            let joined = join(self.host, gateway, &plan, asked, &closed, self.applied);
            report(&joined, &closed, self.applied);
            let wanted = config(
                address,
                &plan,
                gateway.https,
                &self.gathered.certificates,
                self.state,
            );
            if let Some(https) = gateway
                .https
                .filter(|_| loaded_just(self.host, self.loaded))
            {
                if put_off(self.host, https.get(), &self.gathered.certificates, &wanted) {
                    self.applied.again = true;
                    self.applied.problems.push(
                        "the new configuration waits a moment, so that the certificate being asked for is not \
                         broken off"
                            .to_owned(),
                    );
                    break;
                }
            }
            let loaded = match hand(self.host, &gateway.id, &wanted, self.state, self.applied) {
                Ok(loaded) => loaded,
                // The old configuration runs on, and may need the networks the new one does not.
                Err(why) => return Ok(Err(why)),
            };
            if public && round == 0 {
                let asking = Asking {
                    question: self.state.question.as_ref(),
                    gateway: listens(Some(gateway)),
                    wait: self.wait,
                };
                let (lines, any) = give_certificates(
                    self.host,
                    self.store,
                    projects,
                    self.gathered,
                    &plan,
                    &asking,
                )?;
                waiting = lines;
                if any {
                    // The networks joined just now are part of what there is.
                    match self.look() {
                        Ok(again) => seen = again,
                        Err(why) => return Ok(Err(why)),
                    }
                    continue;
                }
                self.applied.problems.append(&mut waiting.clone());
            }
            if loaded {
                match self.look() {
                    Ok(again) => seen = again,
                    Err(why) => return Ok(Err(why)),
                }
                let after = decided(self.gathered, Some(&seen.2), seen.1);
                if after.held != plan.held {
                    continue;
                }
            }
            leave(self.host, &joined, &plan, public, self.applied);
            break;
        }
        Ok(Ok(()))
    }
}

/// The names a public gateway asks for certificates at. It asks Docker's DNS, which answers with a
/// container of a network it is in before it asks the world.
const AUTHORITIES: [&str; 3] = [
    "acme-v02.api.letsencrypt.org",
    "acme.zerossl.com",
    "api.zerossl.com",
];

/// The networks the gateway must not join, each with why.
type Closed = BTreeMap<String, String>;

/// Which of these networks hold a container that takes the name of a certificate authority.
fn closed(
    host: &dyn Machine,
    rows: &[docker::Row],
    networks: &BTreeSet<&str>,
) -> Result<Closed, String> {
    let there: Vec<&docker::Row> = rows
        .iter()
        .filter(|row| row.name != docker::NAME)
        .filter(|row| matches!(row.state.as_str(), "running" | "restarting" | "paused"))
        .filter(|row| {
            let mut its = row.networks.iter();
            its.any(|network| networks.contains(network.as_str()))
        })
        .collect();
    let taken = docker::names(host, &there)?;
    let authority = |name: &str| {
        let name = name.trim_end_matches('.').to_ascii_lowercase();
        AUTHORITIES.contains(&name.as_str())
    };
    Ok(taken
        .into_iter()
        .filter(|(_, network, name)| networks.contains(network.as_str()) && authority(name))
        .map(|(container, network, name)| {
            let why = format!(
                "{container} answers to the name {name} in the network {network}, so requests for certificates go \
                 there; remove that alias or container"
            );
            (network, why)
        })
        .collect())
}

/// The networks of a plan, and those the gateway is in.
fn all_networks<'a>(plan: &'a Plan, gateway: &'a docker::Row) -> BTreeSet<&'a str> {
    plan.held
        .iter()
        .flat_map(|held| &held.upstreams)
        .map(|upstream| upstream.network.as_str())
        .chain(gateway.networks.iter().map(String::as_str))
        .collect()
}

/// Says which of the networks the gateway is in are closed. It stays in them: leaving could take a
/// running site down, of another stack too, for a certificate that may not be due for weeks.
fn report(joined: &BTreeSet<String>, closed: &Closed, applied: &mut Applied) {
    for (network, why) in closed {
        if joined.contains(network) {
            applied.problems.push(format!(
                "{why}; the gateway stays in that network, so that what it serves there runs on"
            ));
        }
    }
}

/// How long `serve` leaves between two loads while a first certificate is asked for, and how long
/// after a name was given to Caddy that counts.
const APART: u64 = 20;
const ORDER: u64 = 10 * 60;

/// The networks a gateway must not join. Unless it can be told whose names are in a network, a
/// public gateway joins none. Docker's own words about that come apart from the reasons, which a
/// viewer of the panel reads.
fn closed_to(
    host: &dyn Machine,
    public: bool,
    rows: &[docker::Row],
    plan: &Plan,
    gateway: &docker::Row,
) -> (Closed, Option<String>) {
    if !public {
        return (Closed::new(), None);
    }
    let networks = all_networks(plan, gateway);
    match closed(host, rows, &networks) {
        Ok(closed) => (closed, None),
        Err(said) => {
            let why = "cannot tell which names its containers take";
            let closed = networks
                .into_iter()
                .filter(|network| !gateway.networks.iter().any(|one| one == network))
                .map(|network| (network.to_owned(), why.to_owned()))
                .collect();
            (closed, Some(said))
        }
    }
}

/// Whether `at` is less than `seconds` before `now`. A time in the future, as after a clock was set
/// back, counts as long ago, so that it holds nothing up.
fn within(now: u64, at: u64, seconds: u64) -> bool {
    now.checked_sub(at).is_some_and(|past| past < seconds)
}

fn loaded_just(host: &dyn Machine, loaded: Option<u64>) -> bool {
    loaded.is_some_and(|at| within(host.now(), at, APART))
}

/// Whether loading `wanted` now would break off the order of a first certificate.
fn put_off(
    host: &dyn Machine,
    https: u16,
    certificates: &BTreeMap<Name, Certificate>,
    wanted: &Value,
) -> bool {
    docker::running(host)
        .is_ok_and(|running| running != *wanted && ordering(host, https, certificates, &running))
}

/// Whether Caddy asks for a first certificate now: a load would break the order off.
fn ordering(
    host: &dyn Machine,
    https: u16,
    certificates: &BTreeMap<Name, Certificate>,
    running: &Value,
) -> bool {
    let asked = running
        .pointer("/apps/tls/certificates/automate")
        .and_then(Value::as_array);
    let now = host.now();
    asked
        .into_iter()
        .flatten()
        .filter_map(|name| Name::parse(name.as_str()?).ok())
        .filter(|name| {
            certificates
                .get(name)
                .and_then(|one| one.given)
                .is_some_and(|at| within(now, at, ORDER))
        })
        .any(|name| commands::certificate(host, &name, https).outcome == Outcome::Unknown)
}

/// Joins the networks of the addresses that the gateway is not in yet. Gives the networks it is in.
fn join<M: Machine + Send + 'static>(
    host: &dyn Machine,
    gateway: &docker::Row,
    plan: &Plan,
    (gathered, projects, limit): (&Gathered, &mut Projects<M>, Duration),
    closed: &Closed,
    applied: &mut Applied,
) -> BTreeSet<String> {
    // What `up` would do, asked once for each stack and only when it has a network to join.
    let mut dry_runs = BTreeMap::new();
    let mut joined: BTreeSet<String> = gateway.networks.iter().cloned().collect();
    let public = gateway.https.is_some();
    for held in plan.held.iter().filter(|held| served(&held.name, public)) {
        let stack = gathered
            .used
            .iter()
            .find(|(number, _)| Some(*number) == held.stack);
        for upstream in &held.upstreams {
            if joined.contains(&upstream.network) {
                continue;
            }
            if let Some(why) = closed.get(&upstream.network) {
                applied.problems.push(format!(
                    "not joining the network {}: {why}",
                    upstream.network
                ));
                continue;
            }
            // A network that Compose is about to make anew is joined once it has done so.
            let Some((number, stack)) = stack else {
                continue;
            };
            let answer = dry_runs
                .entry(number.0)
                .or_insert_with(|| projects.changes(*number, stack, limit));
            match answer {
                Some(Ok(changed)) if !changed.contains(&upstream.network) => {}
                Some(Ok(_)) => {
                    applied.problems.push(format!(
                        "not joining the network {}: its Compose file asks for another one, so `up` has to make it \
                         anew first",
                        upstream.network
                    ));
                    continue;
                }
                Some(Err(why)) => {
                    applied.problems.push(format!(
                        "not joining the network {}: Compose cannot say what `up` would do with it: {why}",
                        upstream.network
                    ));
                    continue;
                }
                None => {
                    applied.again = true;
                    applied.problems.push(format!(
                        "not joining the network {} yet: Compose has not said what `up` would do with it",
                        upstream.network
                    ));
                    continue;
                }
            }
            // Not while a step of a change runs: it may be about to make the network anew.
            let hold = match host.hold(&lock::step_file(stack), Duration::ZERO) {
                Ok(Some(hold)) => Some(hold),
                Ok(None) => {
                    applied.again = true;
                    applied.problems.push(format!(
                        "not joining the network {} yet: a step of an update or a start runs there",
                        upstream.network
                    ));
                    continue;
                }
                // No change was ever made there, or it is not for this user to make one.
                Err(error)
                    if matches!(
                        error.kind(),
                        ErrorKind::NotFound | ErrorKind::PermissionDenied
                    ) =>
                {
                    None
                }
                Err(error) => {
                    applied.problems.push(format!(
                        "not joining the network {}: cannot tell whether an update runs there: {error}",
                        upstream.network
                    ));
                    continue;
                }
            };
            let answer = docker::connect(host, &upstream.network);
            drop(hold);
            match answer {
                Ok(()) => {
                    joined.insert(upstream.network.clone());
                    applied
                        .changes
                        .push(format!("joined the network {}", upstream.network));
                }
                Err(why) => applied.problems.push(format!(
                    "cannot join the network {}: {why}",
                    upstream.network
                )),
            }
        }
    }
    joined
}

/// Gives Caddy the configuration when it says it runs another one. Says whether it loaded it.
fn hand(
    host: &dyn Machine,
    container: &str,
    wanted: &Value,
    state: &mut file::State,
    applied: &mut Applied,
) -> Result<bool, String> {
    let running = docker::running(host)
        .map_err(|why| format!("cannot ask the gateway what it runs: {why}"))?;
    if running == *wanted {
        state.refused = None;
        return Ok(false);
    }
    let refused = |why: &str| {
        format!("the gateway refused the new configuration, and keeps the last good one: {why}")
    };
    let text = wanted.to_string();
    let now = host.now();
    if let Some(last) = state.refused.as_ref().filter(|last| {
        last.container == container && last.config == text && within(now, last.at, AGAIN)
    }) {
        return Err(refused(&last.message));
    }
    match docker::load(host, &text) {
        Ok(()) => {
            state.refused = None;
            applied.changes.push(LOADED.to_owned());
            Ok(true)
        }
        Err(message) => {
            let why = refused(&message);
            state.refused = Some(file::Refused {
                container: container.to_owned(),
                config: text,
                message,
                at: now,
            });
            Err(why)
        }
    }
}

/// Leaves the networks that no address needs.
fn leave(
    host: &dyn Machine,
    joined: &BTreeSet<String>,
    plan: &Plan,
    public: bool,
    applied: &mut Applied,
) {
    let needed: BTreeSet<&str> = plan
        .held
        .iter()
        .filter(|held| served(&held.name, public))
        .flat_map(|held| &held.upstreams)
        .map(|upstream| upstream.network.as_str())
        .collect();
    for network in joined {
        if network == docker::NAME || network == "bridge" || needed.contains(network.as_str()) {
            continue;
        }
        match docker::disconnect(host, network) {
            Ok(()) => applied.changes.push(format!("left the network {network}")),
            Err(why) => applied
                .problems
                .push(format!("cannot leave the network {network}: {why}")),
        }
    }
}

pub(crate) fn port_of(port: u16) -> String {
    if port == PORT || port == 0 {
        String::new()
    } else {
        format!(":{port}")
    }
}

/// The address of a name, as a person types it. `https` is the port of a public gateway, or 0.
#[must_use]
pub fn url(name: &Name, port: u16, https: u16) -> String {
    if name.is_local() {
        format!("http://{name}{}", port_of(port))
    } else if https == HTTPS_PORT || https == 0 {
        format!("https://{name}")
    } else {
        format!("https://{name}:{https}")
    }
}
