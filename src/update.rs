//! `orcargo install`, `update` and `rollback`: the only commands that change a stack.
//!
//! One rule decides everything after a failure: while the database cannot have changed, the old
//! version starts again by itself; once it may have changed, only a person decides.

use std::time::Duration;

use thiserror::Error;

use crate::asker::Asker;
use crate::compose;
use crate::config::{Stack, UpdateConfig};
use crate::gateway::way;
use crate::history::{self, Ending, Event, History, HistoryError, Kind};
use crate::machine::{Held, Machine};
use crate::probe::{self, message_of};
use crate::report::{Outcome, Report};
use crate::settings::Settings;
use crate::time::utc;
use crate::version::{self, Version, VersionError};
use crate::{check, status};

/// A new version must stay good this long, so one that starts and then crashes does not pass.
const STEADY: Duration = Duration::from_secs(10);
const PAUSE: Duration = Duration::from_secs(2);

/// Why a change did not start, or how it failed.
#[derive(Debug, Error)]
pub enum UpdateError {
    /// Only the removal can continue once the final backup has been made.
    #[error("this app has entered removal")]
    Removing,
    /// The settings file has no update steps.
    #[error("no `update` steps are set for this environment")]
    NotSet,
    /// The settings file has no steps for a first start.
    #[error("no `install` steps are set for this environment")]
    NoInstall,
    /// A first start would run on a stack that exists.
    #[error(
        "this stack exists already ({0}); a first start could harm its data. Use `orcargo update`"
    )]
    Exists(String),
    /// An update needs something that runs.
    #[error("nothing was ever started here under this project name. If the stack ran from another folder, give it the name it had there (COMPOSE_PROJECT_NAME in the env file); a first start would open it empty. Only for a new stack: `orcargo install`, or `orcargo deploy --first`")]
    Nothing,
    /// The version cannot be used or found.
    #[error(transparent)]
    Version(#[from] VersionError),
    /// The history cannot be used.
    #[error(transparent)]
    History(#[from] HistoryError),
    /// The env file cannot be read.
    #[error("{0}")]
    Settings(String),
    /// The gateway is in a network that Compose would have to make anew.
    #[error("{0}; nothing was changed")]
    Gateway(String),
    /// The env file cannot be written.
    #[error("cannot change the env file: {0}")]
    Write(std::io::Error),
    /// A variable of the shell wins over the env file, so changing the file would do nothing.
    #[error("`{0}` is set in this shell and would win over the env file; run `unset {0}` first")]
    Shell(String),
    /// The version asked for is the one in use.
    #[error("{0} is already the version in use")]
    Same(Version),
    /// There is nothing to go back to.
    #[error("{0}")]
    NothingBefore(String),
    /// The machine is not ready.
    #[error("the check found something to fix; nothing was changed")]
    NotReady,
    /// The person said no.
    #[error("nothing was changed")]
    Refused,
    /// It failed, and the old version runs again.
    #[error("{reason}\n\nThe database was not changed. Version {version} runs again.")]
    Restored {
        /// What went wrong.
        reason: String,
        /// The version that runs.
        version: Version,
    },
    /// It failed, and a person must decide.
    #[error("{0}")]
    Failed(String),
}

/// What to do with the database when going back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Database {
    /// Start the old version on the database as it is now.
    Keep,
    /// Put the database back first. Everything written since then is lost.
    Restore,
}

/// The person at the keyboard.
pub trait Person {
    /// Shows a line.
    fn show(&mut self, line: &str);
    /// Asks to go on.
    fn agrees(&mut self, question: &str) -> bool;
    /// Who asks for the change, to be written into the history; nothing when that is not known.
    fn asker(&self) -> Option<Asker> {
        None
    }
}

struct Change<'a> {
    stack: &'a Stack,
    machine: &'a dyn Machine,
    person: &'a mut dyn Person,
    settings: Settings,
    setting: &'a str,
    /// When the first attempt began that is not finished or taken back yet.
    first: u64,
    /// The moment before the database could change; absent while it cannot have changed.
    before: Option<u64>,
    /// Whether the gateway was in a network of the stack at some point of this change.
    near: bool,
}

impl<'a> Change<'a> {
    fn new(
        stack: &'a Stack,
        machine: &'a dyn Machine,
        person: &'a mut dyn Person,
    ) -> Result<Self, UpdateError> {
        if crate::act::removal_started(stack, machine) {
            return Err(UpdateError::Removing);
        }
        let Some(setting) = &stack.settings.version_setting else {
            return Err(UpdateError::NotSet);
        };
        if machine.has_variable(setting) {
            return Err(UpdateError::Shell(setting.clone()));
        }
        let settings = probe::settings(stack, machine).map_err(UpdateError::Settings)?;
        Ok(Self {
            stack,
            machine,
            person,
            settings,
            setting,
            first: machine.now(),
            before: None,
            near: false,
        })
    }

    /// Has the gateway leave a network that Compose is about to make anew: with it there, `up`
    /// would stop the app and then fail. A step can change the Compose file, so this is asked
    /// again before each one. It stays out for as long as the answer is kept.
    fn make_way(&mut self) -> Result<Option<Held>, String> {
        let way = way::make(self.stack, self.machine)?;
        self.near |= way.near;
        for network in way.left {
            self.person.show(&format!(
                "The gateway left the network {network}, which Compose may have to make anew."
            ));
        }
        for line in way.stayed {
            self.person.show(&line);
        }
        Ok(way.hold)
    }

    /// A failure of a step or of `up`, with the way out when the gateway can have caused it.
    fn with_repair(&self, failure: String) -> String {
        if self.near {
            format!("{failure}\n{}", way::repair(self.stack))
        } else {
            failure
        }
    }

    fn write(&self, event: &Event) -> Result<(), HistoryError> {
        history::write(self.stack, self.machine, event)
    }

    fn finish(&self, ending: Ending, message: &str) -> Result<(), HistoryError> {
        self.write(&Event::Finished {
            time: self.machine.now(),
            ending,
            message: message.to_owned(),
        })
    }

    /// Writes that a change starts. Where the gateway cannot get out of the way, nothing starts.
    fn begin(&mut self, event: &Event) -> Result<(), UpdateError> {
        drop(self.make_way().map_err(UpdateError::Gateway)?);
        Ok(self.write(event)?)
    }

    /// Writes the version in the env file.
    fn set_version(&self, version: &Version) -> Result<(), UpdateError> {
        let Some(path) = &self.stack.settings.env_file else {
            return Err(UpdateError::NotSet);
        };
        let path = self.stack.path(path);
        let text = self.machine.read(&path).map_err(UpdateError::Write)?;
        let new = version::with(&text, self.setting, version)?;
        self.machine
            .replace(&path, &new)
            .map_err(UpdateError::Write)
    }

    /// Runs the steps and stops at the first failure.
    fn steps(&mut self, lines: &[String], version: &Version) -> Result<(), String> {
        let version = version.to_string();
        let update = self.first.to_string();
        let before = self.before.map(utc).unwrap_or_default();
        for line in lines {
            let _hold = self.make_way()?;
            let shown = self.settings.hide(line);
            self.person.show(&format!("\n> {shown}"));
            let mut last = Vec::new();
            let (settings, person) = (&self.settings, &mut *self.person);
            let result = self.machine.step(
                line,
                &[
                    ("ORCARGO_VERSION", &version),
                    ("ORCARGO_UPDATE", &update),
                    ("ORCARGO_BEFORE", &before),
                ],
                &mut |text| {
                    let text = probe::clean(settings, text);
                    person.show(&format!("  {text}"));
                    // Programs often end their message with empty lines.
                    if text.trim().is_empty() {
                        return;
                    }
                    if last.len() == 3 {
                        last.remove(0);
                    }
                    last.push(text);
                },
            );
            match result {
                Ok(true) => {}
                Ok(false) => {
                    let said = message_of(&self.settings, &last.join("\n"));
                    return Err(self.with_repair(format!("`{shown}` failed: {said}")));
                }
                Err(error) => return Err(self.with_repair(format!("`{shown}` failed: {error}"))),
            }
        }
        Ok(())
    }

    /// Starts a version whose number is in the env file already, and waits until it is healthy.
    fn start(&mut self, version: &Version) -> Result<(), String> {
        let lines = &self.stack.settings.rollback.start;
        if lines.is_empty() {
            let _hold = self.make_way()?;
            self.person.show("\n> docker compose up -d");
            compose::up(self.stack, self.machine).map_err(|error| {
                let error = message_of(&self.settings, &error);
                self.with_repair(format!("starting failed: {error}"))
            })?;
        } else {
            self.steps(lines, version)?;
        }
        self.wait_until_healthy(version)
    }

    fn wait_until_healthy(&mut self, version: &Version) -> Result<(), String> {
        let limit = self.stack.settings.health.wait.0;
        self.person.show(&format!(
            "\nWaiting until {version} is healthy, at most {}.",
            self.stack.settings.health.wait
        ));
        let mut waited = Duration::ZERO;
        let mut good_since: Option<Duration> = None;
        loop {
            let begin = self.machine.now();
            let problem = self.problem(version);
            match (&problem, good_since) {
                (None, Some(since)) if waited.saturating_sub(since) >= STEADY => return Ok(()),
                (None, None) => good_since = Some(waited),
                (None, Some(_)) => {}
                (Some(_), _) => good_since = None,
            }
            // Something good at the limit may finish its steady time; something bad may not.
            if let (Some(problem), true) = (problem, waited >= limit) {
                return Err(format!("{version} did not become healthy: {problem}"));
            }
            self.machine.wait(PAUSE);
            // The questions themselves take time too.
            waited += Duration::from_secs(self.machine.now().saturating_sub(begin)).max(PAUSE);
        }
    }

    /// The first thing that is not good yet. What cannot be checked does not hold up an update.
    fn problem(&self, version: &Version) -> Option<String> {
        let (services, findings) = status::running(self.stack, self.machine, &self.settings);
        let service = services
            .iter()
            .find(|service| service.outcome > Outcome::Unknown)
            .map(|service| {
                format!(
                    "{} is {}, {}",
                    service.service, service.state, service.health
                )
            });
        let finding = findings
            .iter()
            .find(|finding| finding.outcome > Outcome::Unknown)
            .map(|finding| format!("{}: {}", finding.label, finding.detail));
        let version = version.to_string();
        let runs = services
            .iter()
            .any(|service| service.state == "running" && service.version.contains(&version));
        service
            .or(finding)
            .or_else(|| (!runs).then(|| format!("no service runs version {version}")))
    }

    /// There must be a backup made during this update. When an update is tried again after a failed
    /// migration, that is the first backup: a new one would hold the changed database.
    fn fresh_backup(&mut self) -> Result<(), String> {
        let Some(backup) = &self.stack.settings.backup else {
            return Ok(());
        };
        let made = status::backup_time(backup, self.machine, &self.settings)?;
        if made < self.first {
            return Err(format!(
                "the steps before the migration made no new backup; the last one is from {}",
                utc(made)
            ));
        }
        self.person
            .show(&format!("\nBackup made at {}.", utc(made)));
        Ok(())
    }
}

/// Brings the stack to another version.
///
/// # Errors
/// Why nothing was changed, or what failed and what runs now.
pub fn update(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
    to: &Version,
) -> Result<(), UpdateError> {
    let steps: &UpdateConfig = stack.settings.update.as_ref().ok_or(UpdateError::NotSet)?;
    let mut change = Change::new(stack, machine, person)?;
    let written = version::current(&change.settings, change.setting)?;
    let history = History::read(stack, machine)?;
    let started = match history.attempts.last() {
        Some(last) => last.kind != Kind::Install || last.settled(),
        // Docker that does not answer is a finding of the check below.
        None => compose::containers(stack, machine).map_or(true, |found| !found.is_empty()),
    };
    if !started {
        return Err(UpdateError::Nothing);
    }
    // After a failure the env file can name a version that never worked. The last one that did, and
    // what is known about the database, come from the unfinished attempt.
    let open = history.attempts.last().filter(|last| !last.settled());
    let from = match open {
        Some(last) => {
            change.before = last.before;
            let good = match last.kind {
                Kind::Update => &last.from,
                Kind::Rollback | Kind::Install => &last.to,
            };
            good.clone()
        }
        None => written,
    };
    if open.is_none() && from == *to {
        return Err(UpdateError::Same(from));
    }

    ready(&check::run(stack, machine), change.person)?;
    change.person.show(&format!(
        "\n{}, {}: from {from} to {to}.",
        stack.name, stack.environment
    ));
    if stack.settings.backup.is_none() && !steps.migrate.is_empty() {
        change
            .person
            .show("No `backup` is set, so Orcargo cannot check that a backup is made before the migration.");
    }
    if change.before.is_some() {
        change.person.show(
            "An earlier attempt may have changed the database, so the old version will not start by itself after a failure.",
        );
    }
    if stack.settings.confirm
        && !change
            .person
            .agrees("The stack may stop during the update. Go on?")
    {
        return Err(UpdateError::Refused);
    }

    let started = machine.now();
    // The backup of an earlier attempt counts only while that attempt may have changed the database;
    // otherwise the old version ran on, and a new backup holds more.
    change.first = match (open, change.before) {
        (Some(last), Some(_)) => last.first,
        _ => started,
    };
    change.begin(&Event::Started {
        time: started,
        kind: Kind::Update,
        from: from.clone(),
        to: to.clone(),
        first: change.first,
        before: change.before,
        by: change.person.asker(),
    })?;

    let prepared = change
        .set_version(to)
        .map_err(|error| error.to_string())
        .and_then(|()| change.steps(&steps.before_migrate, to))
        .and_then(|()| change.fresh_backup());
    if let Err(reason) = prepared {
        if change.before.is_some() {
            return Err(stuck(&change, &from, &reason)?);
        }
        return Err(restore(&mut change, &from, reason)?);
    }

    let now = machine.now();
    change.write(&Event::DatabaseTouched { time: now })?;
    change.before = change.before.or(Some(now));
    let result = change
        .steps(&steps.migrate, to)
        .and_then(|()| change.steps(&steps.after_migrate, to))
        .and_then(|()| change.wait_until_healthy(to));
    if let Err(reason) = result {
        return Err(stuck(&change, &from, &reason)?);
    }
    change.finish(Ending::Succeeded, "")?;
    change.person.show(&format!("\n{to} runs."));
    Ok(())
}

/// Starts a stack for the first time.
///
/// # Errors
/// Why nothing was started, or what failed.
pub fn install(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
    version: &Version,
) -> Result<(), UpdateError> {
    let steps = &stack.settings.install;
    if steps.is_empty() {
        return Err(UpdateError::NoInstall);
    }
    let mut change = Change::new(stack, machine, person)?;
    let history = History::read(stack, machine)?;
    // Only a first start that did not finish may be tried again on what it left behind.
    match history.attempts.last() {
        Some(last) if last.kind == Kind::Install && !last.settled() => {}
        Some(last) => return Err(UpdateError::Exists(last.sentence())),
        None => {
            let found = existing(stack, machine).map_err(|error| {
                let error = message_of(&change.settings, &error);
                UpdateError::Failed(format!("cannot see whether the stack exists: {error}"))
            })?;
            if let Some(found) = found {
                return Err(UpdateError::Exists(found));
            }
        }
    }
    ready(&check::run(stack, machine), change.person)?;
    change.person.show(&format!(
        "\n{}, {}: first start of {version}.",
        stack.name, stack.environment
    ));
    if stack.settings.confirm && !change.person.agrees("Go on?") {
        return Err(UpdateError::Refused);
    }
    let now = machine.now();
    change.begin(&Event::Started {
        time: now,
        kind: Kind::Install,
        from: version.clone(),
        to: version.clone(),
        first: now,
        before: None,
        by: change.person.asker(),
    })?;
    let result = change
        .set_version(version)
        .map_err(|error| error.to_string())
        .and_then(|()| change.steps(steps, version))
        .and_then(|()| change.wait_until_healthy(version));
    if let Err(reason) = result {
        change.finish(Ending::Failed, &reason)?;
        return Err(UpdateError::Failed(format!(
            "{reason}\n\nThe first start did not finish. Fix the cause and run it again."
        )));
    }
    change.finish(Ending::Succeeded, "")?;
    change.person.show(&format!("\n{version} runs."));
    Ok(())
}

/// A container or a volume that a stack left on this machine.
fn existing(stack: &Stack, machine: &dyn Machine) -> Result<Option<String>, String> {
    if let Some(container) = compose::containers(stack, machine)?.first() {
        return Ok(Some(format!("container {}", container.name)));
    }
    let project = compose::project(stack, machine)?;
    let volumes = compose::volumes(machine, &project.name)?;
    Ok(volumes.first().map(|name| format!("volume {name}")))
}

fn ready(report: &Report, person: &mut dyn Person) -> Result<(), UpdateError> {
    person.show(report.text().trim_end());
    if report.outcome == Outcome::Fail {
        return Err(UpdateError::NotReady);
    }
    Ok(())
}

/// Starts the old version again. Only for a failure before the database could change.
fn restore(
    change: &mut Change,
    from: &Version,
    reason: String,
) -> Result<UpdateError, HistoryError> {
    change.person.show(&format!(
        "\n{reason}\n\nThe database was not changed. Starting {from} again."
    ));
    let started = change
        .set_version(from)
        .map_err(|error| error.to_string())
        .and_then(|()| change.start(from));
    match started {
        Ok(()) => {
            change.finish(Ending::Restored, &reason)?;
            Ok(UpdateError::Restored {
                reason,
                version: from.clone(),
            })
        }
        Err(second) => {
            let message = format!("{reason}; then {from} did not start again: {second}");
            change.finish(Ending::Failed, &message)?;
            Ok(UpdateError::Failed(format!(
                "{message}\n\nThe database was not changed. Fix the cause, then run `orcargo rollback` to start {from}."
            )))
        }
    }
}

/// Records the failure and explains the choices. It changes nothing more.
fn stuck(change: &Change, from: &Version, reason: &str) -> Result<UpdateError, HistoryError> {
    change.finish(Ending::Failed, reason)?;
    let moment = change.before.map(utc).unwrap_or_default();
    Ok(UpdateError::Failed(format!(
        "{reason}\n\n\
         The database may have changed, so Orcargo does not go back by itself. Choose:\n  \
         1. Fix the cause and run the update again, to this version or a newer one.\n  \
         2. orcargo rollback --database keep      {from} starts on the database as it is now.\n  \
         3. orcargo rollback --database restore   The database goes back to {moment} first;\n     \
         everything written since then is lost."
    )))
}

/// Brings the stack back to the version before the last update.
///
/// # Errors
/// Why nothing was changed, or what failed.
pub fn rollback(
    stack: &Stack,
    machine: &dyn Machine,
    person: &mut dyn Person,
    database: Option<Database>,
) -> Result<(), UpdateError> {
    if stack.settings.update.is_none() {
        return Err(UpdateError::NotSet);
    }
    let mut change = Change::new(stack, machine, person)?;
    let history = History::read(stack, machine)?;
    let nothing = |text: &str| UpdateError::NothingBefore(text.to_owned());
    let last = history
        .attempts
        .last()
        .ok_or_else(|| nothing("nothing was updated yet, so there is no version to go back to"))?;
    let (from, to) = match (last.kind, last.ending) {
        (Kind::Update, Some(Ending::Restored)) => {
            return Err(nothing(&format!(
                "the last update was taken back already; {} runs",
                last.from
            )));
        }
        (Kind::Rollback, Some(Ending::Succeeded)) => {
            return Err(nothing(&format!(
                "the last change already went back to {}; use `orcargo update <version>` for another one",
                last.to
            )));
        }
        (Kind::Install, _) => {
            return Err(nothing(
                "only the first start happened here, so there is no version to go back to",
            ));
        }
        (Kind::Update, _) => (last.to.clone(), last.from.clone()),
        // An unfinished rollback goes on to where it was going.
        (Kind::Rollback, _) => (last.from.clone(), last.to.clone()),
    };
    change.first = last.first;
    change.before = last.before;
    let moment = last.before.map(utc).unwrap_or_default();

    change.person.show(&format!(
        "\n{}, {}: back from {from} to {to}.",
        stack.name, stack.environment
    ));
    let database = match (last.before.is_some(), database) {
        (false, Some(Database::Restore)) => {
            return Err(nothing(
                "the update never reached the database, so there is nothing to put back; run `orcargo rollback`",
            ));
        }
        (false, _) => Database::Keep,
        (true, Some(database)) => database,
        (true, None) => {
            return Err(UpdateError::Failed(format!(
                "The update may have changed the database, and going back changes the code, not the data. Choose:\n  \
                 orcargo rollback --database keep      {to} starts on the database as it is now.\n                                         \
                 Only when {to} can work with it, or after you put the database back yourself.\n  \
                 orcargo rollback --database restore   The database goes back to {moment} first;\n                                         \
                 everything written since then is lost."
            )));
        }
    };
    let restore = &stack.settings.rollback.restore_database;
    let question = if database == Database::Restore {
        if restore.is_empty() {
            return Err(nothing(&format!(
                "no `rollback.restore_database` steps are set; put the database back to {moment} by hand, \
                 then run `orcargo rollback --database keep`"
            )));
        }
        format!("Everything written to the database since {moment} will be LOST. Go on?")
    } else {
        "The stack may stop for a moment. Go on?".to_owned()
    };
    // Losing data is always asked, also where other changes are not.
    let ask = stack.settings.confirm || database == Database::Restore;
    if ask && !change.person.agrees(&question) {
        return Err(UpdateError::Refused);
    }

    change.begin(&Event::Started {
        time: machine.now(),
        kind: Kind::Rollback,
        from,
        to: to.clone(),
        first: change.first,
        before: change.before,
        by: change.person.asker(),
    })?;
    let steps: &[String] = if database == Database::Restore {
        restore
    } else {
        &[]
    };
    let result = change
        .set_version(&to)
        .map_err(|error| error.to_string())
        .and_then(|()| change.steps(steps, &to))
        .and_then(|()| change.start(&to));
    if let Err(reason) = result {
        change.finish(Ending::Failed, &reason)?;
        return Err(UpdateError::Failed(format!(
            "{reason}\n\nGoing back did not finish. Fix the cause and run `orcargo rollback` again."
        )));
    }
    change.finish(Ending::Succeeded, "")?;
    change.person.show(&format!("\n{to} runs."));
    Ok(())
}
