//! A change that was ordered on the page. It runs as a program of its own and writes everything into one
//! file, so it goes on when the page or its program stops, and can be read again later.
//!
//! The program holds the file locked for as long as it lives. A file without an end that nobody holds
//! is therefore a change that was interrupted, also after a crash or a lost machine.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{DirBuilder, File, OpenOptions, TryLockError};
use std::io::{self, Write as _};
use std::os::unix::fs::{DirBuilderExt as _, OpenOptionsExt as _};
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};

use crate::act::{self, Action};
use crate::asker::Asker;
use crate::config::Stack;
use crate::history;
use crate::lock;
use crate::machine::Machine;
use crate::text::ProgramText;
use crate::update::{self, Database, Person};
use crate::version::Version;

/// How long a question waits. Then the answer is no, so a closed page does not hold the stack.
const PATIENCE: Duration = Duration::from_mins(10);
/// The most lines that are kept of one change.
const MOST_LINES: usize = 50_000;
/// How many changes are kept.
const KEPT: usize = 50;
const INTERRUPTED: &str = "it stopped in the middle; look at the state of the stack";

/// What a page can start. There is no free command among it.
#[derive(Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Order {
    /// Start or stop what is there.
    Act(Action),
    /// Go to another version.
    Change(ChangeOrder),
}

/// Going to another version.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case", deny_unknown_fields)]
pub enum ChangeOrder {
    /// Take the final backup and remove a managed app's containers.
    RemoveApp {
        /// The name the owner typed.
        name: String,
    },
    /// `orcargo update`.
    Update {
        /// To which one.
        version: Version,
    },
    /// `orcargo rollback`.
    Rollback {
        /// What happens to a database that may have changed.
        database: Option<Choice>,
    },
}

/// What happens to the database when going back.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choice {
    /// It stays as it is now.
    Keep,
    /// It goes back too.
    Restore,
}

impl Order {
    pub(crate) const fn is_removal(&self) -> bool {
        matches!(self, Self::Change(ChangeOrder::RemoveApp { .. }))
    }

    /// What the person sees as its name.
    #[must_use]
    pub fn title(&self) -> String {
        match self {
            Self::Act(Action::Start { name }) => format!("Start {name}"),
            Self::Act(Action::Stop { name }) => format!("Stop {name}"),
            Self::Act(Action::Restart { name }) => format!("Restart {name}"),
            Self::Act(Action::StartAll) => "Start everything".to_owned(),
            Self::Act(Action::StopAll) => "Stop everything".to_owned(),
            Self::Change(ChangeOrder::Update { version }) => format!("Update to {version}"),
            Self::Change(ChangeOrder::Rollback { .. }) => "Go back".to_owned(),
            Self::Change(ChangeOrder::RemoveApp { .. }) => "Remove app".to_owned(),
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
            Self::Change(ChangeOrder::RemoveApp { name }) => {
                act::remove(stack, machine, person, name).map_err(|error| error.to_string())
            }
        }
    }
}

/// One line of the file.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Event {
    /// Written before anything is done.
    Started {
        time: u64,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<Asker>,
    },
    Line {
        text: String,
    },
    Asked {
        number: u64,
        text: String,
    },
    Answered {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<Asker>,
    },
    Ended {
        time: u64,
        problem: Option<String>,
    },
}

fn write(mut file: &File, event: &Event) -> io::Result<()> {
    let mut line = serde_json::to_string(event)?;
    line.push('\n');
    file.write_all(line.as_bytes())
}

/// A question that waits for an answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Question {
    /// Which one of this change.
    pub number: u64,
    /// The question.
    pub text: ProgramText,
}

/// What a file says about its change.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Job {
    /// Its number; the first one is 1.
    pub id: u64,
    /// What was ordered.
    pub title: String,
    /// When, in seconds since 1970.
    pub started: u64,
    /// When it ended; nothing while it runs or when it was interrupted.
    pub finished: Option<u64>,
    /// Whether it still works.
    pub running: bool,
    /// What it waits for.
    pub question: Option<Question>,
    /// Everything it showed.
    #[serde(skip)]
    pub lines: Vec<ProgramText>,
    /// What went wrong.
    pub problem: Option<ProgramText>,
    /// Who asked for it; absent when that was not written down.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Asker>,
    /// Who answered its questions, in order.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub answered_by: Vec<Asker>,
}

/// What [`Jobs::summaries`] keeps of changes that are over, by number.
pub(crate) type Summaries = BTreeMap<u64, ((u64, SystemTime), Job)>;

/// The changes of one stack.
#[derive(Debug)]
pub struct Jobs {
    folder: PathBuf,
}

impl Jobs {
    /// Those of this stack.
    #[must_use]
    pub fn of(stack: &Stack) -> Self {
        Self {
            folder: history::folder(stack).join("jobs"),
        }
    }

    fn file(&self, number: u64) -> PathBuf {
        self.folder.join(format!("{number}.jsonl"))
    }

    fn reply_file(&self, number: u64, question: u64) -> PathBuf {
        self.folder.join(format!("{number}.{question}.reply"))
    }

    /// The numbers of all files, whatever they are for.
    fn numbers(&self) -> io::Result<BTreeSet<u64>> {
        let entries = match std::fs::read_dir(&self.folder) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(BTreeSet::new()),
            Err(error) => return Err(error),
        };
        let mut numbers = BTreeSet::new();
        for entry in entries {
            let name = entry?.file_name();
            let number = name.to_str().and_then(|name| name.strip_suffix(".jsonl"));
            numbers.extend(number.and_then(|number| number.parse::<u64>().ok()));
        }
        Ok(numbers)
    }

    /// The number of the last change; 0 when there was none.
    ///
    /// # Errors
    /// When the folder cannot be read.
    pub fn last(&self) -> io::Result<u64> {
        Ok(self.numbers()?.last().copied().unwrap_or(0))
    }

    /// The last changes, newest first, as far as they can be read.
    ///
    /// # Errors
    /// When the folder cannot be read.
    pub fn recent(&self, count: usize) -> io::Result<Vec<Job>> {
        let numbers = self.numbers()?;
        numbers
            .into_iter()
            .rev()
            .take(count)
            .map(|number| self.read(number))
            .collect()
    }

    /// Every change, newest first, without what it showed. What is over is read once and kept in
    /// `read`, with the size and time of its file.
    ///
    /// # Errors
    /// When the folder or one of the files cannot be read.
    pub(crate) fn summaries(&self, read: &mut Summaries) -> io::Result<Vec<Job>> {
        let numbers = self.numbers()?;
        read.retain(|number, _| numbers.contains(number));
        numbers
            .into_iter()
            .rev()
            .map(|number| {
                let file = std::fs::metadata(self.file(number))?;
                let stamp = (file.len(), file.modified()?);
                if let Some((_, job)) = read.get(&number).filter(|(seen, _)| *seen == stamp) {
                    return Ok(job.clone());
                }
                let mut job = self.read(number)?;
                job.lines = Vec::new();
                if !job.running {
                    read.insert(number, (stamp, job.clone()));
                }
                Ok(job)
            })
            .collect()
    }

    /// One change; number 0 is the one before the first, which did nothing.
    ///
    /// # Errors
    /// When there is none with this number, or it cannot be read.
    pub fn read(&self, number: u64) -> io::Result<Job> {
        let mut job = Job {
            id: number,
            ..Job::default()
        };
        if number == 0 {
            return Ok(job);
        }
        let path = self.file(number);
        // Looked at before the text is read: once nobody holds the file, its text is complete.
        let held = match File::open(&path)?.try_lock_shared() {
            Ok(()) => false,
            Err(TryLockError::WouldBlock) => true,
            Err(TryLockError::Error(error)) => return Err(error),
        };
        let text = String::from_utf8_lossy(&std::fs::read(&path)?).into_owned();
        let mut ended = false;
        // The last line may still be in the making.
        for line in text
            .split_inclusive('\n')
            .filter(|line| line.ends_with('\n'))
        {
            // A newer Orcargo may write something this one does not know.
            let Ok(event) = serde_json::from_str(line) else {
                continue;
            };
            match event {
                Event::Started { time, title, by } => {
                    (job.started, job.title, job.by) = (time, title, by);
                }
                Event::Line { text } => job.lines.push(text.into()),
                Event::Asked { number, text } => {
                    let text = text.into();
                    job.question = Some(Question { number, text });
                }
                Event::Answered { by } => {
                    job.question = None;
                    job.answered_by.extend(by);
                }
                Event::Ended { time, problem } => {
                    ended = true;
                    job.finished = Some(time);
                    job.problem = problem.map(Into::into);
                }
            }
        }
        job.running = held && !ended;
        if !held && !ended {
            job.problem = Some(INTERRUPTED.into());
        }
        let running = job.running;
        job.question = job
            .question
            .filter(|open| running && !self.reply_file(number, open.number).exists());
        Ok(job)
    }

    /// Writes down that something begins, and gives the file that its program must hold.
    ///
    /// # Errors
    /// `AlreadyExists` when another page was faster, or why the file cannot be made.
    pub fn begin(&self, title: &str, now: u64, by: Option<&Asker>) -> io::Result<(u64, File)> {
        DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&self.folder)?;
        let numbers = self.numbers()?;
        let number = numbers.last().map_or(1, |last| last.saturating_add(1));
        let file = OpenOptions::new()
            .append(true)
            .create_new(true)
            .mode(0o600)
            .open(self.file(number))?;
        file.lock()?;
        write(
            &file,
            &Event::Started {
                time: now,
                title: title.to_owned(),
                by: by.cloned(),
            },
        )?;
        file.sync_all()?;
        let old = (numbers.len() + 1).saturating_sub(KEPT);
        self.forget(&numbers.into_iter().take(old).collect())?;
        Ok((number, file))
    }

    fn forget(&self, numbers: &BTreeSet<u64>) -> io::Result<()> {
        if numbers.is_empty() {
            return Ok(());
        }
        for entry in std::fs::read_dir(&self.folder)? {
            let entry = entry?;
            let name = entry.file_name();
            let number = name.to_str().and_then(|name| name.split('.').next());
            if number
                .and_then(|number| number.parse().ok())
                .is_some_and(|number| numbers.contains(&number))
            {
                std::fs::remove_file(entry.path())?;
            }
        }
        Ok(())
    }

    /// Answers a question, and writes down who did. The first answer counts.
    ///
    /// # Errors
    /// `AlreadyExists` when it was answered before, or why the answer cannot be written.
    pub fn reply(
        &self,
        number: u64,
        question: u64,
        yes: bool,
        by: Option<&Asker>,
    ) -> io::Result<()> {
        // One line, so it is read whole or not at all.
        let mut line = if yes { "yes" } else { "no" }.to_owned();
        if let Some(by) = by {
            line.push(' ');
            line.push_str(&serde_json::to_string(by)?);
        }
        line.push('\n');
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(self.reply_file(number, question))?
            .write_all(line.as_bytes())
    }
}

/// Writes the end of a change that could not even begin.
///
/// # Errors
/// When the file cannot be written.
pub fn fail(file: &File, now: u64, problem: &str) -> io::Result<()> {
    write(
        file,
        &Event::Ended {
            time: now,
            problem: Some(problem.to_owned()),
        },
    )
}

/// Does what was ordered, and writes it into the file that [`Jobs::begin`] gave.
///
/// # Errors
/// When the end cannot be written; the change itself is over then.
pub fn work(
    stack: &Stack,
    machine: &dyn Machine,
    number: u64,
    order: &Order,
    file: &File,
) -> io::Result<()> {
    let jobs = Jobs::of(stack);
    // Written by whoever ordered it, before this program began.
    let by = jobs.read(number)?.by;
    let mut recorder = Recorder {
        by,
        jobs,
        number,
        file,
        asked: 0,
        lines: 0,
    };
    let result = order.carry_out(stack, machine, &mut recorder);
    write(
        file,
        &Event::Ended {
            time: machine.now(),
            problem: result.err(),
        },
    )
}

/// The person who may look at the page.
struct Recorder<'a> {
    jobs: Jobs,
    number: u64,
    file: &'a File,
    asked: u64,
    lines: usize,
    by: Option<Asker>,
}

impl Recorder<'_> {
    fn write(&self, event: &Event) {
        // A full disk must not stop an update halfway.
        drop(write(self.file, event));
    }

    fn line(&mut self, text: &str) {
        self.lines += 1;
        let text = match self.lines.cmp(&MOST_LINES) {
            std::cmp::Ordering::Less => text,
            std::cmp::Ordering::Equal => "(it goes on, but what it shows is no longer kept)",
            std::cmp::Ordering::Greater => return,
        };
        self.write(&Event::Line {
            text: text.to_owned(),
        });
    }

    /// The answer of the page and who gave it, once it is written completely.
    fn answer(&self) -> Option<(bool, Option<Asker>)> {
        let path = self.jobs.reply_file(self.number, self.asked);
        let text = std::fs::read_to_string(path).ok()?;
        let line = text.strip_suffix('\n')?;
        let (word, by) = line.split_once(' ').unwrap_or((line, ""));
        let yes = match word {
            "yes" => true,
            "no" => false,
            _ => return None,
        };
        Some((yes, serde_json::from_str(by).ok()))
    }
}

impl Person for Recorder<'_> {
    fn asker(&self) -> Option<Asker> {
        self.by.clone()
    }

    fn show(&mut self, line: &str) {
        for line in line.split('\n') {
            self.line(line);
        }
    }

    fn agrees(&mut self, question: &str) -> bool {
        self.asked += 1;
        self.write(&Event::Asked {
            number: self.asked,
            text: question.to_owned(),
        });
        let until = Instant::now() + PATIENCE;
        let answer = loop {
            if let Some(answer) = self.answer() {
                break Some(answer);
            }
            if Instant::now() > until {
                // Says no in the place of the person, unless the answer came just now.
                drop(self.jobs.reply(self.number, self.asked, false, None));
                break self.answer().filter(|(yes, _)| *yes);
            }
            std::thread::sleep(Duration::from_millis(100));
        };
        let (answer, by) = answer.map_or((None, None), |(yes, by)| (Some(yes), by));
        self.write(&Event::Answered { by });
        let said = match answer {
            Some(true) => "yes",
            Some(false) => "no",
            None => "nobody answered, so no",
        };
        self.line(&format!("{question} {said}"));
        answer == Some(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_ones_and_knows_what_was_interrupted() {
        let folder = std::env::temp_dir().join(format!("orcargo-jobs-{}", std::process::id()));
        drop(std::fs::remove_dir_all(&folder));
        let jobs = Jobs {
            folder: folder.clone(),
        };
        assert_eq!(jobs.last().unwrap(), 0);
        assert!(!jobs.read(0).unwrap().running);

        let (first, file) = jobs.begin("Stop everything", 100, None).unwrap();
        // The program of the change gets the same open file, so the lock is its own too.
        let theirs = file.try_clone().unwrap();
        drop(file);
        assert!(jobs.read(first).unwrap().running);
        (&theirs).write_all(b"{\"event\":\"li").unwrap();
        assert_eq!(jobs.read(first).unwrap().lines, Vec::<ProgramText>::new());
        drop(theirs);
        // Another test may start a program now, which has a copy of every open file for an instant.
        let until = Instant::now() + Duration::from_secs(5);
        while jobs.read(first).unwrap().running && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(5));
        }
        let job = jobs.read(first).unwrap();
        assert!(!job.running);
        assert_eq!(job.problem.as_deref(), Some(INTERRUPTED));
        assert_eq!((job.title.as_str(), job.started), ("Stop everything", 100));

        jobs.reply(first, 1, true, None).unwrap();
        assert_eq!(
            jobs.reply(first, 1, false, None).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        for _ in 0..KEPT {
            let (_, file) = jobs.begin("Go back", 200, None).unwrap();
            fail(&file, 201, "no").unwrap();
        }
        assert_eq!(jobs.numbers().unwrap().len(), KEPT);
        assert!(!jobs.reply_file(first, 1).exists());
        let last = jobs.recent(1).unwrap().remove(0);
        assert_eq!((last.id, last.finished), (51, Some(201)));
        assert_eq!(last.problem.as_deref(), Some("no"));
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
