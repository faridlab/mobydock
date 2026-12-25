//! The `mobydock` command.

use std::fs::File;
use std::io::{BufRead as _, IsTerminal as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

use anyhow::{bail, Context as _};
use clap::{Args, Parser, Subcommand, ValueEnum};
use mobydock::config::Stack;
use mobydock::deploy::{DeployError, Plan, Server};
use mobydock::history::{self, History};
use mobydock::machine::{Local, Machine as _};
use mobydock::report::{Outcome, Report};
use mobydock::update::{self, Database, Person, UpdateError};
use mobydock::version::Version;
use mobydock::watch::{self, Watcher};
use mobydock::{check, config, status, web};

/// Checks, shows and updates Docker Compose stacks.
///
/// Exit code: 0 when all is well, 1 when something must be fixed or a change failed, 2 when it could
/// not run or nothing was changed.
#[derive(Parser)]
#[command(version)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Is this machine ready for the stack? Changes nothing
    Check(Look),
    /// How is the stack now? Changes nothing
    Status(Look),
    /// Which version ran when, and how each update ended. Changes nothing
    History(Look),
    /// Go to another version: check, back up, migrate, start, wait until healthy
    Update {
        /// The version, as in the tag of the image
        version: Version,
        #[command(flatten)]
        options: Act,
    },
    /// Go back to the version before the last update
    Rollback {
        /// What to do with a database the update may have changed
        #[arg(long, value_enum)]
        database: Option<DatabaseChoice>,
        #[command(flatten)]
        options: Act,
    },
    /// The first start on a new server: check, run the first steps, wait until healthy
    Install {
        /// The version, as in the tag of the image
        version: Version,
        #[command(flatten)]
        options: Act,
    },
    /// From a laptop: send the files of a version to the server, and update or install there
    Deploy {
        /// The version; its git tag must exist here
        #[arg(required_unless_present = "follow")]
        version: Option<Version>,
        /// The server, as `ssh` takes it; wins over the settings file
        #[arg(long)]
        server: Option<String>,
        /// This is a new server: the first start
        #[arg(long)]
        first: bool,
        /// Send this mobydock too; it must be built for the server
        #[arg(long)]
        program: Option<PathBuf>,
        /// Only show what the server is doing, or did last
        #[arg(long, conflicts_with_all = ["version", "first", "program"])]
        follow: bool,
        #[command(flatten)]
        options: Act,
    },
    /// Look again and again, and tell a chat when a problem starts and when it is over
    Watch {
        #[command(flatten)]
        place: Place,
        /// Look one time and stop, for a scheduler that starts it again
        #[arg(long)]
        once: bool,
        /// Send a test message and stop
        #[arg(long, conflicts_with = "once")]
        test: bool,
    },
    /// The same as `status`, as a page in a browser on this machine. Changes nothing
    Web {
        #[command(flatten)]
        place: Place,
        /// The port on 127.0.0.1
        #[arg(long, default_value_t = web::PORT)]
        port: u16,
    },
}

#[derive(Clone, Copy, ValueEnum)]
enum DatabaseChoice {
    /// Start the old version on the database as it is now
    Keep,
    /// Put the database back first; everything written since the update is lost
    Restore,
}

#[derive(Args)]
struct Place {
    /// The environment in the settings file; needed when it has more than one
    #[arg(long, short)]
    env: Option<String>,
    /// The settings file; found by itself from this folder upward
    #[arg(long, short)]
    file: Option<PathBuf>,
}

#[derive(Args)]
struct Look {
    #[command(flatten)]
    place: Place,
    /// The result as JSON
    #[arg(long)]
    json: bool,
}

#[derive(Args)]
struct Act {
    #[command(flatten)]
    place: Place,
    /// Do not ask; for scripts
    #[arg(long, short)]
    yes: bool,
}

fn open(place: &Place) -> anyhow::Result<(Stack, Local)> {
    let path = match &place.file {
        Some(path) => path.clone(),
        None => config::find(&std::env::current_dir().context("cannot read the current folder")?)?,
    };
    let path =
        std::path::absolute(&path).with_context(|| format!("cannot use {}", path.display()))?;
    let stack = config::load(&path, place.env.as_deref())?;
    let machine = Local::new(stack.folder.clone());
    Ok((stack, machine))
}

struct Terminal {
    yes: bool,
}

impl Person for Terminal {
    fn show(&mut self, line: &str) {
        // A closed terminal must not stop an update halfway.
        drop(writeln!(std::io::stdout(), "{line}"));
    }

    fn agrees(&mut self, question: &str) -> bool {
        if self.yes {
            return true;
        }
        if !std::io::stdin().is_terminal() {
            self.show(&format!(
                "{question} Nobody can answer here; add --yes to go on."
            ));
            return false;
        }
        self.show(&format!("{question} Type yes:"));
        let mut answer = String::new();
        std::io::stdin().lock().read_line(&mut answer).is_ok() && answer.trim() == "yes"
    }
}

/// Holds a file, so one program at a time does this work. The lock goes away with the program, also
/// after a crash.
fn lock(stack: &Stack, path: &Path, busy: &'static str) -> anyhow::Result<File> {
    let folder = history::folder(stack);
    std::fs::create_dir_all(&folder)
        .with_context(|| format!("cannot make {}", folder.display()))?;
    // These files belong to one machine, not in a repository.
    let ignore = stack.folder.join(".mobydock/.gitignore");
    if !ignore.exists() {
        std::fs::write(&ignore, "*\n")
            .with_context(|| format!("cannot write {}", ignore.display()))?;
    }
    let file = File::create(path).with_context(|| format!("cannot write {}", path.display()))?;
    // `watch` holds the lock of an update for an instant, to see whether one runs.
    let result = file.try_lock().or_else(|_| {
        std::thread::sleep(Duration::from_millis(200));
        file.try_lock()
    });
    match result {
        Ok(()) => Ok(file),
        Err(std::fs::TryLockError::WouldBlock) => bail!(busy),
        Err(std::fs::TryLockError::Error(error)) => {
            Err(error).with_context(|| format!("cannot lock {}", path.display()))
        }
    }
}

fn change(
    options: &Act,
    act: impl FnOnce(&Stack, &Local, &mut Terminal) -> Result<(), UpdateError>,
) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(&options.place)?;
    let lock = lock(
        &stack,
        &watch::update_lock(&stack),
        "another mobydock is changing this environment now",
    )?;
    let mut terminal = Terminal { yes: options.yes };
    if machine.has_variable("SSH_CONNECTION")
        && !machine.has_variable("TMUX")
        && !machine.has_variable("STY")
        && !machine.has_variable("MOBYDOCK_DETACHED")
    {
        terminal.show("This runs over SSH: a lost connection stops it halfway. Better run it inside tmux or screen.");
    }
    let result = act(&stack, &machine, &mut terminal);
    drop(lock);
    match result {
        Ok(()) => Ok(ExitCode::SUCCESS),
        Err(
            error @ (UpdateError::Restored { .. } | UpdateError::Failed(_) | UpdateError::NotReady),
        ) => {
            eprintln!("\nmobydock: {error}");
            Ok(ExitCode::from(1))
        }
        Err(error) => Err(error.into()),
    }
}

fn deploy(
    options: &Act,
    address: Option<&str>,
    follow: bool,
    plan: Option<&Plan<'_>>,
) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(&options.place)?;
    let server = Server::new(&stack, &machine, address)?;
    let mut terminal = Terminal { yes: options.yes };
    let result = match plan {
        Some(plan) if !follow => server.deploy(plan, &mut terminal),
        _ => server.follow(&mut terminal),
    };
    match result {
        Ok(()) => Ok(ExitCode::SUCCESS),
        Err(error @ (DeployError::Failed(_) | DeployError::Lost)) => {
            eprintln!("\nmobydock: {error}");
            Ok(ExitCode::from(1))
        }
        Err(error) => Err(error.into()),
    }
}

fn watch(place: &Place, once: bool, test: bool) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(place)?;
    let mut watcher = Watcher::new(&stack, &machine)?;
    if test {
        watcher.test()?;
        print("Sent. Look in the chat.\n")?;
        return Ok(ExitCode::SUCCESS);
    }
    let _lock = lock(
        &stack,
        &history::folder(&stack).join("watch.lock"),
        "another mobydock watches this environment already",
    )?;
    let every = stack.settings.watch.as_ref().map(|watch| watch.every);
    if let (Some(every), false) = (every, once) {
        print(&format!(
            "Watching {} {}, every {every}.\n",
            stack.name, stack.environment
        ))?;
    }
    loop {
        for line in watcher.look() {
            // A log that is gone must not stop the alerts.
            drop(writeln!(std::io::stdout(), "{line}"));
        }
        match every {
            Some(every) if !once => machine.wait(every.0),
            _ => return Ok(ExitCode::SUCCESS),
        }
    }
}

fn serve(place: &Place, port: u16) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(place)?;
    let listener =
        web::listen(port).with_context(|| format!("cannot use port {port} on 127.0.0.1"))?;
    let address = listener.local_addr().context("cannot read the port")?;
    print(&format!(
        "{} {} is at http://{address} on this machine only. Ctrl-C stops it.\n",
        stack.name, stack.environment
    ))?;
    web::serve(&listener, || {
        serde_json::to_string(&status::run(&stack, &machine))
            .inspect_err(|error| eprintln!("mobydock: cannot write the result: {error}"))
            .ok()
    });
    Ok(ExitCode::SUCCESS)
}

fn print(text: &str) -> anyhow::Result<()> {
    std::io::stdout()
        .write_all(text.as_bytes())
        .context("cannot write the result")
}

fn look(
    options: &Look,
    command: impl FnOnce(&Stack, &Local) -> Report,
) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(&options.place)?;
    let report = command(&stack, &machine);
    if options.json {
        print(&(serde_json::to_string_pretty(&report)? + "\n"))?;
    } else {
        print(&report.text())?;
    }
    Ok(ExitCode::from(u8::from(report.outcome == Outcome::Fail)))
}

fn run(cli: Cli) -> anyhow::Result<ExitCode> {
    match cli.command {
        Command::Check(options) => look(&options, |stack, machine| check::run(stack, machine)),
        Command::Status(options) => look(&options, |stack, machine| status::run(stack, machine)),
        Command::History(options) => {
            let (stack, machine) = open(&options.place)?;
            let history = History::read(&stack, &machine)?;
            if options.json {
                print(&(serde_json::to_string_pretty(&history)? + "\n"))?;
            } else {
                print(&history.text())?;
            }
            Ok(ExitCode::SUCCESS)
        }
        Command::Update { version, options } => change(&options, |stack, machine, terminal| {
            update::update(stack, machine, terminal, &version)
        }),
        Command::Rollback { database, options } => change(&options, |stack, machine, terminal| {
            let database = database.map(|choice| match choice {
                DatabaseChoice::Keep => Database::Keep,
                DatabaseChoice::Restore => Database::Restore,
            });
            update::rollback(stack, machine, terminal, database)
        }),
        Command::Install { version, options } => change(&options, |stack, machine, terminal| {
            update::install(stack, machine, terminal, &version)
        }),
        Command::Deploy {
            version,
            server,
            first,
            program,
            follow,
            options,
        } => {
            let plan = version.as_ref().map(|version| Plan {
                version,
                first,
                program: program.as_deref(),
            });
            deploy(&options, server.as_deref(), follow, plan.as_ref())
        }
        Command::Watch { place, once, test } => watch(&place, once, test),
        Command::Web { place, port } => serve(&place, port),
    }
}

fn main() -> ExitCode {
    run(Cli::parse()).unwrap_or_else(|error| {
        eprintln!("mobydock: {error:#}");
        ExitCode::from(2)
    })
}
