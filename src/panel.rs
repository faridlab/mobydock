//! What the web page can ask and do. A change runs apart from it; see [`crate::job`].

use std::fs::File;
use std::io;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::config::Stack;
use crate::history::History;
use crate::job::{self, Jobs, Order};
use crate::machine::Machine;
use crate::probe::{self, message_of};
use crate::{check, compose, status, version};

/// Pages that ask at the same time get one look: it runs Docker and the commands of the stack.
const FRESH: Duration = Duration::from_secs(5);
/// How many of the last changes the page lists.
const SHOWN: usize = 20;
/// The lines of a log that the page shows.
const LOG_LINES: u32 = 500;

/// A request of the page, after its key was checked.
#[derive(Debug, Clone, Copy)]
pub struct Ask<'a> {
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
}

type Answer = Result<String, Refusal>;

fn refuse(status: StatusCode, message: impl Into<String>) -> Refusal {
    Refusal {
        status,
        message: message.into(),
    }
}

fn unknown() -> Refusal {
    refuse(StatusCode::NOT_FOUND, "there is nothing here")
}

fn failed(message: impl Into<String>) -> Refusal {
    refuse(StatusCode::BAD_GATEWAY, message)
}

/// The files of the changes are not as they should be.
#[allow(clippy::needless_pass_by_value, reason = "it is given to `map_err`")]
fn unreadable(error: io::Error) -> Refusal {
    failed(format!("cannot use the files of the changes: {error}"))
}

fn text_of(value: &impl Serialize) -> Answer {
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
    text: String,
}

struct Site<M> {
    stack: Stack,
    machine: M,
    look: Mutex<Option<Look>>,
}

/// The stacks of one page.
pub struct Panel<M> {
    sites: Vec<Site<M>>,
    launch: Launch,
}

impl<M: Machine + Sync> Panel<M> {
    /// A page for these stacks, in this order.
    #[must_use]
    pub fn new(stacks: Vec<(Stack, M)>, launch: Launch) -> Self {
        let sites = stacks
            .into_iter()
            .map(|(stack, machine)| Site {
                stack,
                machine,
                look: Mutex::new(None),
            })
            .collect();
        Self { sites, launch }
    }

    /// Answers a request. A change goes on in a program of its own.
    ///
    /// # Errors
    /// Why there is no result, for the page.
    pub fn answer(&self, ask: Ask<'_>) -> Answer {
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
            ("GET", "jobs") => text_of(&site.jobs().recent(SHOWN).map_err(unreadable)?),
            ("POST", "act") => site.begin(&self.launch, ask.body),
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

    fn jobs(&self) -> Jobs {
        Jobs::of(&self.stack)
    }

    /// One look at a time: who asks during a look waits for it and gets the same answer.
    fn status(&self) -> Answer {
        let mut last = self.look.lock().unwrap_or_else(PoisonError::into_inner);
        let jobs = self.jobs();
        let job = jobs
            .last()
            .and_then(|number| jobs.read(number))
            .map_err(unreadable)?;
        // What was seen before a change began or ended is no longer true.
        let after = (job.id, job.running);
        if let Some(look) = last.as_ref() {
            if look.after == after && look.made.elapsed() < FRESH {
                return Ok(look.text.clone());
            }
        }
        let text = text_of(&status::run(&self.stack, &self.machine))?;
        *last = Some(Look {
            made: Instant::now(),
            after,
            text: text.clone(),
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
            answer.insert("lines".to_owned(), json!(lines));
            answer.insert("next".to_owned(), json!(job.lines.len()));
        }
        text_of(&answer)
    }

    fn begin(&self, launch: &Launch, body: &str) -> Answer {
        let order: Order = serde_json::from_str(body)
            .map_err(|_| refuse(StatusCode::BAD_REQUEST, "this is not something to do"))?;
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
        let order_text = text_of(&order)?;
        let (id, file) =
            jobs.begin(&order.title(), self.machine.now())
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

    fn reply(&self, body: &str) -> Answer {
        let reply: Reply = serde_json::from_str(body)
            .map_err(|_| refuse(StatusCode::BAD_REQUEST, "this is not an answer"))?;
        let late = || refuse(StatusCode::CONFLICT, "nobody waits for this answer now");
        let jobs = self.jobs();
        let job = jobs.read(reply.job).map_err(|_| late())?;
        if job.question.map(|question| question.number) != Some(reply.question) {
            return Err(late());
        }
        jobs.reply(reply.job, reply.question, reply.yes)
            .map_err(|error| match error.kind() {
                io::ErrorKind::AlreadyExists => late(),
                _ => unreadable(error),
            })?;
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
