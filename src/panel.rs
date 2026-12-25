//! What the web page can ask and do. The rules of a change are those of [`crate::act`] and
//! [`crate::update`]; here a page takes the place of the terminal.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::Scope;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::act::{self, Action};
use crate::config::Stack;
use crate::history::History;
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::update::{self, Database, Person};
use crate::version::{self, Version};
use crate::{check, compose, lock, status};

/// Pages that ask at the same time get one look: it runs Docker and the commands of the stack.
const FRESH: Duration = Duration::from_secs(5);
/// How long a question waits. Then the answer is no, so a closed page does not hold the stack.
const PATIENCE: Duration = Duration::from_mins(10);
/// The most lines of a change that are kept for the page.
const MOST_LINES: usize = 10_000;
/// The lines of a log that the page shows.
const LOG_LINES: u32 = 500;

/// A request of the page, after its key was checked.
#[derive(Debug, Clone, Copy)]
pub struct Ask<'a> {
    /// `GET` or `POST`.
    pub method: &'a str,
    /// The path after `/api/`.
    pub path: &'a str,
    /// The part after `?`, or nothing.
    pub query: &'a str,
    /// The JSON that came along, or nothing.
    pub body: &'a str,
}

/// Why there is no result: the status line, and a sentence for the page.
#[derive(Debug, PartialEq, Eq)]
pub struct Refusal {
    /// Such as `404 Not Found`.
    pub status: &'static str,
    /// What to show.
    pub message: String,
}

type Answer = Result<String, Refusal>;

fn refuse(status: &'static str, message: impl Into<String>) -> Refusal {
    Refusal {
        status,
        message: message.into(),
    }
}

fn unknown() -> Refusal {
    refuse("404 Not Found", "there is nothing here")
}

fn failed(message: impl Into<String>) -> Refusal {
    refuse("502 Bad Gateway", message)
}

fn text_of(value: &impl Serialize) -> Answer {
    serde_json::to_string(value)
        .map_err(|error| refuse("500 Internal Server Error", error.to_string()))
}

/// What a page can start.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Order {
    Act(Action),
    Change(ChangeOrder),
}

#[derive(Debug, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case", deny_unknown_fields)]
enum ChangeOrder {
    Update { version: Version },
    Rollback { database: Option<Choice> },
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Choice {
    Keep,
    Restore,
}

impl Order {
    fn title(&self) -> String {
        match self {
            Self::Act(Action::Start { name }) => format!("Start {name}"),
            Self::Act(Action::Stop { name }) => format!("Stop {name}"),
            Self::Act(Action::Restart { name }) => format!("Restart {name}"),
            Self::Act(Action::StartAll) => "Start everything".to_owned(),
            Self::Act(Action::StopAll) => "Stop everything".to_owned(),
            Self::Change(ChangeOrder::Update { version }) => format!("Update to {version}"),
            Self::Change(ChangeOrder::Rollback { .. }) => "Go back".to_owned(),
        }
    }

    fn carry_out(
        &self,
        stack: &Stack,
        machine: &dyn Machine,
        person: &mut dyn Person,
    ) -> Result<(), String> {
        let _lock = lock::change(stack).map_err(|error| error.to_string())?;
        match self {
            Self::Act(action) => {
                act::run(stack, machine, person, action).map_err(|error| error.to_string())
            }
            Self::Change(ChangeOrder::Update { version }) => {
                update::update(stack, machine, person, version).map_err(|error| error.to_string())
            }
            Self::Change(ChangeOrder::Rollback { database }) => {
                let database = database.map(|choice| match choice {
                    Choice::Keep => Database::Keep,
                    Choice::Restore => Database::Restore,
                });
                update::rollback(stack, machine, person, database)
                    .map_err(|error| error.to_string())
            }
        }
    }
}

/// The answer to the question of a change. The numbers say which question the person saw.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reply {
    job: u64,
    question: u64,
    yes: bool,
}

#[derive(Debug, Clone, Serialize)]
struct Question {
    number: u64,
    text: String,
}

/// The change that runs now, or the last one.
#[derive(Debug, Default)]
struct Job {
    id: u64,
    title: String,
    lines: Vec<String>,
    /// How many of the first lines are gone.
    dropped: usize,
    asked: u64,
    question: Option<Question>,
    reply: Option<bool>,
    /// Absent while it runs; then nothing, or what went wrong.
    ended: Option<Result<(), String>>,
}

#[derive(Debug, Default)]
struct Work {
    job: Mutex<Job>,
    replied: Condvar,
}

impl Work {
    fn job(&self) -> MutexGuard<'_, Job> {
        // Every change of a job is complete in itself, so one after a panic can still be read.
        self.job.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The person who looks at the page.
struct Viewer<'a> {
    work: &'a Work,
}

impl Person for Viewer<'_> {
    fn show(&mut self, line: &str) {
        let mut job = self.work.job();
        job.lines.extend(line.split('\n').map(ToOwned::to_owned));
        let extra = job.lines.len().saturating_sub(MOST_LINES);
        job.lines.drain(..extra);
        job.dropped += extra;
    }

    fn agrees(&mut self, question: &str) -> bool {
        let mut job = self.work.job();
        job.asked += 1;
        job.reply = None;
        job.question = Some(Question {
            number: job.asked,
            text: question.to_owned(),
        });
        let (mut job, _) = self
            .work
            .replied
            .wait_timeout_while(job, PATIENCE, |job| job.reply.is_none())
            .unwrap_or_else(PoisonError::into_inner);
        job.question = None;
        let reply = job.reply.take();
        let said = match reply {
            Some(true) => "yes",
            Some(false) => "no",
            None => "nobody answered, so no",
        };
        job.lines.push(format!("{question} {said}"));
        reply == Some(true)
    }
}

/// Ends the job, also when the change panics: a page must never wait for something that is gone.
struct Ending<'a> {
    work: &'a Work,
    result: Result<(), String>,
}

impl Ending<'_> {
    fn with(mut self, result: Result<(), String>) {
        self.result = result;
    }
}

impl Drop for Ending<'_> {
    fn drop(&mut self) {
        let result = std::mem::replace(&mut self.result, Ok(()));
        self.work.job().ended = Some(result);
    }
}

struct Site<M> {
    stack: Stack,
    machine: M,
    look: Mutex<Option<(Instant, String)>>,
    work: Work,
}

/// The stacks of one page.
pub struct Panel<M> {
    sites: Vec<Site<M>>,
}

impl<M: Machine + Sync> Panel<M> {
    /// A page for these stacks, in this order.
    #[must_use]
    pub fn new(stacks: Vec<(Stack, M)>) -> Self {
        let sites = stacks
            .into_iter()
            .map(|(stack, machine)| Site {
                stack,
                machine,
                look: Mutex::new(None),
                work: Work {
                    job: Mutex::new(Job {
                        ended: Some(Ok(())),
                        ..Job::default()
                    }),
                    replied: Condvar::new(),
                },
            })
            .collect();
        Self { sites }
    }

    /// Answers a request. A change goes on in a thread of `scope`.
    ///
    /// # Errors
    /// Why there is no result, for the page.
    pub fn answer<'s>(&'s self, scope: &'s Scope<'s, '_>, ask: Ask<'_>) -> Answer {
        let mut parts = ask.path.split('/');
        if parts.next() != Some("stacks") {
            return Err(unknown());
        }
        let Some(number) = parts.next() else {
            if ask.method != "GET" {
                return Err(unknown());
            }
            let all: Vec<_> = self.sites.iter().map(Site::overview).collect();
            return text_of(&all);
        };
        let site = number
            .parse::<usize>()
            .ok()
            .and_then(|number| self.sites.get(number))
            .ok_or_else(unknown)?;
        let what = parts.next().unwrap_or_default();
        if parts.next().is_some() {
            return Err(unknown());
        }
        match (ask.method, what) {
            ("GET", "status") => site.status(),
            ("GET", "check") => text_of(&check::run(&site.stack, &site.machine)),
            ("GET", "usage") => site.usage(),
            ("GET", "history") => {
                let history = History::read(&site.stack, &site.machine)
                    .map_err(|error| failed(error.to_string()))?;
                text_of(&history)
            }
            ("GET", "logs") => site.logs(ask.query),
            ("GET", "job") => site.job(ask.query),
            ("POST", "act") => site.begin(scope, ask.body),
            ("POST", "reply") => site.reply(ask.body),
            _ => Err(unknown()),
        }
    }
}

impl<M: Machine + Sync> Site<M> {
    fn overview(&self) -> serde_json::Value {
        let set = &self.stack.settings;
        let settings = probe::settings(&self.stack, &self.machine).unwrap_or_default();
        let version = set
            .version_setting
            .as_ref()
            .and_then(|name| version::current(&settings, name).ok());
        json!({
            "name": self.stack.name,
            "environment": self.stack.environment,
            "version": version,
            "can_update": set.update.is_some() && set.version_setting.is_some(),
            "can_restore": !set.rollback.restore_database.is_empty(),
        })
    }

    /// One look at a time: who asks during a look waits for it and gets the same answer.
    fn status(&self) -> Answer {
        let mut last = self.look.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((made, text)) = last.as_ref() {
            if made.elapsed() < FRESH {
                return Ok(text.clone());
            }
        }
        let text = text_of(&status::run(&self.stack, &self.machine))?;
        *last = Some((Instant::now(), text.clone()));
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

    fn usage(&self) -> Answer {
        let containers = self.containers()?;
        let running: Vec<&str> = containers
            .iter()
            .filter(|container| container.state == "running")
            .map(|container| container.name.as_str())
            .collect();
        text_of(&compose::usage(&self.machine, &running).map_err(|error| self.message(&error))?)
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
                json!({ "time": time, "text": probe::clean(&settings, text) })
            })
            .collect();
        text_of(&lines)
    }

    /// The job, with the lines from number `after` on.
    fn job(&self, query: &str) -> Answer {
        let after: usize = value(query, "after")
            .and_then(|text| text.parse().ok())
            .unwrap_or(0);
        let job = self.work.job();
        let lines = job
            .lines
            .get(after.saturating_sub(job.dropped)..)
            .unwrap_or_default();
        text_of(&json!({
            "id": job.id,
            "title": job.title,
            "running": job.ended.is_none(),
            "question": job.question,
            "lines": lines,
            "next": job.dropped + job.lines.len(),
            "problem": job.ended.as_ref().and_then(|ended| ended.as_ref().err()),
        }))
    }

    fn begin<'s>(&'s self, scope: &'s Scope<'s, '_>, body: &str) -> Answer {
        let order: Order = serde_json::from_str(body)
            .map_err(|_| refuse("400 Bad Request", "this is not something to do"))?;
        let id = {
            let mut job = self.work.job();
            if job.ended.is_none() {
                return Err(refuse(
                    "409 Conflict",
                    format!("\"{}\" still runs", job.title),
                ));
            }
            *job = Job {
                id: job.id + 1,
                title: order.title(),
                ..Job::default()
            };
            job.id
        };
        // Without a thread the closure is dropped, and with it the ending: the job is over then too.
        let ending = Ending {
            work: &self.work,
            result: Err("it stopped in the middle; look at the state of the stack".to_owned()),
        };
        std::thread::Builder::new()
            .spawn_scoped(scope, move || {
                let mut viewer = Viewer { work: ending.work };
                let result = order.carry_out(&self.stack, &self.machine, &mut viewer);
                // What was seen before the change is no longer true.
                *self.look.lock().unwrap_or_else(PoisonError::into_inner) = None;
                ending.with(result);
            })
            .map_err(|error| refuse("503 Service Unavailable", error.to_string()))?;
        text_of(&json!({ "id": id }))
    }

    fn reply(&self, body: &str) -> Answer {
        let reply: Reply = serde_json::from_str(body)
            .map_err(|_| refuse("400 Bad Request", "this is not an answer"))?;
        let mut job = self.work.job();
        let open = job.question.as_ref().map(|question| question.number);
        if job.id != reply.job || open != Some(reply.question) || job.reply.is_some() {
            return Err(refuse("409 Conflict", "nobody waits for this answer now"));
        }
        job.reply = Some(reply.yes);
        // Gone at once, so no page shows it again before the change goes on.
        job.question = None;
        self.work.replied.notify_all();
        text_of(&json!({}))
    }
}

/// A value of the query. The page sends names of containers and numbers only, which need no decoding.
fn value<'a>(query: &'a str, name: &str) -> Option<&'a str> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value)
}
