//! The `orcargo` command.

use std::io::{BufRead as _, IsTerminal as _, Read as _, Write as _};
use std::os::fd::AsFd as _;
use std::os::unix::fs::OpenOptionsExt as _;
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{ExitCode, Stdio};
use std::sync::Arc;

use anyhow::{bail, Context as _};
use clap::{Args, Parser, Subcommand, ValueEnum};
use orcargo::accounts::Accounts;
use orcargo::addresses::{AddressBook, Addresses};
use orcargo::asker::Asker;
use orcargo::backup::{self, BackupError};
use orcargo::config::{ConfigError, Stack};
use orcargo::deploy::{DeployError, Plan, Server};
use orcargo::gateway::{self, Projects};
use orcargo::history::History;
use orcargo::http;
use orcargo::inherited;
use orcargo::init;
use orcargo::machine::{self, Local, Machine as _};
use orcargo::panel::{Launch, Panel};
use orcargo::people::{Moment, Name};
use orcargo::report::{Outcome, Report};
use orcargo::serve;
use orcargo::stacks;
use orcargo::store::{self, AccessError, Store};
use orcargo::update::{self, Database, Person, UpdateError};
use orcargo::version::Version;
use orcargo::watch::{self, Watcher};
use orcargo::{apps, check, compose_app, config, job, lock, review, status, trust};

mod gateway_command;
mod service_command;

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
    /// Write a first settings file from the Compose files of a folder
    Init {
        /// The folder with the Compose files
        #[arg(default_value = ".")]
        folder: PathBuf,
    },
    /// Is the settings file itself right? Needs no Docker and no env file. Changes nothing
    Config {
        #[command(flatten)]
        options: Look,
        /// Show the JSON schema of the settings file, for editors
        #[arg(long, conflicts_with_all = ["env", "file", "json"])]
        schema: bool,
    },
    /// Is this machine ready for the stack? Changes nothing
    Check(Look),
    /// How is the stack now? Changes nothing
    Status(Look),
    /// Which version ran when, and how each change or backup ended. Changes nothing
    History(Look),
    /// Make a backup now and verify that a new backup was reported
    Backup(Place),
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
        /// Send this orcargo too; it must be built for the server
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
        /// The folders with an `orcargo.yaml`, one for each stack, such as `shop` or `shop:production`; when left out,
        /// the one found from here, else those of `orcargo stacks`
        stacks: Vec<PathBuf>,
        /// The environment for the stacks that name none; needed when a settings file has more than one
        #[arg(long, short)]
        env: Option<String>,
        /// Open the page in the browser now
        #[arg(long)]
        open: bool,
        /// The port on 127.0.0.1
        #[arg(long, default_value_t = http::PORT)]
        port: u16,
    },
    /// The page and the alerts for every stack of `orcargo stacks`, in one program that keeps running
    Serve {
        /// The port on 127.0.0.1
        #[arg(long, default_value_t = http::PORT)]
        port: u16,
    },
    /// Show the link that makes the first account of `serve`
    SetupLink,
    /// For who is locked out of `serve`: end their password, sessions and keys, and show the link with
    /// which they choose a new password
    ResetPassword {
        /// The name they sign in with
        name: String,
        /// Make this name the only one who gets in: everybody is shut out and needs a new link
        #[arg(long)]
        shut_out_others: bool,
        /// Do not ask before shutting everybody out
        #[arg(long, short, requires = "shut_out_others")]
        yes: bool,
    },
    /// Make `serve` start with the machine: install, look at, or remove its service
    Service {
        #[command(subcommand)]
        action: service_command::Action,
    },
    /// Names such as `shop.localhost` for stacks, served by one Caddy container
    Gateway {
        #[command(subcommand)]
        action: gateway_command::Action,
    },
    /// The stacks of this machine: list them, add one, remove one
    #[command(args_conflicts_with_subcommands = true)]
    Stacks {
        #[command(subcommand)]
        action: Option<ListAction>,
        /// The list as JSON
        #[arg(long)]
        json: bool,
    },
    /// Carries out what was ordered on the page; `web` starts this
    #[command(hide = true)]
    Job {
        /// The number of the change
        number: u64,
        /// The order, in JSON
        order: String,
        /// The stack is one of the list, so its settings file is refused when others can change it
        #[arg(long)]
        listed: bool,
        #[command(flatten)]
        place: Place,
    },
}

#[derive(Subcommand)]
enum ListAction {
    /// Add a stack to the list; nothing of the stack is changed
    Add {
        /// The folder with its `orcargo.yaml`, such as `shop` or `shop:production`
        stack: PathBuf,
    },
    /// Make an app from a self-contained Compose document
    Compose {
        /// The app's name in the list
        name: String,
        /// A Compose file, or - to read standard input
        file: PathBuf,
        /// Approve the host access shown in the preview
        #[arg(long, short)]
        yes: bool,
    },
    /// Remove a stack from the list; nothing of the stack is touched
    Remove {
        /// Its name, or its number in the list
        stack: String,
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

/// The settings file that is meant, as a full path.
fn settings_path(place: &Place) -> anyhow::Result<PathBuf> {
    let path = match &place.file {
        Some(path) => path.clone(),
        None => config::find(&std::env::current_dir().context("cannot read the current folder")?)?,
    };
    std::path::absolute(&path).with_context(|| format!("cannot use {}", path.display()))
}

fn open(place: &Place) -> anyhow::Result<(Stack, Local)> {
    let path = settings_path(place)?;
    let stack = config::load(&path, place.env.as_deref())?;
    let machine = Local::new(stack.folder.clone());
    Ok((stack, machine))
}

struct Terminal {
    yes: bool,
    asker: Option<Asker>,
}

impl Terminal {
    /// The person at this terminal, by the name the system has for the user.
    fn new(yes: bool, machine: &Local) -> Self {
        let asker = Asker::at_terminal(machine);
        Self { yes, asker }
    }
}

impl Person for Terminal {
    fn asker(&self) -> Option<Asker> {
        self.asker.clone()
    }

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
    let mut terminal = Terminal::new(options.yes, &machine);
    if machine.has_variable("SSH_CONNECTION")
        && !machine.has_variable("TMUX")
        && !machine.has_variable("STY")
        && !machine.has_variable("ORCARGO_DETACHED")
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
            eprintln!("\norcargo: {error}");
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
    let mut terminal = Terminal::new(options.yes, &machine);
    let result = match plan {
        Some(plan) if !follow => server.deploy(plan, &mut terminal),
        _ => server.follow(&mut terminal),
    };
    match result {
        Ok(()) => Ok(ExitCode::SUCCESS),
        Err(error @ (DeployError::Failed(_) | DeployError::Lost)) => {
            eprintln!("\norcargo: {error}");
            Ok(ExitCode::from(1))
        }
        Err(error) => Err(error.into()),
    }
}

fn watch(place: &Place, once: bool, test: bool) -> anyhow::Result<ExitCode> {
    let (stack, machine) = open(place)?;
    let mut watcher = Watcher::new(&stack, &machine)?;
    if let Ok(data) = store::data_folder_here() {
        watcher = watcher.names_in(data);
    }
    if test {
        watcher.test()?;
        print("Sent. Look in the chat.\n")?;
        return Ok(ExitCode::SUCCESS);
    }
    let _lock = lock::hold(
        &stack,
        &watch::lock_file(&stack),
        "another orcargo watches this environment already",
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

/// Splits `shop:production`. A folder whose name has a colon itself is taken as it is.
fn with_environment(asked: &Path) -> (&Path, Option<&str>) {
    let parts = asked.to_str().and_then(|text| text.rsplit_once(':'));
    match parts {
        Some((path, env)) if !asked.exists() => (Path::new(path), Some(env)),
        _ => (asked, None),
    }
}

/// What `web` shows.
enum Shown {
    /// The folders that were named, or the one here.
    Folders(Vec<(Stack, Local)>),
    /// The stacks of the list.
    List(Vec<stacks::Listed>),
}

fn web(
    stacks: &[PathBuf],
    env: Option<&str>,
    port: u16,
    browser: bool,
) -> anyhow::Result<ExitCode> {
    let place = |file| Place {
        env: env.map(ToOwned::to_owned),
        file,
    };
    let shown = if stacks.is_empty() {
        here_or_listed(&place(None))?
    } else {
        let folders = stacks
            .iter()
            .map(|asked| {
                let (path, own) = with_environment(asked);
                let mut place = place(Some(settings_file(path)));
                place.env = own.map(ToOwned::to_owned).or(place.env);
                open(&place).with_context(|| format!("cannot use {}", asked.display()))
            })
            .collect::<Result<_, _>>()?;
        Shown::Folders(folders)
    };
    let home = std::env::home_dir().context("this user has no home folder for the key")?;
    let folder = home.join(".config/orcargo");
    let file = folder.join("web.key");
    let (listener, port) = listen(port)?;
    // Made once the port is ours, so a second start that fails leaves the key of the first.
    let key = http::Key::fresh(&file)?;
    let panel = match shown {
        Shown::Folders(stacks) => {
            for (stack, _) in &stacks {
                print(&format!("{} {}\n", stack.name, stack.environment))?;
            }
            Panel::new(stacks, launcher(false)?)
        }
        Shown::List(list) => {
            print(&stacks::text(&list))?;
            let machine = |stack: &Stack| Local::new(stack.folder.clone());
            Panel::listed(list, &machine, launcher(true)?)
                .with_addresses(addresses(store::data_folder_here()?))
        }
    };
    if browser {
        show_in_browser(&folder, &key.link(port))?;
    }
    // A log may be read by others, so the key goes to a terminal only.
    if std::io::stdout().is_terminal() {
        print(&format!(
            "\nOpen this link; until Orcargo stops, http://127.0.0.1:{port} is then enough in the same browser:\n\n  {}\n\n\
             It answers on this machine only. Who has the link can start and stop these stacks.\n\
             Ctrl-C stops the page; a change that runs goes on. The next start makes a new key.\n",
            key.link(port)
        ))?;
    } else {
        print(&format!(
            "http://127.0.0.1:{port}, on this machine only. The key is in {}.\n",
            file.display()
        ))?;
    }
    http::serve(listener, panel, key).context("the page stopped")?;
    Ok(ExitCode::SUCCESS)
}

fn listen(port: u16) -> anyhow::Result<(std::net::TcpListener, u16)> {
    let listener =
        http::listen(port).with_context(|| format!("cannot use port {port} on 127.0.0.1"))?;
    let port = listener
        .local_addr()
        .context("cannot read the port")?
        .port();
    Ok((listener, port))
}

/// The names of the stacks of the list, as a page asks for them.
fn addresses(data: PathBuf) -> Box<dyn AddressBook> {
    Box::new(Addresses::new(data, this_machine(), |stack: &Stack| {
        Local::new(stack.folder.clone())
    }))
}

/// `orcargo serve`.
fn serve_all(port: u16) -> anyhow::Result<ExitCode> {
    let data = store::data_folder_here()?;
    let (listener, port, from) = if let Some(listener) = inherited::listener()? {
        let port = listener
            .local_addr()
            .context("cannot read the port")?
            .port();
        (listener, port, serve::Port::System)
    } else {
        let (listener, port) = listen(port)?;
        (listener, port, serve::Port::Own)
    };
    // One panel for a data folder, held until this program ends. Taken before the database is
    // opened, so that a second one, maybe newer, changes nothing in it.
    Store::make_folder(&data)?;
    let alone = Arc::new(lock::panel(&data, port)?);
    Store::create(&data)?;
    // What a panic says may hold a value of a setting, so only its place is written.
    std::panic::set_hook(Box::new(|panic| {
        let place = panic
            .location()
            .map(ToString::to_string)
            .unwrap_or_default();
        eprintln!("orcargo: a part broke off at {place}");
    }));
    let accounts =
        Arc::new(Accounts::open(&data, port, clock()).context("the panel cannot start")?);
    // In one write: what reads only the first line, and goes away, must not end the panel.
    print(&format!(
        "http://127.0.0.1:{port}, on this machine only, for the stacks of `orcargo stacks`.\n{}",
        greeting(&accounts)?
    ))?;
    let machine = |stack: &Stack| Local::new(stack.folder.clone());
    let folder = data.clone();
    let gateway: serve::Gateway = Box::new(move |wake, tell, log| {
        let mut projects = Projects::new(machine);
        let host = this_machine();
        gateway::follow(
            &folder,
            &host,
            &mut projects,
            wake,
            tell,
            serve::REREAD,
            log,
        );
    });
    let options = serve::Options {
        gateway: Some(gateway),
        addresses: Some(addresses(data.clone())),
        data,
        reread: serve::REREAD,
        launch: launcher(true)?,
        accounts: Some(accounts.clone()),
        port: from,
        stopping: Box::new({
            let alone = alone.clone();
            move || {
                if let Err(error) = alone.retire() {
                    eprintln!("orcargo: {error}");
                }
            }
        }),
    };
    serve::run(listener, accounts, options, machine).context("the panel stopped")?;
    Ok(ExitCode::SUCCESS)
}

// People: the start of `serve`, and what is done about them in the terminal.

/// The machine where nothing is about one stack. It runs what names the user of the terminal, so its
/// folder must be one that is there.
fn this_machine() -> Local {
    Local::new(PathBuf::from("/"))
}

fn clock() -> impl Fn() -> u64 + Send + Sync {
    let machine = this_machine();
    move || machine.now()
}

/// While nobody has an account, the start shows the link that makes the first one, to a terminal
/// only: a log may be read by others.
fn greeting(accounts: &Accounts) -> anyhow::Result<String> {
    if accounts.has_people()? {
        return Ok(String::new());
    }
    if !std::io::stdout().is_terminal() {
        return Ok(
            "Nobody has an account yet. Make the first one with `orcargo setup-link` in a terminal.\n"
                .to_owned(),
        );
    }
    let by = Asker::at_terminal(&this_machine());
    let link = accounts.first_link(by.as_ref())?;
    Ok(link.map_or_else(String::new, |link| first_owner_text(link.expose())))
}

fn first_owner_text(link: &str) -> String {
    format!(
        "Open this link to make the first account, the owner's. It works once, for 30 minutes:\n\n  {link}\n\n"
    )
}

/// A link lets its holder in, so it is shown in a terminal and nowhere else. Looked at before
/// anything changes.
fn only_to_a_terminal() -> anyhow::Result<()> {
    if !std::io::stdout().is_terminal() {
        bail!(
            "this shows a link that lets its holder in, so it is shown in a terminal only; \
             over SSH, use `ssh -t`. Nothing was changed"
        );
    }
    Ok(())
}

/// The open store of the panel that runs on this data folder, and the port it listens on.
fn store_of_panel(data: &Path) -> anyhow::Result<(Store, u16)> {
    let stopped = || {
        format!(
            "no panel runs on the data folder {}, so no link is made. Run this as the user that runs \
             the panel, with the same ORCARGO_DATA (`sudo orcargo ...` for a service installed as \
             root), or start `orcargo serve`",
            data.display()
        )
    };
    let store = Store::existing(data)?.with_context(stopped)?;
    let port = lock::panel_port(data)?.with_context(stopped)?;
    Ok((store, port))
}

/// `orcargo setup-link`.
fn setup_link() -> anyhow::Result<ExitCode> {
    only_to_a_terminal()?;
    let data = store::data_folder_here()?;
    let machine = this_machine();
    let (mut store, port) = store_of_panel(&data)?;
    let link = store::setup_link(
        &mut store,
        port,
        |_| true,
        Asker::at_terminal(&machine).as_ref(),
        Moment(machine.now()),
    )?;
    print(&first_owner_text(link.expose()))?;
    Ok(ExitCode::SUCCESS)
}

/// `orcargo reset-password`. With `take_back`, everybody else is shut out; `Some(true)` does not
/// ask first.
fn reset_password(name: &str, take_back: Option<bool>) -> anyhow::Result<ExitCode> {
    only_to_a_terminal()?;
    let name = Name::parse(name)?;
    let data = store::data_folder_here()?;
    let machine = this_machine();
    let (mut store, port) = store_of_panel(&data)?;
    let mut terminal = Terminal::new(take_back == Some(true), &machine);
    if take_back.is_some()
        && !terminal.agrees(&format!(
            "Only {name} will get in, as an owner; everybody else needs a new link."
        ))
    {
        print("Nothing was changed.\n")?;
        return Ok(ExitCode::from(2));
    }
    let act = if take_back.is_some() {
        store::take_back_panel
    } else {
        store::reset_password
    };
    let reset = act(
        &mut store,
        &name,
        port,
        |_| true,
        terminal.asker.as_ref(),
        Moment(machine.now()),
    )
    .map_err(|error| match error {
        store::LinkError::Access(AccessError::NotFound) => {
            anyhow::anyhow!("nobody has the name `{name}`")
        }
        error => error.into(),
    })?;
    let ended = if take_back.is_some() {
        "Everybody is shut out: passwords, authenticator apps, sessions, keys and links are ended."
            .to_owned()
    } else {
        format!("The password, authenticator app, sessions and keys of {name} are ended now.")
    };
    print(&format!(
        "{ended}\nOpen this link to choose a new password. It works once, for 30 minutes:\n\n  {}\n\n",
        reset.link.expose()
    ))?;
    if reset.no_owner_can_sign_in {
        print(
            "Until this link is used, no owner can sign in. If it gets lost, run this command again.\n",
        )?;
    }
    if !reset.other_owners.is_empty() {
        print(&format!(
            "These owners can still sign in: {}. When one of them is not to be trusted, shut \
             everybody else out with `orcargo reset-password {name} --shut-out-others`.\n",
            reset.other_owners.join(", ")
        ))?;
    }
    Ok(ExitCode::SUCCESS)
}

/// What the page shows when no folder is named: the stack of the settings file here, and when there
/// is none, the stacks of the list.
fn here_or_listed(place: &Place) -> anyhow::Result<Shown> {
    let here = std::env::current_dir().context("cannot read the current folder")?;
    let Err(missing @ ConfigError::NotFound(_)) = config::find(&here) else {
        return Ok(Shown::Folders(vec![open(place)?]));
    };
    let Some(store) = Store::existing(&store::data_folder_here()?)? else {
        return Err(missing.into());
    };
    let list = stacks::listed(&store)?;
    if list.is_empty() {
        return Err(missing.into());
    }
    Ok(Shown::List(list))
}

fn make_from_compose(
    folder: &Path,
    machine: &Local,
    name: String,
    file: &Path,
    yes: bool,
    now: Moment,
) -> anyhow::Result<stacks::Listed> {
    let name = apps::Name::parse(name)?;
    let document = if file == Path::new("-") {
        let mut document = String::new();
        std::io::stdin()
            .lock()
            .take(compose_app::MAX_BYTES + 1)
            .read_to_string(&mut document)
            .context("cannot read the pasted Compose document")?;
        document
    } else {
        machine
            .read(file)
            .context("cannot read the Compose document")?
    };
    let preview = compose_app::Preview::parse(&document)?;
    print("Host access declared by this Compose document\n")?;
    if preview.effects().is_empty() {
        print("  None found.\n")?;
    } else {
        print(preview.effects())?;
    }
    let mut terminal = Terminal::new(yes, machine);
    if !terminal.agrees("Create the app from this Compose document?") {
        bail!("app creation was declined");
    }
    preview.verify(machine)?;
    let mut store = Store::create(folder)?;
    let by = terminal.asker();
    Ok(apps::make(
        &mut store,
        machine,
        name,
        apps::Source {
            compose: preview.document(),
            env: "",
        },
        by.as_ref(),
        now,
    )?)
}

/// `orcargo stacks`: the list and the ways to change it.
fn list_stacks(action: Option<ListAction>, json: bool) -> anyhow::Result<ExitCode> {
    let folder = store::data_folder_here()?;
    // Who changes the list and when, for the activity of the panel.
    let machine = Local::new(".".into());
    let now = Moment(machine.now());
    match action {
        Some(ListAction::Add { stack }) => {
            let (path, environment) = with_environment(&stack);
            let mut store = Store::create(&folder)?;
            let by = Asker::at_terminal(&machine);
            let added = stacks::add(
                &mut store,
                &settings_file(path),
                environment,
                by.as_ref(),
                now,
            )
            .with_context(|| format!("cannot add {}", stack.display()))?;
            print(&format!(
                "Added number {}: {} {}, in {}.\n",
                added.number,
                added.name,
                added.environment,
                added.folder.display()
            ))?;
        }
        Some(ListAction::Compose { name, file, yes }) => {
            let app = make_from_compose(&folder, &machine, name, &file, yes, now)?;
            print(&format!(
                "Created app {} in {}.\n",
                app.number,
                app.folder.display()
            ))?;
        }
        Some(ListAction::Remove { stack }) => {
            let Some(mut store) = Store::existing(&folder)? else {
                return Err(stacks::ListError::Unknown(stack).into());
            };
            let by = Asker::at_terminal(&machine);
            let removed = stacks::remove(&mut store, &stack, by.as_ref(), now)?;
            print(&format!(
                "Removed number {} from the list: {} {}. Nothing of the stack was touched: its \
                 containers, files and data in {} are as they were.\n",
                removed.number,
                removed.name,
                removed.environment,
                removed.folder.display()
            ))?;
        }
        None => {
            // Looking makes no data folder.
            let list = match Store::existing(&folder)? {
                Some(store) => stacks::listed(&store)?,
                None => Vec::new(),
            };
            if json {
                print(&(stacks::json(&list)? + "\n"))?;
            } else {
                print(&stacks::text(&list))?;
            }
            let broken = list.iter().any(|listed| listed.stack.is_none());
            return Ok(ExitCode::from(u8::from(broken)));
        }
    }
    Ok(ExitCode::SUCCESS)
}

/// Starts this program again for every order, in a process group of its own: Ctrl-C and a closed terminal
/// stop the page, not the change.
fn launcher(listed: bool) -> anyhow::Result<Launch> {
    // Asked now: after an upgrade the path leads to the new program.
    let program = std::env::current_exe().context("cannot find this program")?;
    Ok(Box::new(move |stack, number, order, file| {
        let mut child = machine::program(&program)
            .arg("job")
            .arg(number.to_string())
            .arg(order)
            .arg("--env")
            .arg(&stack.environment)
            .arg("--file")
            .arg(&stack.file)
            .args(listed.then_some("--listed"))
            .stdin(Stdio::null())
            .stdout(file)
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()?;
        // Somebody must ask for its end, or the system keeps a trace of it. The file tells how it went.
        std::thread::spawn(move || drop(child.wait()));
        Ok(())
    }))
}

/// The other side of [`launcher`]. The file that it holds is its output.
fn carry_out(place: &Place, number: u64, order: &str, listed: bool) -> anyhow::Result<ExitCode> {
    let file = std::fs::File::from(std::io::stdout().as_fd().try_clone_to_owned()?);
    // Read again here, so checked again.
    let trusted = || -> anyhow::Result<()> {
        if listed {
            trust::settings_file(&settings_path(place)?)?;
        }
        Ok(())
    };
    let ready = trusted()
        .and_then(|()| open(place))
        .and_then(|ready| Ok((ready, serde_json::from_str(order)?)));
    match ready {
        Ok(((stack, machine), order)) => job::work(&stack, &machine, number, &order, &file)?,
        Err(error) => {
            let now = Local::new(PathBuf::new()).now();
            job::fail(&file, now, &said_once(&error))?;
        }
    }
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
    let status = machine::program(program)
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
    show(&command(&stack, &machine), options.json)
}

/// `orcargo check`.
fn check_one(options: &Look) -> anyhow::Result<ExitCode> {
    let (mut stack, machine) = open(&options.place)?;
    // The list knows a stack by the folder without a link in it, and so does the gateway.
    if let Ok(folder) = stack.folder.canonicalize() {
        stack.folder = folder;
    }
    // Without a data folder the names cannot be compared, and the findings say so.
    let data = store::data_folder_here().ok();
    let report = check::run_with_names(&stack, &machine, data.as_deref());
    show(&report, options.json)
}

fn show(report: &Report, json: bool) -> anyhow::Result<ExitCode> {
    if json {
        print(&(serde_json::to_string_pretty(report)? + "\n"))?;
    } else {
        print(&report.text())?;
    }
    Ok(ExitCode::from(u8::from(report.outcome == Outcome::Fail)))
}

fn start(folder: &Path) -> anyhow::Result<ExitCode> {
    let folder = folder
        .canonicalize()
        .with_context(|| format!("cannot use {}", folder.display()))?;
    let written = init::run(&folder, &Local::new(folder.clone()))?;
    print(&written.text())?;
    Ok(ExitCode::SUCCESS)
}

/// Looks at the settings file alone: no Docker, and no env file.
fn review_settings(options: &Look, schema: bool) -> anyhow::Result<ExitCode> {
    if schema {
        print(config::SCHEMA)?;
        return Ok(ExitCode::SUCCESS);
    }
    let path = settings_path(&options.place)?;
    let machine = Local::new(PathBuf::new());
    let text = machine
        .read(&path)
        .with_context(|| format!("cannot read {}", path.display()))?;
    let report = review::run(&path, &text, options.place.env.as_deref())?;
    show(&report, options.json)
}

fn run(cli: Cli) -> anyhow::Result<ExitCode> {
    match cli.command {
        Command::Init { folder } => start(&folder),
        Command::Config { options, schema } => review_settings(&options, schema),
        Command::Check(options) => check_one(&options),
        Command::Status(options) => look(&options, |stack, machine| {
            let data = store::data_folder_here().ok();
            status::run_with_names(stack, machine, data.as_deref())
        }),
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
        Command::Backup(place) => {
            let (stack, machine) = open(&place)?;
            match backup::run(&stack, &machine, Asker::at_terminal(&machine)) {
                Ok(made) => {
                    print(&format!("Backup made at {}.\n", orcargo::time::utc(made)))?;
                    Ok(ExitCode::SUCCESS)
                }
                Err(error @ (BackupError::Failed | BackupError::Unverified)) => {
                    eprintln!("orcargo: {error}");
                    Ok(ExitCode::from(1))
                }
                Err(error) => Err(error.into()),
            }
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
        } => web(&stacks, env.as_deref(), port, open),
        Command::Serve { port } => serve_all(port),
        Command::SetupLink => setup_link(),
        Command::ResetPassword {
            name,
            shut_out_others,
            yes,
        } => reset_password(&name, shut_out_others.then_some(yes)),
        Command::Service { action } => service_command::run(action),
        Command::Gateway { action } => gateway_command::run(action),
        Command::Stacks { action, json } => list_stacks(action, json),
        Command::Job {
            number,
            order,
            listed,
            place,
        } => carry_out(&place, number, &order, listed),
    }
}

/// An error and what caused it, on one line. Many messages end with their cause already, which is
/// then not written again.
fn said_once(error: &anyhow::Error) -> String {
    error
        .chain()
        .map(ToString::to_string)
        .fold(String::new(), |said, cause| match said.as_str() {
            "" => cause,
            _ if said.ends_with(&cause) => said,
            _ => said + ": " + &cause,
        })
}

fn main() -> ExitCode {
    run(Cli::parse()).unwrap_or_else(|error| {
        eprintln!("orcargo: {}", said_once(&error));
        ExitCode::from(2)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stack_can_name_its_environment() {
        let split = |text| with_environment(Path::new(text));
        assert_eq!(split("shop:dev"), (Path::new("shop"), Some("dev")));
        assert_eq!(split("a:b/shop:dev"), (Path::new("a:b/shop"), Some("dev")));
        assert_eq!(split("shop"), (Path::new("shop"), None));
        let folder = std::env::temp_dir().join(format!("orcargo:{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        assert_eq!(with_environment(&folder), (folder.as_path(), None));
        std::fs::remove_dir(&folder).unwrap();
    }

    #[test]
    fn a_change_in_the_terminal_is_written_with_the_name_of_its_user() {
        assert!(Asker::at_terminal(&this_machine()).is_some());
    }
}
