//! What the web page can ask and do. A change runs apart from it; see [`crate::job`].

use std::borrow::Cow;
use std::collections::BTreeSet;
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::addresses::AddressBook;
use crate::asker::{Asker, Caller, Role};
use crate::config::Stack;
use crate::history::{Attempt, History};
use crate::job::{self, Jobs, Order};
use crate::lock;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::report::Report;
use crate::stacks::{Listed, State};
use crate::store::Number;
use crate::text::{self, ProgramText};
use crate::{act, check, compose, status, version, watch};

/// Pages that ask at the same time get one look: it runs Docker and the commands of the stack.
const FRESH: Duration = Duration::from_secs(5);
/// How many of the last changes the page lists.
const SHOWN: usize = 20;
/// The lines of a log that the page shows.
const LOG_LINES: u32 = 500;
/// The most requests about one stack that are in work at a time. A stack whose programs hang then
/// keeps only so many of the server's places, and the others stay free for the rest.
const MOST_PER_STACK: usize = 8;
/// The same for people with accounts and their keys, and how many of them one person may hold, so
/// that one person leaves room for another.
const MOST_PER_STACK_WITH_ACCOUNTS: usize = 4;
const OF_ONE_PERSON_PER_STACK: usize = 2;
/// How many changes one answer about the history holds.
const HISTORY_PAGE: usize = 50;
/// The most that one answer about a change holds of what it showed, in bytes.
const JOB_BYTES: usize = 256 * 1024;
/// A watched stack that was not looked at for this many times the time between two looks is behind,
/// and no sooner than after [`LEAST_BEHIND`].
const BEHIND: u64 = 3;
const LEAST_BEHIND: u64 = 180;

/// A request of the page, after it was settled who asks.
#[derive(Debug, Clone, Copy)]
pub struct Ask<'a> {
    /// Who asks.
    pub caller: &'a Caller,
    /// `GET` or `POST`.
    pub method: &'a str,
    /// The path after `/api/v1/`.
    pub path: &'a str,
    /// The part after `?`, or nothing.
    pub query: &'a str,
    /// The JSON that came along, or nothing.
    pub body: &'a str,
}

/// Why there is no result: the status, and a sentence for the page.
#[derive(Debug, PartialEq, Eq)]
pub struct Refusal {
    /// Such as `404 Not Found`.
    pub status: StatusCode,
    /// What to show.
    pub message: String,
    /// How many seconds to wait before the next try.
    pub retry_after: Option<u64>,
}

type Answer = Result<String, Refusal>;

pub(crate) fn refuse(status: StatusCode, message: impl Into<String>) -> Refusal {
    Refusal {
        status,
        message: message.into(),
        retry_after: None,
    }
}

pub(crate) fn unknown() -> Refusal {
    refuse(StatusCode::NOT_FOUND, "there is nothing here")
}

fn failed(message: impl Into<String>) -> Refusal {
    refuse(StatusCode::BAD_GATEWAY, message)
}

/// The one place that keeps the text of programs from a viewer: what `make` answers holds none.
pub(crate) fn shown_to<T>(
    role: Role,
    make: impl FnOnce() -> Result<T, Refusal>,
) -> Result<T, Refusal> {
    text::shown_to(role, make).map_err(|mut refusal| {
        // What went wrong on this side can hold what a program said.
        if role < Role::Operator && refusal.status.is_server_error() {
            text::HIDDEN.clone_into(&mut refusal.message);
        }
        refusal
    })
}

/// The files of the changes are not as they should be.
#[allow(clippy::needless_pass_by_value, reason = "it is given to `map_err`")]
fn unreadable(error: io::Error) -> Refusal {
    failed(format!("cannot use the files of the changes: {error}"))
}

pub(crate) fn text_of(value: &impl Serialize) -> Answer {
    serde_json::to_string(value)
        .map_err(|error| refuse(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()))
}

/// The answer to the question of a change. The numbers say which question the person saw.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reply {
    job: u64,
    question: u64,
    yes: bool,
}

/// Starts the program that carries out an order, in JSON, for a stack: with the number of the change and
/// the file it must hold and write. It must not wait for it.
pub type Launch = Box<dyn Fn(&Stack, u64, &str, File) -> io::Result<()> + Send + Sync>;

/// What the stack looked like, and which change was the last one then.
struct Look {
    made: Instant,
    after: (u64, bool),
    report: Report,
}

/// A stack whose settings were read, and the way to its machine.
#[derive(Debug)]
pub(crate) struct Ready<M> {
    pub(crate) stack: Stack,
    pub(crate) machine: M,
}

/// One stack of the page.
pub(crate) struct Site<M> {
    pub(crate) number: Number,
    pub(crate) name: String,
    pub(crate) environment: String,
    managed: bool,
    /// Why it cannot be used, when it cannot.
    pub(crate) ready: Result<Ready<M>, State>,
    look: Mutex<Option<Look>>,
    /// What was read of its changes that are over.
    ended: Mutex<job::Summaries>,
    /// Who has a request in work that asks the programs of this stack.
    busy: Mutex<Vec<Option<i64>>>,
    /// Why it is not watched, as the program that should watch it found.
    pub(crate) trouble: Mutex<Option<ProgramText>>,
}

impl<M> Site<M> {
    fn new(
        number: Number,
        name: String,
        environment: String,
        managed: bool,
        ready: Result<Ready<M>, State>,
    ) -> Self {
        Self {
            number,
            name,
            environment,
            managed,
            ready,
            look: Mutex::new(None),
            ended: Mutex::default(),
            busy: Mutex::default(),
            trouble: Mutex::new(None),
        }
    }

    /// Whether this is still what the list says, so what was learned about it stays.
    fn is(&self, listed: &Listed) -> bool {
        if (self.number, &self.name, &self.environment, self.managed)
            != (
                listed.number,
                &listed.name,
                &listed.environment,
                listed.managed,
            )
        {
            return false;
        }
        match (&self.ready, &listed.stack) {
            // Compared as text, which holds every setting. It is never shown.
            (Ok(ready), Some(stack)) => format!("{:?}", ready.stack) == format!("{stack:?}"),
            (Err(state), None) => *state == listed.state,
            _ => false,
        }
    }
}

/// One of the requests about a stack that are in work.
pub(crate) struct Turn<'a> {
    busy: &'a Mutex<Vec<Option<i64>>>,
    person: Option<i64>,
}

impl<'a> Turn<'a> {
    /// Nothing when the stack, or this person, has as many in work as may be.
    pub(crate) fn take(busy: &'a Mutex<Vec<Option<i64>>>, person: Option<i64>) -> Option<Self> {
        let mut held = busy.lock().unwrap_or_else(PoisonError::into_inner);
        let full = match person {
            Some(_) => {
                held.len() >= MOST_PER_STACK_WITH_ACCOUNTS
                    || held.iter().filter(|one| **one == person).count() >= OF_ONE_PERSON_PER_STACK
            }
            None => held.len() >= MOST_PER_STACK,
        };
        (!full).then(|| {
            held.push(person);
            Self { busy, person }
        })
    }
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut held = self.busy.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(at) = held.iter().position(|one| *one == self.person) {
            held.swap_remove(at);
        }
    }
}

/// What happened to one stack.
pub(crate) struct StackChanges {
    pub(crate) number: Number,
    pub(crate) name: String,
    pub(crate) environment: String,
    pub(crate) history: History,
    pub(crate) jobs: Vec<job::Job>,
}

/// The stacks of one page.
pub struct Panel<M> {
    sites: RwLock<Vec<Arc<Site<M>>>>,
    launch: Launch,
    /// Where the gateway says who holds each name.
    data: Option<PathBuf>,
    /// The names of the stacks of the list; nothing for a page of folders.
    addresses: Option<Box<dyn AddressBook>>,
}

/// How the alerts of a stack stand.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Watched {
    /// The settings file does not say to watch it.
    Unset,
    /// Nobody watches it now, so nothing is known.
    Off,
    /// A change runs, and alerts wait for its end.
    Paused,
    /// Somebody watches it, and has not looked for long.
    Behind,
    /// Looked at in time.
    On,
}

#[derive(Serialize)]
struct Problems<'a> {
    number: Number,
    name: &'a str,
    environment: &'a str,
    watch: Watched,
    #[serde(skip_serializing_if = "Option::is_none")]
    why: Option<ProgramText>,
    #[serde(flatten)]
    alerts: watch::Alerts,
}

impl<M: Machine + Sync> Panel<M> {
    /// A page for these stacks, numbered from 0 in this order.
    #[must_use]
    pub fn new(stacks: Vec<(Stack, M)>, launch: Launch) -> Self {
        let sites = (0..)
            .zip(stacks)
            .map(|(number, (stack, machine))| {
                Arc::new(Site::new(
                    Number(number),
                    stack.name.clone(),
                    stack.environment.clone(),
                    false,
                    Ok(Ready { stack, machine }),
                ))
            })
            .collect();
        Self {
            sites: RwLock::new(sites),
            launch,
            data: None,
            addresses: None,
        }
    }

    /// A page for the stacks of the list, with their numbers there. One that cannot be used is shown
    /// with why.
    #[must_use]
    pub fn listed(list: Vec<Listed>, machine: &dyn Fn(&Stack) -> M, launch: Launch) -> Self {
        let panel = Self {
            sites: RwLock::new(Vec::new()),
            launch,
            data: None,
            addresses: None,
        };
        panel.update(list, machine);
        panel
    }

    /// Lets `check` say when another stack holds a name, from the data folder.
    #[must_use]
    pub fn names_in(mut self, data: PathBuf) -> Self {
        self.data = Some(data);
        self
    }

    /// Lets the page show the names of the stacks, and change them.
    #[must_use]
    pub fn with_addresses(mut self, addresses: Box<dyn AddressBook>) -> Self {
        self.addresses = Some(addresses);
        self
    }

    /// The names of the stacks, when this page has them.
    pub(crate) fn addresses(&self) -> Result<&dyn AddressBook, Refusal> {
        self.addresses.as_deref().ok_or_else(unknown)
    }

    /// Takes over what the list says now. What was learned about a stack that did not change stays.
    pub fn update(&self, list: Vec<Listed>, machine: &dyn Fn(&Stack) -> M) {
        let mut sites = self.sites.write().unwrap_or_else(PoisonError::into_inner);
        *sites = list
            .into_iter()
            .map(|listed| {
                if let Some(known) = sites.iter().find(|site| site.is(&listed)) {
                    return known.clone();
                }
                let ready = match listed.stack {
                    Some(stack) => Ok(Ready {
                        machine: machine(&stack),
                        stack,
                    }),
                    None => Err(listed.state),
                };
                Arc::new(Site::new(
                    listed.number,
                    listed.name,
                    listed.environment,
                    listed.managed,
                    ready,
                ))
            })
            .collect();
    }

    /// The stacks as they are now.
    pub(crate) fn sites(&self) -> Vec<Arc<Site<M>>> {
        self.sites
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    pub(crate) fn remove_app(&self, number: Number, who: &Asker, name: String) -> Answer {
        let sites = self.sites();
        let site = sites
            .iter()
            .find(|site| site.number == number && site.managed)
            .ok_or_else(unknown)?;
        let ready = site.ready.as_ref().map_err(|_| {
            refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "the app settings cannot be used",
            )
        })?;
        if ready.stack.name != name {
            return Err(refuse(
                StatusCode::BAD_REQUEST,
                "type the app's name to remove it",
            ));
        }
        if act::removed(&ready.stack, &ready.machine) {
            return Err(refuse(StatusCode::CONFLICT, "the app was removed already"));
        }
        ready.begin_order(
            &self.launch,
            who,
            &Order::Change(job::ChangeOrder::RemoveApp { name }),
        )
    }

    /// Answers a request. A change goes on in a program of its own.
    ///
    /// # Errors
    /// Why there is no result, for the page.
    pub fn answer(&self, ask: Ask<'_>) -> Answer {
        let role = ask.caller.role;
        shown_to(role, || self.route(ask))
    }

    fn route(&self, ask: Ask<'_>) -> Answer {
        let mut parts = ask.path.split('/');
        match parts.next() {
            Some("problems") if parts.next().is_none() && ask.method == "GET" => {
                return self.problems();
            }
            Some("stacks") => {}
            _ => return Err(unknown()),
        }
        let Some(number) = parts.next() else {
            if ask.method != "GET" {
                return Err(unknown());
            }
            let all: Vec<_> = self.sites().iter().map(|site| site.overview()).collect();
            return text_of(&all);
        };
        let number = number.parse().map(Number).map_err(|_| unknown())?;
        let site = self
            .sites()
            .into_iter()
            .find(|site| site.number == number)
            .ok_or_else(unknown)?;
        let what = parts.next().unwrap_or_default();
        if parts.next().is_some() {
            return Err(unknown());
        }
        let ready = site.ready.as_ref().map_err(|state| {
            refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                format!(
                    "this stack cannot be used: {}",
                    state.sentence().unwrap_or_default()
                ),
            )
        })?;
        // Only what asks the programs of the stack can hang. Reading its files, ordering a change
        // and answering a question cannot, and are not held up by what does.
        let _turn = match what {
            "status" | "check" | "usage" | "logs" | "services" => Some(
                Turn::take(&site.busy, ask.caller.asker.person()).ok_or_else(|| Refusal {
                    retry_after: Some(5),
                    ..refuse(
                        StatusCode::TOO_MANY_REQUESTS,
                        "this stack answers slowly; try again",
                    )
                })?,
            ),
            _ => None,
        };
        match (ask.method, what) {
            ("GET", "status") => ready.status(&site.look, self.data.as_deref()),
            ("GET", "check") => text_of(&check::run_with_names(
                &ready.stack,
                &ready.machine,
                self.data.as_deref(),
            )),
            ("GET", "usage") => ready.usage(),
            ("GET", "services") => ready.services(),
            ("GET", "history") => ready.history(ask.query),
            ("GET", "logs") => ready.logs(ask.query),
            ("GET", "job") => ready.job(ask.query),
            ("GET", "jobs") => text_of(&ready.jobs().recent(SHOWN).map_err(unreadable)?),
            ("POST", "act") => ready.begin(&self.launch, &ask.caller.asker, ask.body),
            ("POST", "reply") => ready.reply(&ask.caller.asker, ask.body),
            _ => Err(unknown()),
        }
    }

    /// The history and the last changes of every stack that can be used; the number of one whose
    /// files cannot be read.
    pub(crate) fn changes(&self) -> Vec<Result<StackChanges, Number>> {
        self.sites()
            .iter()
            .filter_map(|site| {
                let ready = site.ready.as_ref().ok()?;
                let history = History::read(&ready.stack, &ready.machine).ok();
                let mut ended = site.ended.lock().unwrap_or_else(PoisonError::into_inner);
                let jobs = ready.jobs().summaries(&mut ended).ok();
                Some(match (history, jobs) {
                    (Some(history), Some(jobs)) => Ok(StackChanges {
                        number: site.number,
                        name: site.name.clone(),
                        environment: site.environment.clone(),
                        history,
                        jobs,
                    }),
                    _ => Err(site.number),
                })
            })
            .collect()
    }

    /// Stops showing a stack that was just taken off the list, without waiting for the list to be
    /// read again.
    pub(crate) fn forget(&self, number: Number) {
        self.sites
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .retain(|site| site.number != number);
    }

    /// What the alerts see, for every stack. It reads what the program that watches wrote down, and
    /// asks Docker nothing.
    fn problems(&self) -> Answer {
        let sites = self.sites();
        let all: Vec<_> = sites
            .iter()
            .map(|site| {
                let trouble = site
                    .trouble
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .clone();
                let (watched, why, alerts) = match &site.ready {
                    Ok(ready) => ready.alerts(trouble),
                    Err(state) => (
                        Watched::Off,
                        state.sentence().map(ProgramText::from),
                        watch::Alerts::default(),
                    ),
                };
                Problems {
                    number: site.number,
                    name: &site.name,
                    environment: &site.environment,
                    watch: watched,
                    why,
                    alerts,
                }
            })
            .collect();
        text_of(&all)
    }
}

impl<M: Machine + Sync> Site<M> {
    fn overview(&self) -> serde_json::Value {
        let ready = self.ready.as_ref().ok();
        let version = ready.and_then(|ready| {
            let name = ready.stack.settings.version_setting.as_ref()?;
            let settings = probe::settings(&ready.stack, &ready.machine).unwrap_or_default();
            version::current(&settings, name).ok()
        });
        let set = ready.map(|ready| &ready.stack.settings);
        let mut overview = json!({
            "number": self.number,
            "name": self.name,
            "environment": self.environment,
            "version": version,
            "can_update": set.is_some_and(|set| set.update.is_some() && set.version_setting.is_some()),
            "can_restore": set.is_some_and(|set| !set.rollback.restore_database.is_empty()),
        });
        let why = self.ready.as_ref().err().and_then(State::sentence);
        if let Some(fields) = overview.as_object_mut() {
            if self.managed {
                fields.insert("managed".to_owned(), json!(true));
                if ready.is_some_and(|ready| act::removed(&ready.stack, &ready.machine)) {
                    fields.insert("removed".to_owned(), json!(true));
                }
            }
            if let Some(why) = why {
                fields.insert("problem".to_owned(), json!(ProgramText::from(why)));
            }
        }
        overview
    }
}

impl<M: Machine + Sync> Ready<M> {
    fn jobs(&self) -> Jobs {
        Jobs::of(&self.stack)
    }

    fn alerts(
        &self,
        trouble: Option<ProgramText>,
    ) -> (Watched, Option<ProgramText>, watch::Alerts) {
        let Some(set) = &self.stack.settings.watch else {
            return (Watched::Unset, None, watch::Alerts::default());
        };
        let alerts = watch::alerts(&self.stack, &self.machine);
        // What nobody keeps up to date is not what is there now.
        if !self.machine.locked(&watch::lock_file(&self.stack)) {
            let waiting = alerts.waiting;
            let looked = alerts.looked;
            let old = watch::Alerts {
                looked,
                waiting,
                problems: Vec::new(),
            };
            return (Watched::Off, trouble, old);
        }
        let late = set
            .every
            .0
            .as_secs()
            .saturating_mul(BEHIND)
            .max(LEAST_BEHIND);
        let watched = if self.machine.locked(&lock::change_file(&self.stack)) {
            Watched::Paused
        } else if alerts
            .looked
            .is_some_and(|looked| self.machine.now().saturating_sub(looked) <= late)
        {
            Watched::On
        } else {
            Watched::Behind
        };
        (watched, None, alerts)
    }

    /// One look at a time: who asks during a look waits for it and gets the same answer.
    fn status(&self, last: &Mutex<Option<Look>>, data: Option<&Path>) -> Answer {
        let mut last = last.lock().unwrap_or_else(PoisonError::into_inner);
        let jobs = self.jobs();
        let job = jobs
            .last()
            .and_then(|number| jobs.read(number))
            .map_err(unreadable)?;
        // What was seen before a change began or ended is no longer true.
        let after = (job.id, job.running);
        if let Some(look) = last.as_ref() {
            if look.after == after && look.made.elapsed() < FRESH {
                // Written for each who asks: what one may read, another may not.
                return text_of(&look.report);
            }
        }
        let report = status::run_with_names(&self.stack, &self.machine, data);
        let text = text_of(&report)?;
        *last = Some(Look {
            made: Instant::now(),
            after,
            report,
        });
        Ok(text)
    }

    /// The containers of this stack. Every name in a request is looked up here first.
    fn containers(&self) -> Result<Vec<compose::Container>, Refusal> {
        compose::containers(&self.stack, &self.machine).map_err(|error| self.message(&error))
    }

    fn message(&self, error: &str) -> Refusal {
        match probe::settings(&self.stack, &self.machine) {
            Ok(settings) => failed(message_of(&settings, error)),
            // What cannot be cleaned is not shown.
            Err(error) => failed(error),
        }
    }

    /// The services of the Compose file with the ports it names, for an address to choose from.
    fn services(&self) -> Answer {
        #[derive(Serialize)]
        struct Offered<'a> {
            name: &'a str,
            ports: BTreeSet<u16>,
            on_host: bool,
        }
        let project =
            compose::project(&self.stack, &self.machine).map_err(|error| self.message(&error))?;
        let all: Vec<_> = project
            .services
            .iter()
            .map(|(name, service)| Offered {
                name,
                ports: service
                    .expose
                    .iter()
                    // The gateway speaks TCP only.
                    .filter(|port| !port.ends_with("/udp"))
                    .filter_map(|port| port.split('/').next()?.parse().ok())
                    .chain(
                        service
                            .ports
                            .iter()
                            .filter(|port| port.protocol != "udp")
                            .filter_map(|port| port.target),
                    )
                    .collect(),
                on_host: service.network_mode == "host",
            })
            .collect();
        text_of(&all)
    }

    fn usage(&self) -> Answer {
        let containers = self.containers()?;
        let running: Vec<&str> = containers
            .iter()
            .filter(|container| container.state == "running")
            .map(|container| container.name.as_str())
            .collect();
        text_of(&compose::usage(&self.machine, &running).map_err(|error| self.message(&error))?)
    }

    /// The newest changes, oldest first; `next` is what to ask with `before=` for the older ones.
    fn history(&self, query: &str) -> Answer {
        #[derive(Serialize)]
        struct Page<'a> {
            attempts: &'a [Attempt],
            next: Option<usize>,
        }
        let history =
            History::read(&self.stack, &self.machine).map_err(|error| failed(error.to_string()))?;
        let all = history.attempts;
        let end = value(query, "before")
            .and_then(|before| before.parse().ok())
            .map_or(all.len(), |before: usize| before.min(all.len()));
        let start = end.saturating_sub(HISTORY_PAGE);
        text_of(&Page {
            attempts: all.get(start..end).unwrap_or_default(),
            next: (start > 0).then_some(start),
        })
    }

    fn logs(&self, query: &str) -> Answer {
        let name = value(query, "name").ok_or_else(unknown)?;
        if !self.containers()?.iter().any(|one| one.name == name) {
            return Err(unknown());
        }
        // Without the env file there is nothing to compare with, so nothing could be hidden.
        let settings = probe::settings(&self.stack, &self.machine).map_err(failed)?;
        let lines = compose::logs(&self.machine, name, LOG_LINES)
            .map_err(|error| failed(message_of(&settings, &error)))?;
        let lines: Vec<_> = lines
            .iter()
            .map(|line| {
                let (time, text) = line.split_once(' ').unwrap_or((line, ""));
                let text = ProgramText::from(probe::clean(&settings, text));
                json!({ "time": time, "text": text })
            })
            .collect();
        text_of(&lines)
    }

    /// A change, or the last one, with the lines from number `after` on.
    fn job(&self, query: &str) -> Answer {
        let number = |name| value(query, name).and_then(|text| text.parse::<u64>().ok());
        let jobs = self.jobs();
        let id = match number("id") {
            Some(id) => id,
            None => jobs.last().map_err(unreadable)?,
        };
        let job = jobs.read(id).map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => unknown(),
            _ => unreadable(error),
        })?;
        let after = number("after")
            .unwrap_or(0)
            .try_into()
            .unwrap_or(usize::MAX);
        let mut answer = serde_json::to_value(&job).map_err(|error| failed(error.to_string()))?;
        if let Some(answer) = answer.as_object_mut() {
            let lines = job.lines.get(after..).unwrap_or_default();
            let (left_out, lines) = newest(lines);
            answer.insert("left_out".to_owned(), json!(left_out));
            answer.insert("lines".to_owned(), json!(lines));
            answer.insert("next".to_owned(), json!(job.lines.len()));
        }
        text_of(&answer)
    }

    fn begin(&self, launch: &Launch, asker: &Asker, body: &str) -> Answer {
        let order: Order = object(body)
            .ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "this is not something to do"))?;
        if order.is_removal() {
            return Err(refuse(StatusCode::FORBIDDEN, "use the app removal form"));
        }
        self.begin_order(launch, asker, &order)
    }

    fn begin_order(&self, launch: &Launch, asker: &Asker, order: &Order) -> Answer {
        let jobs = self.jobs();
        let last = jobs
            .last()
            .and_then(|number| jobs.read(number))
            .map_err(unreadable)?;
        if last.running {
            return Err(refuse(
                StatusCode::CONFLICT,
                format!("\"{}\" still runs", last.title),
            ));
        }
        let order_text = text_of(order)?;
        let (id, file) = jobs
            .begin(&order.title(), self.machine.now(), Some(asker))
            .map_err(|error| match error.kind() {
                io::ErrorKind::AlreadyExists => {
                    refuse(StatusCode::CONFLICT, "another page was faster; look again")
                }
                _ => failed(format!("cannot write down what begins: {error}")),
            })?;
        let ours = file.try_clone().map_err(unreadable)?;
        if let Err(error) = launch(&self.stack, id, &order_text, file) {
            let problem = format!("cannot start it: {error}");
            // Without this line it counts as interrupted, which is true as well.
            drop(job::fail(&ours, self.machine.now(), &problem));
            return Err(refuse(StatusCode::SERVICE_UNAVAILABLE, problem));
        }
        text_of(&json!({ "id": id }))
    }

    fn reply(&self, asker: &Asker, body: &str) -> Answer {
        let reply: Reply =
            object(body).ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "this is not an answer"))?;
        let late = || refuse(StatusCode::CONFLICT, "nobody waits for this answer now");
        let jobs = self.jobs();
        let job = jobs.read(reply.job).map_err(|_| late())?;
        if job.question.map(|question| question.number) != Some(reply.question) {
            return Err(late());
        }
        if !asker.may_answer(job.by.as_ref()) {
            return Err(refuse(
                StatusCode::FORBIDDEN,
                "a key answers only the questions of its own changes",
            ));
        }
        jobs.reply(reply.job, reply.question, reply.yes, Some(asker))
            .map_err(|error| match error.kind() {
                io::ErrorKind::AlreadyExists => late(),
                _ => unreadable(error),
            })?;
        text_of(&json!({}))
    }
}

/// What ends a line that was cut.
const CUT: &str = " [cut: the line is longer than one answer holds]";

/// The newest lines that fit in one answer, and how many before them are left out. A line that
/// is longer than a whole answer is cut to the room that is left, and marked.
fn newest(lines: &[ProgramText]) -> (usize, Vec<Cow<'_, ProgramText>>) {
    // The quotes and the comma count too, so that empty lines end somewhere.
    const AROUND: usize = 3;
    let mut room = JOB_BYTES;
    let mut kept = Vec::new();
    for line in lines.iter().rev() {
        let size = line.len().saturating_add(AROUND);
        if let Some(left) = room.checked_sub(size) {
            room = left;
            kept.push(Cow::Borrowed(line));
            continue;
        }
        let space = room.checked_sub(CUT.len().saturating_add(AROUND));
        if let Some(space) = space.filter(|_| size > JOB_BYTES) {
            let start = &line[..line.floor_char_boundary(space)];
            kept.push(Cow::Owned(format!("{start}{CUT}").into()));
        }
        break;
    }
    kept.reverse();
    (lines.len().saturating_sub(kept.len()), kept)
}

/// An order from its text. Only an object is one: a list would be read field by field.
pub(crate) fn object<T: DeserializeOwned>(body: &str) -> Option<T> {
    let body = body.trim_start();
    body.starts_with('{')
        .then(|| serde_json::from_str(body).ok())
        .flatten()
}

/// A value of the query. The page sends names of containers and numbers only, which need no decoding.
fn value<'a>(query: &'a str, name: &str) -> Option<&'a str> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_longer_than_one_answer_is_cut_and_marked() {
        // Two bytes each, so the cut can fall inside one.
        let long = ProgramText::from("é".repeat(JOB_BYTES));
        let after = ProgramText::from("done");
        for lines in [vec![long.clone()], vec![long.clone(), after.clone()]] {
            let (left_out, kept) = newest(&lines);
            assert_eq!((left_out, kept.len()), (0, lines.len()));
            assert!(kept[0].starts_with("éé") && kept[0].ends_with(CUT));
            assert!(kept.iter().map(|line| line.len() + 3).sum::<usize>() <= JOB_BYTES);
        }
        // A line that would fit an answer of its own is left for one, not cut.
        let half = ProgramText::from("x".repeat(JOB_BYTES / 2));
        let lines = [after.clone(), half.clone(), half];
        let (left_out, kept) = newest(&lines);
        assert_eq!((left_out, kept.len()), (2, 1));
        assert!(!kept[0].ends_with(CUT));
    }
}
