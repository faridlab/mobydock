//! What Docker Compose says about each stack that has an address. It is asked on a thread of its own
//! and only when a file of the stack changed, so that one that is slow holds up no other.

use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeSet, HashMap};
use std::hash::{Hash as _, Hasher as _};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, TryRecvError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use super::file::Question;
use super::leads::{self, Leads, Listens};
use super::name::Name;
use super::plan::{Project, Service};
use super::way;
use crate::compose;
use crate::config::Stack;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::store::Number;

/// After a success, asked again after this long, for what a Compose file takes from other files.
const AGAIN: Duration = Duration::from_mins(5);
/// After a failure, sooner.
const AGAIN_AFTER_FAILURE: Duration = Duration::from_secs(30);

/// One question about each name in this long.
const ASK_AGAIN: Duration = Duration::from_mins(1);
/// Nobody waits longer than this for DNS and the answers of a name.
const LONGEST_LOOK: Duration = Duration::from_secs(30);

type Answer = Result<Project, String>;

struct Slot {
    /// The settings and files that were asked about.
    key: u64,
    asked: Instant,
    answer: Option<Answer>,
    waiting: Option<Receiver<Answer>>,
}

impl Slot {
    fn take(&mut self, got: Result<Answer, TryRecvError>) {
        match got {
            Ok(answer) => self.answer = Some(answer),
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => {
                self.answer = Some(Err("asking Docker Compose broke off".to_owned()));
            }
        }
        self.waiting = None;
    }
}

/// Whether one public name leads here.
struct Lead {
    asked: Instant,
    answer: Option<Leads>,
    waiting: Option<Receiver<Leads>>,
}

/// A dry run that is taking longer than somebody wanted to wait.
struct DryRun {
    key: u64,
    asked: Instant,
    waiting: Receiver<Changes>,
}

/// The networks of a stack that `up` would make anew, or why that cannot be told.
type Changes = Result<BTreeSet<String>, String>;

/// An answer that came this long after it was asked for says too little about now.
const OLD: Duration = Duration::from_secs(60);

/// What is known about the stacks, and whether their public names lead here.
pub struct Projects<M> {
    machine: Box<dyn Fn(&Stack) -> M + Send>,
    slots: HashMap<i64, Slot>,
    leads: HashMap<Name, Lead>,
    dry_runs: HashMap<i64, DryRun>,
}

/// Changes when a setting of the stack, or a file Compose reads for it, changes.
fn key(stack: &Stack, machine: &dyn Machine) -> u64 {
    let mut hasher = DefaultHasher::new();
    format!("{stack:?}").hash(&mut hasher);
    let file = stack.path(&stack.settings.compose_file);
    let beside = [
        "compose.override.yaml",
        "compose.override.yml",
        "docker-compose.override.yaml",
        "docker-compose.override.yml",
        ".env",
    ]
    .map(|name| file.with_file_name(name));
    let env_file = stack
        .settings
        .env_file
        .as_ref()
        .map(|path| stack.path(path));
    for path in beside.into_iter().chain([file]).chain(env_file) {
        machine.read(&path).ok().hash(&mut hasher);
    }
    hasher.finish()
}

/// A path without its `.` and `..`, as Compose writes the folder of a project.
fn plain(path: &Path) -> PathBuf {
    let mut plain = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => drop(plain.pop()),
            part => plain.push(part),
        }
    }
    plain
}

fn ask(stack: &Stack, machine: &dyn Machine) -> Answer {
    let settings = probe::settings(stack, machine)?;
    let project =
        compose::project(stack, machine).map_err(|error| message_of(&settings, &error))?;
    let file = plain(&stack.path(&stack.settings.compose_file));
    let networks = project.networks;
    let services = project
        .services
        .into_iter()
        .map(|(name, service)| {
            let networks = service
                .networks
                .into_keys()
                .filter_map(|key| Some(networks.get(&key)?.name.clone()))
                .collect();
            let service = Service {
                on_host: service.network_mode == "host",
                networks,
            };
            (name, service)
        })
        .collect();
    Ok(Project {
        name: project.name,
        folder: file.parent().map(Path::to_owned).unwrap_or_default(),
        services,
    })
}

impl<M: Machine + Send + 'static> Projects<M> {
    /// Nothing is known yet. `machine` gives the machine in the folder of a stack.
    pub fn new(machine: impl Fn(&Stack) -> M + Send + 'static) -> Self {
        Self {
            machine: Box::new(machine),
            slots: HashMap::new(),
            leads: HashMap::new(),
            dry_runs: HashMap::new(),
        }
    }

    /// Asks Compose what `up` would do with the networks of a stack, and waits at most `limit` for
    /// it. Nothing is the answer of one that is still out; a later call takes it. An answer is
    /// given once, so that each question is about the stack as it is.
    pub fn changes(
        &mut self,
        number: Number,
        stack: &Arc<Stack>,
        limit: Duration,
    ) -> Option<Result<BTreeSet<String>, String>> {
        let machine = (self.machine)(stack);
        let key = key(stack, &machine);
        let kept = self
            .dry_runs
            .remove(&number.0)
            .filter(|one| one.key == key && one.asked.elapsed() < OLD);
        let dry_run = if let Some(dry_run) = kept {
            dry_run
        } else {
            let (sender, waiting) = mpsc::channel();
            let stack = Arc::clone(stack);
            let thread = std::thread::Builder::new().name(format!("dry run {number}"));
            // Nobody listens when the stack is gone meanwhile.
            let asked = thread.spawn(move || drop(sender.send(way::in_the_way(&stack, &machine))));
            if let Err(error) = asked {
                return Some(Err(format!("cannot ask Docker Compose: {error}")));
            }
            DryRun {
                key,
                asked: Instant::now(),
                waiting,
            }
        };
        match dry_run.waiting.recv_timeout(limit) {
            Ok(answer) => Some(answer),
            Err(RecvTimeoutError::Disconnected) => {
                Some(Err("asking Docker Compose broke off".to_owned()))
            }
            Err(RecvTimeoutError::Timeout) => {
                self.dry_runs.insert(number.0, dry_run);
                None
            }
        }
    }

    /// Takes what has answered about a name, and asks again after a minute. It does not wait. DNS
    /// and the question go out on a thread of their own.
    pub fn lead(
        &mut self,
        name: &Name,
        stack: &Stack,
        question: Option<&Question>,
        gateway: Listens,
    ) {
        let lead = self.leads.entry(name.clone()).or_insert(Lead {
            asked: Instant::now(),
            answer: None,
            waiting: None,
        });
        if let Some(waiting) = &lead.waiting {
            match waiting.try_recv() {
                Ok(answer) => (lead.answer, lead.waiting) = (Some(answer), None),
                Err(TryRecvError::Empty) => {}
                Err(TryRecvError::Disconnected) => lead.waiting = None,
            }
        }
        let due = lead.answer.is_none() || lead.asked.elapsed() >= ASK_AGAIN;
        if lead.waiting.is_some() || !due {
            return;
        }
        let machine = (self.machine)(stack);
        let (sender, receiver) = mpsc::channel();
        let (name, question) = (name.clone(), question.cloned());
        let thread = std::thread::Builder::new().name(format!("dns {name}"));
        let asked = thread.spawn(move || {
            // Nobody listens when the name is gone meanwhile.
            drop(sender.send(leads::look(&machine, &name, question.as_ref(), gateway)));
        });
        // Without a thread the name is asked about at the next round.
        if asked.is_ok() {
            lead.asked = Instant::now();
            lead.waiting = Some(receiver);
        }
    }

    /// How long until DNS is asked about a name again; nothing when the next look asks.
    #[must_use]
    pub fn asks_again_in(&self, name: &Name) -> Option<Duration> {
        let lead = self.leads.get(name)?;
        lead.answer.as_ref()?;
        ASK_AGAIN.checked_sub(lead.asked.elapsed())
    }

    /// The last answer about a name.
    #[must_use]
    pub fn leads(&self, name: &Name) -> Option<Leads> {
        self.leads.get(name)?.answer.clone()
    }

    /// Waits for the names that are being looked up, up to `limit`: a resolver may never answer.
    pub fn wait_for_names(&mut self, limit: Duration) {
        let until = Instant::now() + limit.min(LONGEST_LOOK);
        for lead in self.leads.values_mut() {
            if let Some(waiting) = &lead.waiting {
                let left = until.saturating_duration_since(Instant::now());
                if let Ok(answer) = waiting.recv_timeout(left) {
                    (lead.answer, lead.waiting) = (Some(answer), None);
                }
            }
        }
    }

    /// Takes what has answered, and asks again when something changed. It does not wait.
    pub fn look(&mut self, number: Number, stack: Arc<Stack>) {
        let machine = (self.machine)(&stack);
        let key = key(&stack, &machine);
        let slot = self.slots.entry(number.0).or_insert(Slot {
            key,
            asked: Instant::now(),
            answer: None,
            waiting: None,
        });
        if let Some(waiting) = &slot.waiting {
            slot.take(waiting.try_recv());
        }
        let again = match &slot.answer {
            Some(Err(_)) => AGAIN_AFTER_FAILURE,
            _ => AGAIN,
        };
        let due = slot.answer.is_none() || slot.key != key || slot.asked.elapsed() >= again;
        if slot.waiting.is_none() && due {
            let (sender, receiver) = mpsc::channel();
            let thread = std::thread::Builder::new().name(format!("compose {number}"));
            // Nobody listens when the stack is gone meanwhile.
            let asked = thread.spawn(move || drop(sender.send(ask(&stack, &machine))));
            if let Err(error) = asked {
                slot.answer = Some(Err(format!("cannot ask Docker Compose: {error}")));
                return;
            }
            slot.key = key;
            slot.asked = Instant::now();
            slot.waiting = Some(receiver);
        }
    }

    /// Waits for every question that is out. Each one ends by itself, after the time Compose gets.
    pub fn wait(&mut self) {
        for slot in self.slots.values_mut() {
            if let Some(waiting) = &slot.waiting {
                let got = waiting.recv().map_err(|_| TryRecvError::Disconnected);
                slot.take(got);
            }
        }
    }

    /// The last answer about a stack.
    #[must_use]
    pub fn answer(&self, number: Number) -> Option<Result<Project, String>> {
        self.slots.get(&number.0)?.answer.clone()
    }
}
