//! What a person asks of the gateway, and what `check` says about names.

use std::collections::BTreeSet;
use std::num::NonZeroU16;
use std::path::Path;

use super::name::Name;
use super::plan::{self, Standing, PER_MACHINE, PER_STACK};
use super::{
    apply, caddy, docker, file, gather, unserved, way, Applied, GatewayError, Gathered, Projects,
    Round, HTTPS_PORT, PORT,
};
use crate::asker::Asker;
use crate::config::Stack;
use crate::lock;
use crate::machine::Machine;
use crate::people::Moment;
use crate::probe;
use crate::report::{Finding, Outcome};
use crate::stacks::{self, ListError, Which};
use crate::store::{AccessError, Change, Number, Store, What};
use crate::update::Person;

/// The container, volume and network of our name, when they are ours to use.
struct Found {
    container: Option<docker::Row>,
    volume: bool,
    network: bool,
    rows: Vec<docker::Row>,
}

fn find_ours(host: &dyn Machine, mark: &str) -> Result<Found, GatewayError> {
    // A line that cannot be read is said by `apply`; the gateway's own is written by Orcargo.
    let (rows, _) = docker::containers(host).map_err(GatewayError::Docker)?;
    let container = rows.iter().find(|row| row.name == docker::NAME).cloned();
    if let Some(row) = &container {
        if row.mark.is_empty() {
            return Err(GatewayError::Foreign("container"));
        }
        if row.mark != mark {
            return Err(GatewayError::Elsewhere(row.mark.clone()));
        }
    }
    let volume = docker::volume(host).map_err(GatewayError::Docker)?;
    let network = docker::network(host).map_err(GatewayError::Docker)?;
    // The network first: a gateway that was removed leaves its volume, and only that.
    for (kind, owner, elsewhere) in [
        (
            "network",
            &network,
            GatewayError::Elsewhere as fn(String) -> GatewayError,
        ),
        ("volume", &volume, GatewayError::VolumeElsewhere),
    ] {
        match owner.as_deref() {
            Some("") => return Err(GatewayError::Foreign(kind)),
            Some(other) if other != mark => return Err(elsewhere(other.to_owned())),
            _ => {}
        }
    }
    Ok(Found {
        container,
        volume: volume.is_some(),
        network: network.is_some(),
        rows,
    })
}

/// Who holds a port, in words.
fn holder_of(host: &dyn Machine, rows: &[docker::Row], port: NonZeroU16) -> Option<String> {
    let published = format!(":{port}->");
    let other = rows
        .iter()
        .find(|row| row.name != docker::NAME && row.ports.contains(&published));
    if let Some(row) = other {
        let stack = if row.project.is_empty() {
            String::new()
        } else {
            format!(" of the stack `{}`", row.project)
        };
        return Some(format!("the container `{}`{stack}", row.name));
    }
    let taken = ["127.0.0.1", "::1"]
        .iter()
        .any(|address| host.port_in_use(address, port.get()));
    taken.then(|| {
        docker::listener(host, port).map_or_else(
            || "another program (this system did not say which)".to_owned(),
            |name| format!("the program `{name}`"),
        )
    })
}

/// What `gateway install` was asked for.
#[derive(Debug, Default, Clone)]
pub struct Install {
    /// Open to everybody, with certificates.
    pub public: bool,
    /// The port for http.
    pub http_port: Option<NonZeroU16>,
    /// The port for https of a public gateway.
    pub https_port: Option<NonZeroU16>,
    /// Where the certificate authority may write to.
    pub email: Option<String>,
}

/// The gateway that is to be.
struct Kind {
    port: NonZeroU16,
    https: Option<NonZeroU16>,
    email: Option<String>,
    question: Option<file::Question>,
}

/// What a gateway is made with, from what was asked and what there was.
fn kind(
    wanted: &Install,
    old: Option<&docker::Row>,
    state: &file::State,
) -> Result<Kind, GatewayError> {
    // The ports of a gateway of the other kind say nothing about this one.
    let same = old.map_or(state.public, |row| row.https.is_some()) == wanted.public;
    let kept = |port: Option<NonZeroU16>| port.filter(|_| same);
    let port = wanted
        .http_port
        .or_else(|| kept(old.and_then(|row| row.port)))
        .or_else(|| kept(NonZeroU16::new(state.port)))
        .or_else(|| NonZeroU16::new(PORT))
        .unwrap_or(NonZeroU16::MIN);
    if !wanted.public {
        return Ok(Kind {
            port,
            https: None,
            email: None,
            question: None,
        });
    }
    let https = wanted
        .https_port
        .or_else(|| old.and_then(|row| row.https))
        .or_else(|| NonZeroU16::new(state.https_port))
        .or_else(|| NonZeroU16::new(HTTPS_PORT))
        .unwrap_or(NonZeroU16::MIN);
    let question = match &state.question {
        Some(question) => question.clone(),
        None => file::Question {
            path: random()?,
            answer: random()?,
        },
    };
    Ok(Kind {
        port,
        https: Some(https),
        email: wanted.email.clone().or_else(|| state.email.clone()),
        question: Some(question),
    })
}

fn random() -> Result<String, GatewayError> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|error| {
        GatewayError::Address(format!("the system gives no random numbers: {error}"))
    })?;
    Ok(data_encoding::HEXLOWER.encode(&bytes))
}

/// The names that are wanted and that a gateway of this kind does not serve.
fn not_served<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    public: bool,
) -> Result<Vec<String>, GatewayError> {
    let Some(store) = Store::existing(data)? else {
        return Ok(Vec::new());
    };
    let gathered = gather(&store, projects, true, None)?;
    let plan = plan::decide(&gathered.stacks, None, &gathered.held);
    let lines = plan.addresses.iter().filter_map(|one| {
        let why = unserved(&one.claim.name, public)?;
        Some(format!(
            "{} of {} ({}) will not be served: {why}.",
            one.claim.name, one.stack.name, one.stack.environment
        ))
    });
    Ok(lines.collect())
}

fn agree(
    person: &mut dyn Person,
    kind: &Kind,
    data: &str,
    old: Option<&docker::Row>,
    not_served: &[String],
) -> bool {
    let name = docker::NAME;
    let make = if old.is_some() { "make anew" } else { "make" };
    let port = kind.port;
    let mut lines = vec![
        format!("Orcargo will {make}:"),
        format!("  a container `{name}` from {}", docker::IMAGE),
        format!("  a volume `{name}` for its certificates and its last configuration"),
        format!("  a network `{name}` of its own, where visitors come in"),
        "Docker starts the container again by itself unless you stop it.".to_owned(),
    ];
    if let Some(https) = kind.https {
        let udp = if https.get() == HTTPS_PORT {
            " (443 also over UDP, for HTTP/3)"
        } else {
            ""
        };
        lines.extend([
            format!(
                "It listens on every address of this machine, ports {port} and {https}{udp}: everybody who can reach \
                 this machine reaches it."
            ),
            "Docker opens these ports past a firewall such as `ufw`: what the firewall forbids does not hold for them."
                .to_owned(),
            "It asks Let's Encrypt, or ZeroSSL, for a certificate for each name that leads here.".to_owned(),
        ]);
    } else {
        if old.is_some_and(|row| row.https.is_some()) {
            lines.push("The gateway is public now: after this, no public name answers.".to_owned());
        }
        lines.push(format!(
            "It listens on 127.0.0.1 and ::1, port {port}: only this machine reaches it."
        ));
    }
    lines.extend([
        "It gets a read-only file system, no right but listening on a low port, and no Docker socket."
            .to_owned(),
        "It joins the network of each stack that has an address; no file of a stack changes."
            .to_owned(),
        format!("The names are kept in {data}."),
    ]);
    lines.extend_from_slice(not_served);
    for line in lines {
        person.show(&line);
    }
    person.agrees("Make it and start it?")
}

/// `orcargo gateway install`: shows what it will make, asks, and starts it. A gateway that is there
/// and as it should be only gets the changes that wait.
///
/// # Errors
/// Why it was not made. Up to the question, nothing was changed.
pub fn install<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
    person: &mut dyn Person,
    wanted: &Install,
) -> Result<Applied, GatewayError> {
    let mark = docker::mark_of(data).ok_or(GatewayError::Folder)?;
    let found = find_ours(host, mark)?;
    let old = found.container.as_ref();
    let state = file::read(host, data).unwrap_or_default();
    let kind = kind(wanted, old, &state)?;
    let running = old.filter(|row| row.state == "running");
    let runs = running.is_some_and(|row| row.port == Some(kind.port) && row.https == kind.https);
    if runs && old.is_some_and(|row| row.image == docker::IMAGE) {
        person.show("The gateway runs already; applying what changed.");
        remember(data, host, &kind)?;
        return apply(data, host, projects, Round::Now);
    }
    // What holds a port is our own gateway when it runs on it.
    let ours = |port| running.is_some_and(|row| row.port == Some(port) || row.https == Some(port));
    for port in std::iter::once(kind.port).chain(kind.https) {
        if !ours(port) {
            if let Some(by) = holder_of(host, &found.rows, port) {
                return Err(GatewayError::PortTaken { port, by });
            }
        }
    }
    let not_served = not_served(data, projects, kind.https.is_some())?;
    if !agree(person, &kind, mark, old, &not_served) {
        return Err(GatewayError::NotAgreed);
    }
    Store::create(data)?;
    // Fetched before the old one goes, so that a failed download leaves it running.
    docker::fetch(host).map_err(GatewayError::Docker)?;
    // The network first: Docker gives its name to one only, so of two installs at once one stops
    // here and has made nothing.
    if !found.network {
        if let Err(why) = docker::make_network(host, mark) {
            // Somebody may have made it meanwhile; whose it is says what to tell.
            find_ours(host, mark)?;
            if docker::network(host)
                .map_err(GatewayError::Docker)?
                .is_none()
            {
                return Err(GatewayError::Docker(why));
            }
        }
    }
    if !found.volume {
        docker::make_volume(host, mark).map_err(GatewayError::Docker)?;
    }
    {
        let _lock = lock::gateway(data)?;
        // Looked at again: an install from another data folder shares no lock with this one.
        let found = find_ours(host, mark)?;
        let address = docker::own_address(host).map_err(GatewayError::Docker)?;
        let public = kind.https.map(|https| caddy::Public {
            https_port: https.get(),
            certificates: BTreeSet::new(),
            email: kind.email.as_deref(),
            question: kind.question.as_ref(),
        });
        let empty = caddy::config(address, &[], public.as_ref()).to_string();
        if let Some(old) = &found.container {
            docker::remove(host, &old.id).map_err(GatewayError::Docker)?;
        }
        let made = docker::Made {
            data: mark,
            port: kind.port,
            https: kind.https,
            address,
        };
        start(host, &made, &empty, person)?;
    }
    remember(data, host, &kind)?;
    person.show(&if kind.https.is_some() {
        "The gateway runs. Give a stack a name such as shop.example.com; `orcargo gateway status` says which record \
         DNS needs."
            .to_owned()
    } else {
        format!(
            "The gateway runs. An address looks like http://shop.localhost{}",
            super::port_of(kind.port.get())
        )
    });
    apply(data, host, projects, Round::Now)
}

/// Makes the container and starts it. The container is made first: of two that do this at once,
/// one gets the name and the other removes nothing. What is removed is the one made here, by its
/// number.
fn start(
    host: &dyn Machine,
    made: &docker::Made<'_>,
    empty: &str,
    person: &mut dyn Person,
) -> Result<(), GatewayError> {
    let create = |ipv6: bool| -> Result<String, GatewayError> {
        let id = docker::create(host, made, ipv6).map_err(GatewayError::Docker)?;
        if let Err(why) = docker::seed(host, empty) {
            docker::remove(host, &id).map_err(GatewayError::Docker)?;
            return Err(GatewayError::Docker(why));
        }
        Ok(id)
    };
    let id = create(true)?;
    let Err(why) = docker::start(host, &id) else {
        return Ok(());
    };
    docker::remove(host, &id).map_err(GatewayError::Docker)?;
    // A public gateway listens on every address, so its failure is never about ::1 alone.
    if made.https.is_some() || !why.contains("::1") {
        return Err(GatewayError::Docker(why));
    }
    let id = create(false)?;
    if let Err(why) = docker::start(host, &id) {
        docker::remove(host, &id).map_err(GatewayError::Docker)?;
        return Err(GatewayError::Docker(why));
    }
    person.show("This machine has no ::1, so the gateway listens on 127.0.0.1 only.");
    Ok(())
}

/// Writes down that there is a gateway, and what kind.
fn remember(data: &Path, host: &dyn Machine, kind: &Kind) -> Result<(), GatewayError> {
    Store::create(data)?;
    let _lock = lock::gateway(data)?;
    let mut state = file::read(host, data).map_err(GatewayError::File)?;
    state.installed = true;
    state.port = kind.port.get();
    state.public = kind.https.is_some();
    state.https_port = kind.https.map_or(0, NonZeroU16::get);
    if kind.https.is_some() {
        state.email.clone_from(&kind.email);
        state.question.clone_from(&kind.question);
    }
    file::write(host, data, &state).map_err(GatewayError::File)
}

/// `orcargo gateway remove`: stops the gateway, which leaves every network, and removes its own
/// network. Its volume, and who holds which name, stay.
///
/// # Errors
/// Why it was not removed.
pub fn remove(
    data: &Path,
    host: &dyn Machine,
    person: &mut dyn Person,
) -> Result<(), GatewayError> {
    let mark = docker::mark_of(data).ok_or(GatewayError::Folder)?;
    let found = find_ours(host, mark)?;
    if found.container.is_none() && !found.network {
        person.show("There is no gateway.");
    } else if Store::existing(data)?.is_none() {
        let name = docker::NAME;
        person.show(&format!(
            "Nothing was removed: this data folder has no database. `docker rm -f {name}` and `docker network rm \
             {name}` remove what is left."
        ));
        return Ok(());
    } else {
        person.show(
            "This stops the gateway: no name of a stack answers any more. The stacks run on as they are.",
        );
        if !person.agrees("Remove it?") {
            return Err(GatewayError::NotAgreed);
        }
    }
    let Some(_) = Store::existing(data)? else {
        return Ok(());
    };
    let _lock = lock::gateway(data)?;
    if let Some(container) = &found.container {
        docker::remove(host, &container.id).map_err(GatewayError::Docker)?;
        person.show("The gateway is removed and has left every network.");
    }
    if found.network {
        docker::remove_network(host).map_err(GatewayError::Docker)?;
    }
    if found.volume {
        let name = docker::NAME;
        person.show(&format!(
            "Its volume `{name}` stays, for the next install; `docker volume rm {name}` removes it."
        ));
    }
    let mut state = file::read(host, data).map_err(GatewayError::File)?;
    state.installed = false;
    state.refused = None;
    file::write(host, data, &state).map_err(GatewayError::File)
}

/// An address that is asked for.
#[derive(Debug)]
pub struct New<'a> {
    /// The stack of the list.
    pub stack: Which<'a>,
    /// The name.
    pub name: &'a Name,
    /// The service.
    pub service: &'a str,
    /// The port inside its containers.
    pub port: NonZeroU16,
    /// A person says that the public name leads here.
    pub leads_here: bool,
}

/// Asks Compose about the stacks before the lock is taken, so that a slow one is waited for without
/// holding up the others.
fn ask_compose<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    wanted: Which<'_>,
) -> Result<(), GatewayError> {
    if let Some(store) = Store::existing(data)? {
        let number = stacks::find_which(&store, wanted)?.number;
        gather(&store, projects, true, Some(number))?;
    }
    Ok(())
}

/// The database, the stack that is meant and everything about it, under the lock.
fn about<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    wanted: Which<'_>,
) -> Result<(Store, Number, Gathered), GatewayError> {
    let store = Store::existing(data)?
        .ok_or_else(|| GatewayError::List(ListError::Unknown(wanted.to_string())))?;
    let number = stacks::find_which(&store, wanted)?.number;
    let gathered = gather(&store, projects, true, Some(number))?;
    Ok((store, number, gathered))
}

/// Whether whoever asks for a change still may make it. It is asked in the transaction that keeps the change, so a right that was
/// taken away while Docker was looked at counts. Whoever is at a terminal owns the data folder, and always may.
pub type Still<'a> = &'a dyn Fn(&Change<'_>) -> Result<(), AccessError>;

/// Keeps an address that is not in a settings file, and applies it.
///
/// # Errors
/// Why it was not added.
pub fn add<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
    new: &New<'_>,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Applied, GatewayError> {
    if new.leads_here && new.name.is_local() {
        return Err(GatewayError::Address(format!(
            "`{}` is for this machine only; `--leads-here` is for a public name",
            new.name
        )));
    }
    keep(data, projects, new, by, now, &|_| Ok(()))?;
    apply(data, host, projects, Round::Now)
}

/// Keeps an address that is not in a settings file, and gives its number. Applying it is up to the
/// caller, or to `serve`.
///
/// # Errors
/// Why it was not added.
pub fn keep_added<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    new: &New<'_>,
    by: Option<&Asker>,
    now: Moment,
    still: Still<'_>,
) -> Result<i64, GatewayError> {
    keep(data, projects, new, by, now, still)?.ok_or_else(|| added_already(new.name))
}

fn added_already(name: &Name) -> GatewayError {
    GatewayError::Address(format!(
        "`{name}` is added already; `orcargo gateway remove-address {name}` takes it away"
    ))
}

/// Writes an address down and gives its number. Nothing when the stack has the address already and
/// only the word that its name leads here was kept.
fn keep<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    new: &New<'_>,
    by: Option<&Asker>,
    now: Moment,
    still: Still<'_>,
) -> Result<Option<i64>, GatewayError> {
    if Store::existing(data)?.is_none() {
        return Err(ListError::Unknown(new.stack.to_string()).into());
    }
    ask_compose(data, projects, new.stack)?;
    let _lock = lock::gateway(data)?;
    let (mut store, number, gathered) = about(data, projects, new.stack)?;
    // For an address that the stack has already, `--leads-here` says just that.
    let has = gathered.stacks.iter().any(|stack| {
        stack.at.number == number
            && stack
                .routes
                .iter()
                .flatten()
                .chain(&stack.added)
                .any(|claim| claim.name == *new.name)
    });
    if new.leads_here && has {
        store.change(|change| {
            still(change)?;
            change.tell_leads_here(new.name)?;
            Ok::<_, GatewayError>(())
        })?;
        return Ok(None);
    }
    refuse(&gathered, number, new)?;
    store.change(|change| {
        still(change)?;
        // It can leave the list while Compose is asked, which does not wait for the lock of the gateway.
        if !change.has_stack(number)? {
            return Err(ListError::Unknown(new.stack.to_string()).into());
        }
        if new.leads_here {
            change.tell_leads_here(new.name)?;
        }
        let added = change.add_address(new.name, number, new.service, new.port)?;
        let Some(added) = added else {
            return Err(added_already(new.name));
        };
        change.record(now, by, What::AddressAdded, new.name.as_str())?;
        Ok(Some(added))
    })
}

/// Why this stack cannot have this address.
fn refuse(gathered: &Gathered, number: Number, new: &New<'_>) -> Result<(), GatewayError> {
    let no = |text: String| Err(GatewayError::Address(text));
    let Some(stack) = gathered.stacks.iter().find(|s| s.at.number == number) else {
        return Err(ListError::Unknown(new.stack.to_string()).into());
    };
    let project = match &stack.project {
        Some(Ok(project)) if stack.routes.is_some() => project,
        Some(Err(why)) => return no(format!("this stack cannot be used now: {why}")),
        _ => return no("cannot tell the services of this stack".to_owned()),
    };
    let routes = stack.routes.as_deref().unwrap_or_default();
    if routes.iter().any(|claim| claim.name == *new.name) {
        return no(format!(
            "`{}` is in the routes of this stack's settings file already",
            new.name
        ));
    }
    match project.services.get(new.service) {
        Some(service) if service.on_host => {
            return no(format!(
                "`{}` is on the network of the host, so it cannot have an address",
                new.service
            ))
        }
        Some(_) => {}
        None => {
            let known: Vec<&str> = project.services.keys().map(String::as_str).collect();
            return no(format!(
                "the Compose file has no service `{}`; it has: {}",
                new.service,
                known.join(", ")
            ));
        }
    }
    let plan = plan::decide(&gathered.stacks, None, &gathered.held);
    if let Some(held) = plan.held.iter().find(|held| held.name == *new.name) {
        if held.stack != Some(number) {
            let who = gathered
                .stacks
                .iter()
                .find(|s| Some(s.at.number) == held.stack);
            return no(match who {
                Some(who) => format!(
                    "{} ({}) has the name `{}` already; it moves only when that stack gives it up",
                    who.at.name, who.at.environment, new.name
                ),
                None => format!(
                    "`{}` became free while another stack waits for it; `orcargo gateway give` says who gets it",
                    new.name
                ),
            });
        }
    }
    let own = plan
        .held
        .iter()
        .filter(|held| held.stack == Some(number))
        .count();
    if own >= PER_STACK || plan.held.len() >= PER_MACHINE {
        return no(format!(
            "a stack has at most {PER_STACK} names, and the machine {PER_MACHINE}"
        ));
    }
    Ok(())
}

/// Takes an added address away, and applies that.
///
/// # Errors
/// Why it was not removed.
pub fn remove_address<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
    name: &Name,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Applied, GatewayError> {
    forget_added(data, name, by, now, &|_| Ok(()))?;
    apply(data, host, projects, Round::Now)
}

/// Takes an added address away. Applying that is up to the caller, or to `serve`.
///
/// # Errors
/// Why it was not removed.
pub fn forget_added(
    data: &Path,
    name: &Name,
    by: Option<&Asker>,
    now: Moment,
    still: Still<'_>,
) -> Result<(), GatewayError> {
    let none = || {
        GatewayError::Address(format!(
            "no address `{name}` was added. One of a settings file is removed there, from `routes`"
        ))
    };
    if Store::existing(data)?.is_none() {
        return Err(none());
    }
    let _lock = lock::gateway(data)?;
    let mut store = Store::existing(data)?.ok_or_else(none)?;
    if !store.added_addresses()?.iter().any(|one| one.name == *name) {
        return Err(none());
    }
    store.change(|change| {
        still(change)?;
        change.remove_address(name)?;
        change.record(now, by, What::AddressRemoved, name.as_str())?;
        Ok(())
    })
}

/// Gives a name that became free to a stack that waits for it, and applies that.
///
/// # Errors
/// Why the name was not given.
pub fn give<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Machine,
    projects: &mut Projects<M>,
    name: &Name,
    stack: &str,
    by: Option<&Asker>,
    now: Moment,
) -> Result<Applied, GatewayError> {
    let which = Which::Written(stack);
    keep_given(data, projects, name, which, by, now, &|_| Ok(()))?;
    apply(data, host, projects, Round::Now)
}

/// Gives a name that became free to a stack that waits for it. Applying that is up to the caller,
/// or to `serve`.
///
/// # Errors
/// Why the name was not given.
pub fn keep_given<M: Machine + Send + 'static>(
    data: &Path,
    projects: &mut Projects<M>,
    name: &Name,
    stack: Which<'_>,
    by: Option<&Asker>,
    now: Moment,
    still: Still<'_>,
) -> Result<(), GatewayError> {
    if Store::existing(data)?.is_none() {
        return Err(ListError::Unknown(stack.to_string()).into());
    }
    ask_compose(data, projects, stack)?;
    let _lock = lock::gateway(data)?;
    let (mut store, number, gathered) = about(data, projects, stack)?;
    let plan = plan::decide(&gathered.stacks, None, &gathered.held);
    let claim = plan
        .addresses
        .iter()
        .find(|one| one.claim.name == *name && one.stack.number == number);
    let Some(claim) = claim else {
        return Err(GatewayError::Address(format!(
            "that stack does not ask for `{name}`; give it `routes`, or use `orcargo gateway add`"
        )));
    };
    if claim.standing != Standing::Free {
        return Err(GatewayError::Address(format!(
            "`{name}` is not free: a name moves only when the stack that has it gives it up"
        )));
    }
    let mut held = plan.held;
    for one in held.iter_mut().filter(|one| one.name == *name) {
        one.stack = Some(number);
        one.service.clone_from(&claim.claim.service);
        one.port = claim.claim.port;
    }
    store.change(|change| {
        still(change)?;
        if !change.has_stack(number)? {
            return Err(ListError::Unknown(stack.to_string()).into());
        }
        change.hold_names(&held)?;
        change.record(now, by, What::NameGiven, name.as_str())?;
        Ok(())
    })
}

/// `orcargo gateway leave`: leaves the networks of a stack, so that Compose can change them. The
/// next apply joins them again, except one that Compose still has to make anew.
///
/// # Errors
/// Why they were not left.
pub fn leave_stack(
    data: &Path,
    host: &dyn Machine,
    wanted: &str,
) -> Result<Vec<String>, GatewayError> {
    let store = Store::existing(data)?.ok_or_else(|| ListError::Unknown(wanted.to_owned()))?;
    let listed = stacks::find(&store, wanted)?;
    let why = listed.state.sentence().unwrap_or("it cannot be used now");
    let stack = listed
        .stack
        .ok_or_else(|| GatewayError::Address(why.to_owned()))?;
    let _lock = lock::gateway(data)?;
    let joined = way::joined_of(&stack, host).map_err(GatewayError::Docker)?;
    for network in &joined {
        docker::disconnect(host, network).map_err(GatewayError::Docker)?;
    }
    Ok(joined)
}

/// What `check` says about the addresses of a stack: a service that the Compose file does not have,
/// and a name that another stack holds. It reads the plain file, not the database.
#[must_use]
pub fn findings(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Vec<Finding> {
    if stack.settings.routes.is_empty() {
        return Vec::new();
    }
    // A Compose file that cannot be read is a finding of its own.
    let project = crate::compose::project(stack, machine).ok();
    let holders = match data {
        Some(data) => file::read(machine, data).map(|state| state.names),
        None => Err("there is no data folder to look in".to_owned()),
    };
    // What runs says who answers; the file only says what was asked for.
    let served = data.map(|data| Served::look(machine, data));
    let one = |route: &crate::config::Route| {
        let finding = |outcome, detail: String| {
            Finding::new(format!("route {}", route.name), outcome, detail)
        };
        let Some(project) = &project else {
            return finding(
                Outcome::Unknown,
                "the Compose file could not be read".to_owned(),
            );
        };
        match project.services.get(&route.service) {
            None => {
                return finding(
                    Outcome::Fail,
                    format!("the Compose file has no service `{}`", route.service),
                )
            }
            Some(spec) if spec.network_mode == "host" => {
                return finding(
                    Outcome::Fail,
                    format!(
                        "`{}` is on the network of the host, so it cannot have an address",
                        route.service
                    ),
                )
            }
            Some(_) => {}
        }
        let public = match &served {
            Some(Served::Running { public }) => Some(*public),
            Some(Served::Not { wanted, .. }) => *wanted,
            _ => None,
        };
        if let Some(why) = public.and_then(|public| unserved(&route.name, public)) {
            return finding(Outcome::Fail, why.to_owned());
        }
        let holders = match &holders {
            Ok(holders) => holders,
            Err(why) => return finding(Outcome::Unknown, why.clone()),
        };
        let other = holders.iter().find(|holder| {
            holder.name == route.name
                && (holder.folder != stack.folder || holder.environment != stack.environment)
        });
        match other {
            Some(holder) => finding(
                Outcome::Fail,
                format!(
                    "{} ({}) in {} has this name",
                    holder.stack,
                    holder.environment,
                    holder.folder.display()
                ),
            ),
            None => match &served {
                Some(Served::Running { .. }) => finding(
                    Outcome::Ok,
                    format!("to {}, port {}", route.service, route.port),
                ),
                Some(Served::Not { outcome, why, .. }) => finding(*outcome, why.clone()),
                None => finding(
                    Outcome::Unknown,
                    "there is no data folder to look in".to_owned(),
                ),
            },
        }
    };
    stack.settings.routes.iter().map(one).collect()
}

/// Whether a gateway of this data folder serves names now.
enum Served {
    Running {
        public: bool,
    },
    Not {
        outcome: Outcome,
        why: String,
        /// The kind the file says was installed.
        wanted: Option<bool>,
    },
}

impl Served {
    fn look(machine: &dyn Machine, data: &Path) -> Self {
        let state = file::read(machine, data).unwrap_or_default();
        let wanted = state.installed.then_some(state.public);
        let not = |outcome, why: String| Self::Not {
            outcome,
            why,
            wanted,
        };
        let rows = match docker::containers(machine) {
            Ok((rows, _)) => rows,
            Err(why) => return not(Outcome::Unknown, format!("cannot ask Docker: {why}")),
        };
        match rows.into_iter().find(|row| row.name == docker::NAME) {
            Some(row) if Some(row.mark.as_str()) != docker::mark_of(data) => not(
                Outcome::Fail,
                "the gateway of this machine belongs to another data folder, or is not Orcargo's"
                    .to_owned(),
            ),
            Some(row) if row.state == "running" => Self::Running {
                public: row.https.is_some(),
            },
            _ if state.installed => not(
                Outcome::Fail,
                "the gateway does not run; `orcargo gateway install` starts it".to_owned(),
            ),
            _ => not(
                Outcome::Warn,
                "there is no gateway, so nothing answers this name; `orcargo gateway install` makes one"
                    .to_owned(),
            ),
        }
    }
}

/// After this long a name without a certificate is a problem.
const A_DAY: u64 = 24 * 60 * 60;
/// The label of the finding about the gateway itself.
pub(crate) const RUNNING: &str = "gateway of names";
/// The label of the finding about certificates that nobody can list.
pub(crate) const CERTIFICATES: &str = "certificates";

/// Whether a finding of this label is about the gateway or a certificate.
pub(crate) fn of_names(label: &str) -> bool {
    label == RUNNING || label == CERTIFICATES || label.split(' ').next() == Some("certificate")
}

/// Whether the gateway runs, for a stack with names, when the file says one is installed.
#[must_use]
pub fn running(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Option<Finding> {
    let data = data?;
    // Without the file nobody knows whether a gateway is meant to run.
    let state = match file::read(machine, data) {
        Ok(state) => state,
        Err(why) => return Some(Finding::new(RUNNING, Outcome::Unknown, why)),
    };
    let named = !stack.settings.routes.is_empty()
        || state
            .names
            .iter()
            .any(|holder| holder.folder == stack.folder && holder.environment == stack.environment);
    if !state.installed || !named {
        return None;
    }
    Some(match Served::look(machine, data) {
        Served::Running { .. } => Finding::new(RUNNING, Outcome::Ok, "runs"),
        Served::Not { outcome, why, .. } => Finding::new(RUNNING, outcome, why),
    })
}

/// Containers that take the name of a certificate authority in a network of the gateway or of this
/// stack, on a public gateway.
#[must_use]
pub fn authorities(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Vec<Finding> {
    let Some(data) = data else {
        return Vec::new();
    };
    let named = !stack.settings.routes.is_empty()
        || file::read(machine, data).is_ok_and(|state| {
            state.names.iter().any(|holder| {
                holder.folder == stack.folder && holder.environment == stack.environment
            })
        });
    if !named
        || !matches!(
            Served::look(machine, data),
            Served::Running { public: true }
        )
    {
        return Vec::new();
    }
    let finding = |outcome, why: String| Finding::new("names of authorities", outcome, why);
    let looked = docker::containers(machine).and_then(|(rows, _)| {
        let networks = rows
            .iter()
            .filter(|row| row.name == docker::NAME || Path::new(&row.folder) == stack.folder)
            .flat_map(|row| row.networks.iter().map(String::as_str))
            .collect();
        super::closed(machine, &rows, &networks)
    });
    match looked {
        Ok(closed) => closed
            .into_values()
            .map(|why| finding(Outcome::Fail, why))
            .collect(),
        Err(why) => vec![finding(
            Outcome::Unknown,
            format!("cannot tell which names the containers take: {why}"),
        )],
    }
}

/// The certificate of each public address of a stack, as the gateway of this machine gives it. It
/// reads the plain file, not the database.
#[must_use]
pub fn certificates(stack: &Stack, machine: &dyn Machine, data: Option<&Path>) -> Vec<Finding> {
    let state = match data.map(|data| file::read(machine, data)) {
        Some(Ok(state)) => state,
        Some(Err(why)) => return vec![Finding::new(CERTIFICATES, Outcome::Unknown, why)],
        None => return Vec::new(),
    };
    if !state.installed || !state.public {
        return Vec::new();
    }
    state
        .names
        .iter()
        .filter(|holder| {
            holder.folder == stack.folder
                && holder.environment == stack.environment
                && !holder.name.is_local()
        })
        .map(|holder| {
            let label = format!("certificate {}", holder.name);
            if !holder.certificate {
                return Finding::new(
                    label,
                    Outcome::Unknown,
                    "the gateway has not asked for one yet; `orcargo gateway status` says why",
                );
            }
            let mut finding = certificate(machine, &holder.name, state.https_port);
            finding.label = label;
            // Not while the gateway does not run: that says nothing about the certificate.
            let overdue = finding.outcome == Outcome::Unknown
                && holder.given.is_some_and(|at| {
                    machine.now().checked_sub(at).is_some_and(|past| past > A_DAY)
                })
                && data.is_some_and(|data| {
                    matches!(
                        Served::look(machine, data),
                        Served::Running { public: true }
                    )
                });
            if overdue {
                return Finding::new(
                    finding.label,
                    Outcome::Fail,
                    "no certificate a day after it was asked for; `orcargo gateway status` says why",
                );
            }
            finding
        })
        .collect()
}

/// The certificate the gateway shows for a name, asked on this machine.
pub(super) fn certificate(machine: &dyn Machine, name: &Name, https: u16) -> Finding {
    let address = format!("https://{name}:{https}/");
    let resolve = format!("{name}:{https}:127.0.0.1");
    probe::certificate_at(machine, &address, Some(&resolve))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn port(number: u16) -> Option<NonZeroU16> {
        NonZeroU16::new(number)
    }

    #[test]
    fn the_ports_are_kept_only_for_a_gateway_of_the_same_kind() {
        let public = docker::Row {
            port: port(8080),
            https: port(8443),
            ..docker::Row::default()
        };
        let state = file::State {
            public: true,
            port: 8080,
            https_port: 8443,
            email: Some("a@example.com".to_owned()),
            ..file::State::default()
        };
        // Public again: as it was, and what only Orcargo knows is made once.
        let wanted = Install {
            public: true,
            ..Install::default()
        };
        let again = kind(&wanted, Some(&public), &state).unwrap();
        assert_eq!((Some(again.port), again.https), (port(8080), port(8443)));
        assert_eq!(again.email.as_deref(), Some("a@example.com"));
        assert_eq!(again.question.map(|one| one.path.len()), Some(32));
        // Back to this machine only: port 80, and no certificate of anything.
        let local = kind(&Install::default(), Some(&public), &state).unwrap();
        assert_eq!((Some(local.port), local.https), (port(PORT), None));
        assert!(local.question.is_none() && local.email.is_none());
        // And a local one that becomes public starts on 80 and 443.
        let row = docker::Row {
            port: port(7550),
            ..docker::Row::default()
        };
        let new = kind(&wanted, Some(&row), &file::State::default()).unwrap();
        assert_eq!((Some(new.port), new.https), (port(PORT), port(HTTPS_PORT)));
    }
}
