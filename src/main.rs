//! The `mobydock` command.

use std::io::{BufRead as _, IsTerminal as _, Write as _};
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use anyhow::{bail, Context as _};
use clap::{Args, Parser, Subcommand, ValueEnum};
use mobydock::config::Stack;
use mobydock::deploy::{DeployError, Plan, Server};
use mobydock::history::{self, History};
use mobydock::machine::{Local, Machine as _};
use mobydock::panel::Panel;
use mobydock::report::{Outcome, Report};
use mobydock::update::{self, Database, Person, UpdateError};
use mobydock::version::Version;
use mobydock::watch::Watcher;
use mobydock::{check, config, lock, status, web};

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
    /// A page in a browser on this machine: see, start, stop, update and read the logs of stacks
    Web {
        /// The folders with a `mobydock.yaml`, one for each stack; found by itself when left out
        stacks: Vec<PathBuf>,
        /// The environment in the settings files; needed when one has more than one
        #[arg(long, short)]
        env: Option<String>,
        /// Open the page in the browser now
        #[arg(long)]
        open: bool,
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

fn change(
    options: &Act,
    act: impl FnOnce(&Stack, &Local, &mut Terminal) -> Result<(), UpdateError>,
) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(&options.place)?;
    let lock = lock::change(&stack)?;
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
    let _lock = lock::hold(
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

/// The settings file of a folder, or the file itself.
fn settings_file(path: &Path) -> PathBuf {
    if path.is_dir() {
        path.join(config::FILE_NAME)
    } else {
        path.to_owned()
    }
}

fn serve(
    stacks: &[PathBuf],
    env: Option<&str>,
    port: u16,
    browser: bool,
) -> anyhow::Result<ExitCode> {
    let place = |file| Place {
        env: env.map(ToOwned::to_owned),
        file,
    };
    let stacks: Vec<_> = if stacks.is_empty() {
        vec![open(&place(None))?]
    } else {
        stacks
            .iter()
            .map(|path| {
                open(&place(Some(settings_file(path))))
                    .with_context(|| format!("cannot use {}", path.display()))
            })
            .collect::<Result<_, _>>()?
    };
    let home = std::env::home_dir().context("this user has no home folder for the key")?;
    let folder = home.join(".config/mobydock");
    let file = folder.join("web.key");
    let key = web::Key::of(&file)?;
    let listener =
        web::listen(port).with_context(|| format!("cannot use port {port} on 127.0.0.1"))?;
    let port = listener
        .local_addr()
        .context("cannot read the port")?
        .port();
    for (stack, _) in &stacks {
        print(&format!("{} {}\n", stack.name, stack.environment))?;
    }
    if browser {
        show_in_browser(&folder, &key.link(port))?;
    }
    // A log may be read by others, so the key goes to a terminal only.
    if std::io::stdout().is_terminal() {
        print(&format!(
            "\nOpen this link once; after that, http://127.0.0.1:{port} is enough in the same browser:\n\n  {}\n\n\
             It answers on this machine only. Who has the link can start and stop these stacks.\n\
             Ctrl-C stops it, and also an update that was started from the page. Over SSH, use tmux.\n",
            key.link(port)
        ))?;
    } else {
        print(&format!(
            "http://127.0.0.1:{port}, on this machine only. The key is in {}.\n",
            file.display()
        ))?;
    }
    web::serve(&listener, &Panel::new(stacks), &key);
    Ok(ExitCode::SUCCESS)
}

/// Opens the link in a browser. Everyone on a machine can read the arguments of a program, so the
/// browser gets a file that only its owner can read, and the file leads to the link.
fn show_in_browser(folder: &Path, link: &str) -> anyhow::Result<()> {
    let page = folder.join("open.html");
    let write = || {
        // Made new each time, so its rights are certain.
        if page.exists() {
            std::fs::remove_file(&page)?;
        }
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&page)?;
        writeln!(
            file,
            "<meta http-equiv=\"refresh\" content=\"0;url={link}\">"
        )
    };
    write().with_context(|| format!("cannot write {}", page.display()))?;
    let program = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let status = std::process::Command::new(program)
        .arg(&page)
        .status()
        .with_context(|| format!("cannot run `{program}`"))?;
    if !status.success() {
        bail!("`{program}` could not open a browser; start again without --open");
    }
    Ok(())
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
        Command::Web {
            stacks,
            env,
            open,
            port,
        } => serve(&stacks, env.as_deref(), port, open),
    }
}

fn main() -> ExitCode {
    run(Cli::parse()).unwrap_or_else(|error| {
        eprintln!("mobydock: {error:#}");
        ExitCode::from(2)
    })
}
