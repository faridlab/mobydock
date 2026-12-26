//! `orcargo watch`: looks at the stack again and again, and tells when a problem starts and ends.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::compose;
use crate::config::Stack;
use crate::gateway;
use crate::history;
use crate::lock;
use crate::machine::Machine;
use crate::probe;
use crate::report::{Finding, Outcome, Service};
use crate::settings::Settings;
use crate::status;
use crate::telegram::{Chat, ChatError};
use crate::text::ProgramText;
use crate::time::utc;
use crate::units::Length;

/// A problem is told, and is over, when this many looks in a row agree. One bad minute is no news.
const SURE: u32 = 2;
/// Backups and certificates change slowly and can cost a request elsewhere, so a good answer is kept
/// this long.
const KEEP_GOOD: u64 = 15 * 60;
/// A service that Docker restarted this often in this time is broken, also when it runs right now.
const RESTARTS: usize = 3;
const RESTART_TIME: u64 = 15 * 60;
/// A message this old says when it was written.
const LATE: u64 = 5 * 60;
/// Telegram takes 4,096 characters.
const LONGEST_MESSAGE: usize = 3_500;
/// The most lines that wait while nothing can be sent.
const MOST_WAITING: usize = 100;

/// Why watching cannot start.
#[derive(Debug, Error)]
pub enum WatchError {
    /// The settings file does not say how to watch.
    #[error("`{0}` has no `watch` part in the settings file")]
    NotSet(String),
    /// The env file cannot be read.
    #[error("{0}")]
    EnvFile(String),
    /// The chat cannot be used.
    #[error(transparent)]
    Chat(#[from] ChatError),
}

/// One problem that is there now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Problem {
    /// When it was first seen.
    since: u64,
    /// How many looks in a row saw it, up to `SURE`.
    seen: u32,
    /// How many looks in a row did not see it any more.
    gone: u32,
    /// What the last look that saw it said.
    #[serde(default)]
    detail: ProgramText,
}

/// How often Docker restarted a container.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Restarts {
    count: u64,
    /// The moments a restart was seen, the last few only.
    times: Vec<u64>,
}

/// A line that must still be sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Line {
    time: u64,
    text: String,
}

/// What is remembered between two looks, also when the program stops in between.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Memory {
    problems: BTreeMap<String, Problem>,
    restarts: BTreeMap<String, Restarts>,
    waiting: Vec<Line>,
    /// When the last whole look was; 0 before the first one.
    looked: u64,
}

/// What the alerts of a stack see now.
#[derive(Debug, Default, Serialize)]
pub struct Alerts {
    /// When the last look was; absent before the first one.
    pub looked: Option<u64>,
    /// How many messages wait to be sent.
    pub waiting: usize,
    /// The problems that two looks in a row saw, so an alert was made for them.
    pub problems: Vec<Open>,
}

/// One problem that is there now.
#[derive(Debug, Serialize)]
pub struct Open {
    /// What is wrong: a service, or something such as the disk.
    pub label: String,
    /// When it was first seen.
    pub since: u64,
    /// What the last look that saw it said.
    pub detail: ProgramText,
}

/// What the program that watches this stack last wrote down. It changes nothing.
#[must_use]
pub fn alerts(stack: &Stack, machine: &dyn Machine) -> Alerts {
    let memory = remembered(stack, machine);
    Alerts {
        looked: (memory.looked > 0).then_some(memory.looked),
        waiting: memory.waiting.len(),
        problems: memory
            .problems
            .into_iter()
            .filter(|(_, problem)| problem.seen >= SURE)
            .map(|(label, problem)| Open {
                label,
                since: problem.since,
                detail: problem.detail,
            })
            .collect(),
    }
}

/// The file that the one program that watches this stack holds.
#[must_use]
pub fn lock_file(stack: &Stack) -> PathBuf {
    history::folder(stack).join("watch.lock")
}

/// Without a file, or with one that a crash left broken, watching starts afresh. At worst a problem
/// is told a second time.
fn remembered(stack: &Stack, machine: &dyn Machine) -> Memory {
    machine
        .read(&file(stack))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// How one thing looks now.
#[derive(Debug, PartialEq, Eq)]
enum Look {
    Bad(String),
    Good(String),
    /// Neither: what was known before stays.
    Between,
}

/// Watches one stack.
pub struct Watcher<'a> {
    stack: &'a Stack,
    machine: &'a dyn Machine,
    chat: Chat,
    memory: Memory,
    /// The last slow answers, and when they were given.
    slow: Option<(u64, Vec<Finding>)>,
    /// The data folder, for the certificates of the addresses.
    data: Option<PathBuf>,
}

impl<'a> Watcher<'a> {
    /// Reads the settings and what was known before.
    ///
    /// # Errors
    /// When the settings to watch are not complete.
    pub fn new(stack: &'a Stack, machine: &'a dyn Machine) -> Result<Self, WatchError> {
        let config = stack
            .settings
            .watch
            .as_ref()
            .ok_or_else(|| WatchError::NotSet(stack.environment.clone()))?;
        let settings = probe::settings(stack, machine).map_err(WatchError::EnvFile)?;
        let chat = Chat::new(&config.telegram, settings)?;
        let memory = remembered(stack, machine);
        Ok(Self {
            stack,
            machine,
            chat,
            memory,
            slow: None,
            data: None,
        })
    }

    /// Also looks at the certificates of the addresses that the gateway of this data folder serves.
    #[must_use]
    pub fn names_in(mut self, data: PathBuf) -> Self {
        self.data = Some(data);
        self
    }

    /// Sends a message to see whether it arrives.
    ///
    /// # Errors
    /// Why it did not.
    pub fn test(&self) -> Result<(), crate::telegram::SendError> {
        self.chat.send(
            self.machine,
            &format!("{}\nThis is a test. Alerts arrive here.", self.title()),
        )
    }

    /// Looks once, and sends what is new. The answer is what to write in the log.
    pub fn look(&mut self) -> Vec<String> {
        // During an update the application is stopped on purpose, and somebody is looking.
        if self.machine.locked(&lock::change_file(self.stack)) {
            return Vec::new();
        }
        let before = self.memory.clone();
        let mut log = Vec::new();
        let (looks, complete) = self.looks();
        self.compare(looks, complete);
        self.memory.looked = self.machine.now();
        // Written before sending: a crash in between sends a message twice, never not at all.
        self.save(&before, &mut log);
        let before = self.memory.clone();
        self.send(&mut log);
        self.save(&before, &mut log);
        log
    }

    fn title(&self) -> String {
        format!("{} {}", self.stack.name, self.stack.environment)
    }

    /// How everything looks, and whether the services could be seen at all.
    fn looks(&mut self) -> (BTreeMap<String, Look>, bool) {
        let read = probe::settings(self.stack, self.machine).ok();
        let empty = Settings::default();
        let settings = read.as_ref().unwrap_or(&empty);
        let seen = status::quick(self.stack, self.machine);
        let slow = self.slow(settings);
        let complete = seen.docker
            && !seen
                .findings
                .iter()
                .any(|finding| finding.label == status::SERVICES);
        // Asked at every look: a gateway that stopped takes every name down.
        let names = gateway::running(self.stack, self.machine, self.data.as_deref());
        let mut looks = BTreeMap::new();
        for finding in seen.findings.iter().chain(&slow).chain(&names) {
            if self.is_off(&finding.label, read.as_ref()) {
                continue;
            }
            let detail = finding.detail.clone().into_string();
            let look = match finding.outcome {
                Outcome::Fail | Outcome::Warn => Look::Bad(detail),
                Outcome::Ok => Look::Good(detail),
                // What cannot be looked at is no news: it neither opens nor ends a problem.
                Outcome::Unknown => Look::Between,
            };
            looks.insert(finding.label.clone(), look);
        }
        if complete {
            self.count_restarts(&seen.services);
            for service in &seen.services {
                // Several containers can belong to one service; a bad one counts.
                let look = self.look_at(service);
                let known = looks.get(&service.service);
                if !matches!(known, Some(Look::Bad(_))) || matches!(look, Look::Bad(_)) {
                    looks.insert(service.service.clone(), look);
                }
            }
        }
        (looks, complete)
    }

    /// Whether the settings do not ask for this check. Then it is as one that is not there, which
    /// ends a problem it had.
    fn is_off(&self, label: &str, settings: Option<&Settings>) -> bool {
        let health = &self.stack.settings.health;
        match label {
            "backup" => self.stack.settings.backup.is_none(),
            "application" => health.url.is_none() && health.command.is_none(),
            "certificate" => {
                let https = |address: &str| address.starts_with("https://");
                match &health.certificate {
                    // An env file that cannot be read says nothing about the address.
                    Some(certificate) => settings.is_some_and(|settings| {
                        !https(settings.get(&certificate.address_setting).unwrap_or(""))
                    }),
                    None => !health.url.as_deref().is_some_and(https),
                }
            }
            _ => false,
        }
    }

    fn look_at(&self, service: &Service) -> Look {
        let often = self
            .memory
            .restarts
            .get(&service.container)
            .map_or(0, |restarts| restarts.times.len());
        if often >= RESTARTS {
            let time = Length(Duration::from_secs(RESTART_TIME));
            return Look::Bad(format!("restarted {often} times or more within {time}"));
        }
        let detail = match (service.state.as_str(), service.health.as_str()) {
            ("running", "no check") => "runs; it has no health check".to_owned(),
            (state, "-") => state.to_owned(),
            (state, health) => format!("{state}, {health}"),
        };
        match service.outcome {
            Outcome::Fail if service.since.is_empty() => Look::Bad(detail),
            Outcome::Fail => Look::Bad(format!("{detail}: {}", service.since)),
            Outcome::Warn => Look::Between,
            Outcome::Ok | Outcome::Unknown => Look::Good(detail),
        }
    }

    fn slow(&mut self, settings: &Settings) -> Vec<Finding> {
        let now = self.machine.now();
        if let Some((time, findings)) = &self.slow {
            let good = findings
                .iter()
                .all(|finding| matches!(finding.outcome, Outcome::Ok | Outcome::Unknown));
            if good && now.saturating_sub(*time) < KEEP_GOOD {
                return findings.clone();
            }
        }
        let mut findings = status::slow(self.stack, self.machine, settings);
        findings.extend(gateway::certificates(
            self.stack,
            self.machine,
            self.data.as_deref(),
        ));
        self.slow = Some((now, findings.clone()));
        findings
    }

    fn count_restarts(&mut self, services: &[Service]) {
        let names: Vec<&str> = services
            .iter()
            .map(|service| service.container.as_str())
            .filter(|name| !name.is_empty())
            .collect();
        let counts = compose::restarts(self.machine, &names);
        let now = self.machine.now();
        let old = std::mem::take(&mut self.memory.restarts);
        for (name, count) in counts {
            let mut restarts = old.get(&name).cloned().unwrap_or(Restarts {
                count,
                times: Vec::new(),
            });
            // A new container starts at zero again; that is not a restart.
            let more = count.saturating_sub(restarts.count);
            restarts.count = count;
            let more = usize::try_from(more).unwrap_or(RESTARTS).min(RESTARTS);
            restarts.times.extend(std::iter::repeat_n(now, more));
            restarts
                .times
                .retain(|time| now.saturating_sub(*time) < RESTART_TIME);
            let extra = restarts.times.len().saturating_sub(RESTARTS);
            restarts.times.drain(..extra);
            self.memory.restarts.insert(name, restarts);
        }
    }

    fn compare(&mut self, mut looks: BTreeMap<String, Look>, complete: bool) {
        if complete {
            // What is not in the stack any more cannot be a problem.
            let gone: BTreeSet<String> = self.memory.problems.keys().cloned().collect();
            let unread = looks.contains_key(gateway::CERTIFICATES)
                || matches!(looks.get(gateway::RUNNING), Some(Look::Between));
            for name in gone {
                // Without the file of the gateway nobody knows which addresses there are.
                if unread && gateway::of_names(&name) {
                    continue;
                }
                looks
                    .entry(name)
                    .or_insert_with(|| Look::Good("no longer there".to_owned()));
            }
        }
        let now = self.machine.now();
        for (name, look) in looks {
            match look {
                Look::Between => {}
                Look::Bad(detail) => {
                    let problem = self.memory.problems.entry(name.clone()).or_insert(Problem {
                        since: now,
                        seen: 0,
                        gone: 0,
                        detail: ProgramText::default(),
                    });
                    problem.gone = 0;
                    problem.detail = detail.as_str().into();
                    if problem.seen < SURE {
                        problem.seen += 1;
                        if problem.seen == SURE {
                            self.tell(now, format!("🔴 {name}: {detail}"));
                        }
                    }
                }
                Look::Good(detail) => {
                    let Some(problem) = self.memory.problems.get_mut(&name) else {
                        continue;
                    };
                    problem.gone += 1;
                    let (since, told) = (problem.since, problem.seen >= SURE);
                    if !told {
                        self.memory.problems.remove(&name);
                    } else if problem.gone >= SURE {
                        self.memory.problems.remove(&name);
                        let time = Length(Duration::from_secs(now.saturating_sub(since)));
                        self.tell(now, format!("🟢 {name}: over after {time}; {detail}"));
                    }
                }
            }
        }
    }

    fn tell(&mut self, time: u64, text: String) {
        self.memory.waiting.push(Line { time, text });
        let extra = self.memory.waiting.len().saturating_sub(MOST_WAITING);
        self.memory.waiting.drain(..extra);
    }

    /// Sends what waits. What does not arrive waits for the next look.
    fn send(&mut self, log: &mut Vec<String>) {
        while !self.memory.waiting.is_empty() {
            let now = self.machine.now();
            let mut text = self.title();
            let mut lines = 0;
            for line in &self.memory.waiting {
                let line = if now.saturating_sub(line.time) > LATE {
                    format!("{} ({})", line.text, utc(line.time))
                } else {
                    line.text.clone()
                };
                if lines > 0 && text.chars().count() + line.chars().count() > LONGEST_MESSAGE {
                    break;
                }
                text.push('\n');
                text.push_str(&line);
                lines += 1;
            }
            if let Err(error) = self.chat.send(self.machine, &text) {
                log.push(format!(
                    "{} waiting, not sent: {error}",
                    self.memory.waiting.len()
                ));
                return;
            }
            log.extend(
                self.memory
                    .waiting
                    .drain(..lines)
                    .map(|line| format!("sent: {}", line.text)),
            );
        }
    }

    /// Writes down what is known, when it changed. A full disk must not stop the alert about it, so a
    /// failure only goes to the log.
    fn save(&self, before: &Memory, log: &mut Vec<String>) {
        if self.memory == *before {
            return;
        }
        let path = file(self.stack);
        let result = serde_json::to_string(&self.memory)
            .map_err(std::io::Error::from)
            .and_then(|text| {
                if self.machine.exists(&path) {
                    self.machine.replace(&path, &text)
                } else {
                    self.machine.append(&path, &text)
                }
            });
        if let Err(error) = result {
            log.push(format!("cannot write {}: {error}", path.display()));
        }
    }
}

fn file(stack: &Stack) -> PathBuf {
    history::folder(stack).join("watch.json")
}
