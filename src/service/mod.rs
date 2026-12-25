//! `orcargo service`: makes `serve` start with the machine, with systemd or launchd.
//!
//! It writes its own files, marked as such, and takes away only those. The data folder is never
//! touched.

mod files;

use std::num::NonZeroU16;
use std::path::{Path, PathBuf};
use std::time::Duration;

use thiserror::Error;

use crate::machine::Files;
use crate::report::{Finding, Outcome, Report};
use crate::store::FOLDER_VARIABLE;
use crate::trust::{self, Keeper, TrustError};
use crate::update::Person;
use files::{Contents, LABEL, MARK, SERVICE, SOCKET};

/// How long the system's own programs may take.
const ANSWER: Duration = Duration::from_secs(60);
/// The group of a Mac's administrators.
const MAC_ADMINS: u32 = 80;
/// Where a program is looked for on any system.
const FOLDERS: [&str; 6] = [
    "/usr/local/sbin",
    "/usr/local/bin",
    "/usr/sbin",
    "/usr/bin",
    "/sbin",
    "/bin",
];

/// The family of the system.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum System {
    /// Linux.
    Linux,
    /// macOS.
    Mac,
}

/// What is known about this run of the program, read by whoever starts it.
#[derive(Debug, Clone)]
pub struct Host {
    /// The family of the system.
    pub system: System,
    /// The number of the user; 0 is root.
    pub user: u32,
    /// The home folder of the user.
    pub home: PathBuf,
    /// `XDG_CONFIG_HOME`, when it is set.
    pub config_home: Option<PathBuf>,
    /// `PATH`.
    pub path: Vec<PathBuf>,
    /// This program.
    pub program: PathBuf,
    /// The data folder that `serve` will read.
    pub data: PathBuf,
    /// Variables of this run that the panel needs too, to see the same stacks and the same Docker.
    pub carried: Vec<(&'static str, String)>,
    /// Whether the passphrase of the stored secrets is set here.
    pub passphrase: bool,
}

/// Why nothing, or not everything, was done.
#[derive(Debug, Error)]
pub enum ServiceError {
    /// Neither systemd nor launchd.
    #[error(
        "this system does not run systemd, so Orcargo cannot set up a service here; let whatever starts \
         your programs run `orcargo serve` (`orcargo service install --print` shows what systemd would get)"
    )]
    NoSystemd,
    /// A `LaunchAgent` belongs to a user.
    #[error("on a Mac the service belongs to your own user; run this without sudo")]
    MacRoot,
    /// The user's systemd does not answer.
    #[error(
        "the systemd of your user does not answer: {0}. It needs a real sign-in (not `su` or `sudo -u`); \
         or install as root"
    )]
    NoUserManager(String),
    /// The panel could not run anything.
    #[error(
        "`docker` is not in any folder of PATH; install it, or run this with a PATH that has it"
    )]
    NoDocker,
    /// A path or a value that a file of the system cannot hold.
    #[error(
        "{0} has a character that a file of the system cannot hold, such as a quote, `$` or `\\`"
    )]
    Unwritable(&'static str),
    /// Somebody else could put another thing where the service looks.
    #[error("{0}")]
    Replaceable(String),
    /// Somebody else's file has the name.
    #[error(
        "{} is there and was not made by orcargo; move it away first. Nothing was changed",
        .0.display()
    )]
    Foreign(PathBuf),
    /// Another program holds the port.
    #[error(
        "port {0} is taken; end what holds it (an `orcargo serve` or `orcargo web` in a terminal?) or \
         choose another with --port. Nothing was changed"
    )]
    PortTaken(u16),
    /// The person said no, or could not be asked.
    #[error("nothing was changed")]
    NotAgreed,
    /// A file could not be read, written or removed.
    #[error("cannot {what} {}: {source}", .path.display())]
    File {
        /// What was tried.
        what: &'static str,
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// A program of the system failed.
    #[error("`{command}` failed: {message}")]
    Command {
        /// What was run.
        command: String,
        /// What it said.
        message: String,
    },
    /// It was started and ended again.
    #[error("it is installed, but did not stay up; look at the log: {0}")]
    NotUp(String),
}

/// Who starts the panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Manager {
    /// systemd, for the whole machine.
    System,
    /// The systemd of one user.
    User,
    /// launchd, for one user.
    Agent,
}

/// One file that is ours.
struct File {
    path: PathBuf,
    text: String,
}

/// What stands where a file of ours belongs.
enum Found {
    Nothing,
    Ours(String),
    Foreign,
}

fn found(machine: &dyn Files, path: &Path) -> Result<Found, ServiceError> {
    match machine.read(path) {
        Ok(text) if text.contains(MARK) => Ok(Found::Ours(text)),
        Ok(_) => Ok(Found::Foreign),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Found::Nothing),
        Err(source) => Err(ServiceError::File {
            what: "read",
            path: path.to_owned(),
            source,
        }),
    }
}

impl Manager {
    fn of(host: &Host) -> Self {
        match host.system {
            System::Mac => Self::Agent,
            System::Linux if host.user == 0 => Self::System,
            System::Linux => Self::User,
        }
    }

    /// Whether it can be used here at all.
    fn usable(self, host: &Host, machine: &dyn Files) -> Result<(), ServiceError> {
        match self {
            Self::Agent if host.user == 0 => Err(ServiceError::MacRoot),
            Self::Agent => Ok(()),
            _ if !machine.exists(Path::new("/run/systemd/system")) => Err(ServiceError::NoSystemd),
            Self::System => Ok(()),
            Self::User => command(machine, "systemctl", &["--user", "show-environment"])
                .map(drop)
                .map_err(|error| match error {
                    ServiceError::Command { message, .. } => ServiceError::NoUserManager(message),
                    other => other,
                }),
        }
    }

    /// The paths of the files, the socket first.
    fn paths(self, host: &Host) -> Vec<PathBuf> {
        let folder = match self {
            Self::System => PathBuf::from("/etc/systemd/system"),
            Self::User => host
                .config_home
                .as_ref()
                .filter(|folder| folder.is_absolute())
                .map_or_else(|| host.home.join(".config"), Clone::clone)
                .join("systemd/user"),
            Self::Agent => {
                let name = format!("{LABEL}.plist");
                return vec![host.home.join("Library/LaunchAgents").join(name)];
            }
        };
        vec![folder.join(SOCKET), folder.join(SERVICE)]
    }

    fn log(self, host: &Host) -> String {
        match self {
            Self::System => format!("journalctl -u {SERVICE}"),
            Self::User => format!("journalctl --user -u {SERVICE}"),
            Self::Agent => mac_log(host).display().to_string(),
        }
    }
}

fn mac_log(host: &Host) -> PathBuf {
    host.home.join("Library/Logs/orcargo.log")
}

/// Runs a program of the system; a failing exit code is an error that holds what it said.
fn command(machine: &dyn Files, program: &str, args: &[&str]) -> Result<String, ServiceError> {
    let failed = |message: String| ServiceError::Command {
        command: format!("{program} {}", args.join(" ")),
        message,
    };
    let output = machine
        .run(program, args, ANSWER)
        .map_err(|error| failed(error.to_string()))?;
    if output.success {
        return Ok(output.stdout);
    }
    let said = output.stderr.lines().map(str::trim);
    Err(failed(
        said.filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" | "),
    ))
}

fn systemctl(machine: &dyn Files, manager: Manager, args: &[&str]) -> Result<(), ServiceError> {
    let user = (manager == Manager::User).then_some("--user");
    let args: Vec<&str> = user.into_iter().chain(args.iter().copied()).collect();
    command(machine, "systemctl", &args).map(drop)
}

/// The first word that systemd answers, such as `active` or `disabled`; nothing when it gave none.
fn state(machine: &dyn Files, manager: Manager, question: &str, unit: &str) -> Option<String> {
    let user = (manager == Manager::User).then_some("--user");
    let args: Vec<&str> = user.into_iter().chain([question, unit]).collect();
    // A failing exit code is how systemd says no, so the words decide.
    match machine.run("systemctl", &args, ANSWER) {
        Ok(output) => output
            .stdout
            .split_whitespace()
            .next()
            .map(ToOwned::to_owned),
        Err(_) => None,
    }
}

fn agent_target(host: &Host) -> String {
    format!("gui/{}/{LABEL}", host.user)
}

/// Whether the service is set to start and runs, so that installing the same again changes nothing.
fn runs(host: &Host, machine: &dyn Files, manager: Manager) -> bool {
    if manager == Manager::Agent {
        return command(machine, "launchctl", &["print", &agent_target(host)]).is_ok();
    }
    [SOCKET, SERVICE].iter().all(|unit| {
        state(machine, manager, "is-enabled", unit).as_deref() == Some("enabled")
            && state(machine, manager, "is-active", unit).as_deref() == Some("active")
    })
}

/// A path to the program that still leads to it after an upgrade: Homebrew keeps each version in a
/// folder of its own under `Cellar`, and links the current one from `bin`.
fn lasting(machine: &dyn Files, program: &Path) -> PathBuf {
    let prefix = program
        .ancestors()
        .find(|folder| folder.ends_with("Cellar"))
        .and_then(Path::parent);
    if let (Some(prefix), Some(name)) = (prefix, program.file_name()) {
        let link = prefix.join("bin").join(name);
        let same = |path: &Path| machine.real_path(path).ok();
        if same(&link).is_some_and(|real| Some(real) == same(program)) {
            return link;
        }
    }
    program.to_owned()
}

/// The folder that has `docker`.
fn docker(host: &Host, machine: &dyn Files) -> Option<PathBuf> {
    host.path
        .iter()
        .find(|folder| folder.is_absolute() && machine.exists(&folder.join("docker")))
        .cloned()
}

/// Who may be able to change what the service runs and reads.
fn keeper(host: &Host, manager: Manager) -> Keeper {
    match manager {
        Manager::System => Keeper {
            user: 0,
            group: None,
        },
        Manager::User => Keeper {
            user: host.user,
            group: None,
        },
        // Homebrew leaves its folders writable by the administrators. Each of them can use `sudo`,
        // and so can change anything of this user anyway.
        Manager::Agent => Keeper {
            user: host.user,
            group: Some(MAC_ADMINS),
        },
    }
}

/// The folders that every service gets in `PATH`.
fn usual(system: System) -> Vec<&'static str> {
    let mac = (system == System::Mac).then_some("/opt/homebrew/bin");
    mac.into_iter().chain(FOLDERS).collect()
}

/// One thing the service would use that others could replace, with what to do about it.
fn replaceable(
    machine: &dyn Files,
    keeper: Keeper,
    what: &str,
    path: &Path,
    instead: &str,
) -> Result<(), (Outcome, String)> {
    let look = |path: &Path| machine.entry(path);
    let Err(error) = trust::kept(path, keeper, look) else {
        return Ok(());
    };
    let who = if keeper.user == 0 {
        "root"
    } else {
        "you or root"
    };
    let (outcome, why) = match error {
        TrustError::Owner { path, owner } => (
            Outcome::Fail,
            format!("{} belongs to user number {owner}", path.display()),
        ),
        TrustError::Writable { path, mode } => (
            Outcome::Fail,
            format!(
                "group or others can write {} (rights {mode:o}; `chmod go-w` takes that away)",
                path.display()
            ),
        ),
        TrustError::Shared(path) => (
            Outcome::Fail,
            format!("everybody can write in {}", path.display()),
        ),
        TrustError::Kind(path) => (
            Outcome::Fail,
            format!("{} leads round in links", path.display()),
        ),
        TrustError::File { path, source } => (
            Outcome::Unknown,
            format!("cannot look at {}: {source}", path.display()),
        ),
    };
    Err((
        outcome,
        format!("not only {who} can replace {what}: {why}. {instead}"),
    ))
}

/// Everything the service would use that others could replace: the program it runs, the `docker`
/// of an unusual folder that comes first in `PATH`, and a data folder that was named.
fn dangers(
    machine: &dyn Files,
    host: &Host,
    program: &Path,
    docker: Option<&Path>,
    data: Option<&Path>,
) -> Vec<(Outcome, String)> {
    let manager = Manager::of(host);
    let keeper = keeper(host, manager);
    let installed = Path::new("/usr/local/bin/orcargo");
    let copy = if manager == Manager::System && program == installed {
        "Give what is named to root: `chown root:root`, and `chmod go-w`".to_owned()
    } else if manager == Manager::System {
        format!(
            "Copy it as root, `install -m 755 {} /usr/local/bin/orcargo`, and run that one",
            program.display()
        )
    } else {
        "Keep the program where only you or root can write, such as /usr/local/bin".to_owned()
    };
    let usual = usual(host.system);
    let docker = docker.filter(|folder| !usual.iter().any(|one| Path::new(one) == *folder));
    let docker = docker.map(|folder| folder.join("docker"));
    let checks = [
        ("the program", Some(program), copy.as_str()),
        (
            "`docker`",
            docker.as_deref(),
            "Run this with a PATH whose `docker` is in a folder that only they can write",
        ),
        (
            "the data folder",
            data,
            "Keep the data in such a folder, or unset ORCARGO_DATA",
        ),
    ];
    checks
        .into_iter()
        .filter_map(|(what, path, instead)| {
            replaceable(machine, keeper, what, path?, instead).err()
        })
        .collect()
}

/// The dangers of an install from this run.
fn dangers_of_install(
    machine: &dyn Files,
    host: &Host,
    docker: Option<&Path>,
) -> Vec<(Outcome, String)> {
    let named = host
        .carried
        .iter()
        .any(|(name, _)| *name == FOLDER_VARIABLE);
    let data = named.then_some(host.data.as_path());
    dangers(
        machine,
        host,
        &lasting(machine, &host.program),
        docker,
        data,
    )
}

/// The files as they should be.
fn wanted(
    host: &Host,
    machine: &dyn Files,
    port: u16,
    docker: Option<&Path>,
) -> Result<Vec<File>, ServiceError> {
    let manager = Manager::of(host);
    let mut folders = usual(host.system);
    // A usual folder keeps its place; another one comes first, so its `docker` is the one that runs.
    if let Some(docker) = docker {
        let docker = docker.to_str().filter(|folder| !folder.contains(':'));
        let docker = docker.ok_or(ServiceError::Unwritable("PATH"))?;
        if !folders.contains(&docker) {
            folders.insert(0, docker);
        }
    }
    let mut variables = vec![("PATH", folders.join(":"))];
    variables.extend(host.carried.iter().cloned());
    let program = lasting(machine, &host.program);
    let contents = Contents {
        program: &program,
        port,
        variables: &variables,
    };
    let texts = match manager {
        Manager::Agent => vec![files::agent(&contents, &mac_log(host))?],
        _ => vec![
            files::socket(port),
            files::service(&contents, manager == Manager::System)?,
        ],
    };
    Ok(manager
        .paths(host)
        .into_iter()
        .zip(texts)
        .map(|(path, text)| File { path, text })
        .collect())
}

fn show_files(person: &mut dyn Person, files: &[File]) {
    for file in files {
        person.show(&format!("--- {}", file.path.display()));
        for line in file.text.lines() {
            person.show(line);
        }
    }
}

/// What a person must know besides the files.
fn notes(host: &Host, person: &mut dyn Person, docker: Option<&Path>) {
    let manager = Manager::of(host);
    match docker {
        Some(folder) => person.show(&format!(
            "`docker` was found in {}; the PATH above has that folder. A step of a settings file that needs \
             a program from another folder must name it in full.",
            folder.display()
        )),
        None => person.show("`docker` was not found in PATH here."),
    }
    person.show(&format!(
        "It shows the stacks of {}. Its log: {}",
        host.data.display(),
        manager.log(host)
    ));
    if manager == Manager::User {
        person.show(
            "This is a service of your user: it runs only while you are signed in, and a change that runs \
             ends when you sign out. To start it with the machine and keep it, run this yourself (it lets \
             all your services run without you): loginctl enable-linger",
        );
    }
    if manager == Manager::Agent {
        person.show("It starts when you sign in to this Mac, not before.");
    }
    if host.passphrase {
        person.show(&format!(
            "{} is set here. It is not written into any file; see the guide for how to give it to the service.",
            crate::secret::VARIABLE
        ));
    }
}

/// `orcargo service install`. With `print`, only shows the files, also where no service can be set up.
///
/// # Errors
/// Why it could not be done; up to the question, nothing was changed.
pub fn install(
    host: &Host,
    machine: &dyn Files,
    person: &mut dyn Person,
    port: NonZeroU16,
    print: bool,
) -> Result<(), ServiceError> {
    let port = port.get();
    let manager = Manager::of(host);
    let docker = docker(host, machine);
    let files = wanted(host, machine, port, docker.as_deref())?;
    let dangers = dangers_of_install(machine, host, docker.as_deref());
    if print {
        show_files(person, &files);
        notes(host, person, docker.as_deref());
        for (_, danger) in dangers {
            person.show(&format!("WARNING, `install` would refuse: {danger}."));
        }
        return Ok(());
    }
    manager.usable(host, machine)?;
    if docker.is_none() {
        return Err(ServiceError::NoDocker);
    }
    if !dangers.is_empty() {
        let dangers: Vec<String> = dangers.into_iter().map(|(_, danger)| danger).collect();
        return Err(ServiceError::Replaceable(format!(
            "{}. Nothing was changed",
            dangers.join(". ")
        )));
    }
    let mut same = true;
    let mut old_port = None;
    let mut old = Vec::new();
    for file in &files {
        let text = match found(machine, &file.path)? {
            Found::Foreign => return Err(ServiceError::Foreign(file.path.clone())),
            Found::Ours(text) => Some(text),
            Found::Nothing => None,
        };
        same &= text.as_deref() == Some(file.text.as_str());
        old_port = old_port.or_else(|| text.as_deref().and_then(files::port_of));
        old.push(text.is_some());
    }
    if same && runs(host, machine, manager) {
        person.show("It is installed like this and runs. Nothing to do.");
        return Ok(());
    }
    // Our own service holds its port; anybody else's makes ours fail.
    let ours = old_port == Some(port)
        && match manager {
            Manager::Agent => runs(host, machine, manager),
            _ => state(machine, manager, "is-active", SOCKET).as_deref() == Some("active"),
        };
    if !ours && machine.port_in_use("127.0.0.1", port) {
        return Err(ServiceError::PortTaken(port));
    }
    show_files(person, &files);
    notes(host, person, docker.as_deref());
    if !person.agrees("Write these files and start the service?") {
        return Err(ServiceError::NotAgreed);
    }
    for (file, there) in files.iter().zip(old) {
        let failed = |source| ServiceError::File {
            what: "write",
            path: file.path.clone(),
            source,
        };
        if let Some(folder) = file.path.parent() {
            machine.make_folder(folder).map_err(failed)?;
        }
        if there {
            machine.replace(&file.path, &file.text).map_err(failed)?;
        } else {
            machine.create(&file.path, &file.text).map_err(failed)?;
        }
    }
    start(host, machine, manager)?;
    person.show(&format!(
        "Installed: http://127.0.0.1:{port}, on this machine only."
    ));
    person.show(&first_account(host, manager));
    Ok(())
}

/// What to do next: the panel has nobody to show its first link to.
fn first_account(host: &Host, manager: Manager) -> String {
    let folder = if host
        .carried
        .iter()
        .any(|(name, _)| *name == FOLDER_VARIABLE)
    {
        format!(
            ", with the same {FOLDER_VARIABLE} (`sudo` drops it unless it is written after `sudo`)"
        )
    } else {
        String::new()
    };
    let who = if manager == Manager::System {
        "root"
    } else {
        "this user"
    };
    format!(
        "Next, when nobody can sign in yet: run `orcargo setup-link` as {who}{folder}. It shows \
         the link that makes the first account."
    )
}

/// Makes the system read the files, and starts anew.
fn start(host: &Host, machine: &dyn Files, manager: Manager) -> Result<(), ServiceError> {
    if manager == Manager::Agent {
        let target = agent_target(host);
        if runs(host, machine, manager) {
            command(machine, "launchctl", &["bootout", &target])?;
        }
        let paths = manager.paths(host);
        let file = paths
            .first()
            .and_then(|file| file.to_str())
            .ok_or(ServiceError::Unwritable("the home folder"))?;
        let domain = format!("gui/{}", host.user);
        // launchd may still be ending the old one.
        for _ in 0..5 {
            if command(machine, "launchctl", &["bootstrap", &domain, file]).is_ok() {
                return Ok(());
            }
            machine.wait(Duration::from_secs(1));
        }
        return command(machine, "launchctl", &["bootstrap", &domain, file]).map(drop);
    }
    systemctl(machine, manager, &["daemon-reload"])?;
    systemctl(machine, manager, &["enable", SOCKET, SERVICE])?;
    // The socket cannot start while its service runs, so both stop first.
    systemctl(machine, manager, &["stop", SERVICE, SOCKET])?;
    systemctl(machine, manager, &["start", SOCKET])?;
    systemctl(machine, manager, &["start", SERVICE])?;
    // systemd says "started" as soon as the program runs; one that cannot serve ends at once.
    machine.wait(Duration::from_secs(1));
    if state(machine, manager, "is-active", SERVICE).as_deref() != Some("active") {
        return Err(ServiceError::NotUp(manager.log(host)));
    }
    Ok(())
}

/// `orcargo service remove`: takes away what `install` made, and nothing else.
///
/// # Errors
/// Why it could not be done.
pub fn remove(
    host: &Host,
    machine: &dyn Files,
    person: &mut dyn Person,
) -> Result<(), ServiceError> {
    let manager = Manager::of(host);
    manager.usable(host, machine)?;
    let mut ours = Vec::new();
    for path in manager.paths(host) {
        match found(machine, &path)? {
            Found::Ours(_) => ours.push(path),
            Found::Foreign => person.show(&format!(
                "{} was not made by orcargo; it stays.",
                path.display()
            )),
            Found::Nothing => {}
        }
    }
    let data = host.data.display();
    if ours.is_empty() {
        person.show(&format!(
            "No service of orcargo is installed here. The data folder {data} stays as it is."
        ));
        return Ok(());
    }
    for path in &ours {
        person.show(&format!("To remove: {}", path.display()));
    }
    if !person.agrees("Stop the service and remove these files?") {
        return Err(ServiceError::NotAgreed);
    }
    let units: Vec<&str> = ours
        .iter()
        .filter_map(|path| path.file_name()?.to_str())
        .collect();
    if manager == Manager::Agent {
        if runs(host, machine, manager) {
            command(machine, "launchctl", &["bootout", &agent_target(host)])?;
        }
    } else {
        for action in ["stop", "disable"] {
            let args: Vec<&str> = [action].into_iter().chain(units.iter().copied()).collect();
            systemctl(machine, manager, &args)?;
        }
    }
    for path in &ours {
        machine.remove(path).map_err(|source| ServiceError::File {
            what: "remove",
            path: path.clone(),
            source,
        })?;
    }
    if manager != Manager::Agent {
        systemctl(machine, manager, &["daemon-reload"])?;
    }
    person.show(&format!(
        "Removed. The data folder {data}, with the list of stacks, stays. So does what you added to the \
         service yourself, and its log."
    ));
    Ok(())
}

/// `orcargo service status`: what is installed, and whether it runs.
///
/// # Errors
/// Where no service can be set up.
pub fn status(host: &Host, machine: &dyn Files) -> Result<Report, ServiceError> {
    let manager = Manager::of(host);
    manager.usable(host, machine)?;
    let mut findings = Vec::new();
    let mut texts = Vec::new();
    let paths = manager.paths(host);
    let mut installed = Finding::new(
        "installed",
        Outcome::Ok,
        paths
            .iter()
            .map(|path| path.display().to_string())
            .collect::<Vec<_>>()
            .join(", "),
    );
    for path in &paths {
        let problem = match found(machine, path) {
            Ok(Found::Ours(text)) => {
                texts.push(text);
                continue;
            }
            Ok(Found::Nothing) => (Outcome::Fail, not_installed(host, machine, manager)),
            Ok(Found::Foreign) => (
                Outcome::Fail,
                format!("{} was not made by orcargo", path.display()),
            ),
            Err(error) => (Outcome::Unknown, error.to_string()),
        };
        installed = Finding::new("installed", problem.0, problem.1);
    }
    let whole = installed.outcome == Outcome::Ok;
    findings.push(installed);
    if whole {
        running(host, machine, manager, &mut findings);
        let port = texts.iter().find_map(|text| files::port_of(text));
        findings.push(match port {
            Some(port) => Finding::new("port", Outcome::Ok, format!("127.0.0.1:{port}")),
            None => Finding::new("port", Outcome::Unknown, "the file names none"),
        });
        findings.extend(used(host, machine, &texts));
        findings.push(Finding::new("log", Outcome::Ok, manager.log(host)));
    }
    Ok(Report::new(
        "service status",
        "orcargo",
        "",
        Vec::new(),
        findings,
    ))
}

/// What to say when the files are not there. A user is not sent to install a second panel beside
/// the one of the whole machine.
fn not_installed(host: &Host, machine: &dyn Files, manager: Manager) -> String {
    let of_the_machine = manager == Manager::User
        && Manager::System
            .paths(host)
            .iter()
            .any(|path| matches!(found(machine, path), Ok(Found::Ours(_))));
    if of_the_machine {
        "not for your user; this machine has one installed as root: `sudo orcargo service status`"
    } else {
        "no; `orcargo service install` does"
    }
    .to_owned()
}

/// Whether it starts with the machine, holds the port and runs.
fn running(host: &Host, machine: &dyn Files, manager: Manager, findings: &mut Vec<Finding>) {
    let unknown = |label| Finding::new(label, Outcome::Unknown, "the system gave no answer");
    if manager == Manager::Agent {
        let args = ["print", &agent_target(host)];
        findings.push(match machine.run("launchctl", &args, ANSWER) {
            Ok(output) if output.success => {
                let up = output
                    .stdout
                    .lines()
                    .any(|line| line.trim() == "state = running");
                if up {
                    Finding::new("running", Outcome::Ok, "yes")
                } else {
                    Finding::new("running", Outcome::Fail, "no; look at the log")
                }
            }
            Ok(output) if output.stderr.contains("Could not find service") => Finding::new(
                "running",
                Outcome::Fail,
                "launchd does not have it; `orcargo service install` loads it",
            ),
            _ => unknown("running"),
        });
        return;
    }
    // Both units are asked the same; the worse answer counts.
    let both = |label, question, good: &str| {
        let answers: Vec<Option<String>> = [SOCKET, SERVICE]
            .iter()
            .map(|unit| state(machine, manager, question, unit))
            .collect();
        let other = [SOCKET, SERVICE]
            .iter()
            .zip(&answers)
            .find_map(|(unit, answer)| {
                let answer = answer.as_deref().filter(|answer| *answer != good)?;
                Some(format!("{unit} is {answer}"))
            });
        match other {
            Some(other) => Finding::new(label, Outcome::Fail, other),
            None if answers.iter().any(Option::is_none) => unknown(label),
            None => Finding::new(label, Outcome::Ok, "yes"),
        }
    };
    findings.push(both("starts at boot", "is-enabled", "enabled"));
    findings.push(both("running", "is-active", "active"));
    if manager == Manager::User {
        let user = host.user.to_string();
        let args = ["show-user", &user, "--property=Linger", "--value"];
        let linger = command(machine, "loginctl", &args);
        findings.push(match linger.as_deref().map(str::trim) {
            Ok("yes") => Finding::new("without you", Outcome::Ok, "yes, lingering is on"),
            Ok("no") => Finding::new(
                "without you",
                Outcome::Warn,
                "no: it stops when you sign out; `loginctl enable-linger` keeps it",
            ),
            _ => unknown("without you"),
        });
    }
}

/// The program the service starts, with its version, and whether others could replace what the
/// service uses. A program that they could replace is not started to ask for its version.
fn used(host: &Host, machine: &dyn Files, texts: &[String]) -> Vec<Finding> {
    let Some(program) = texts.iter().find_map(|text| files::program_of(text)) else {
        return vec![Finding::new(
            "program",
            Outcome::Unknown,
            "the file names none",
        )];
    };
    let variable = |name| texts.iter().find_map(|text| files::variable_of(text, name));
    let path = variable("PATH");
    let first = path.as_deref().and_then(|path| path.split(':').next());
    let data = variable(FOLDER_VARIABLE);
    let shown = program.display();
    let of_program = replaceable(
        machine,
        keeper(host, Manager::of(host)),
        "the program",
        &program,
        "",
    );
    let mut findings = vec![if !machine.exists(&program) {
        let gone = format!("{shown} is gone; install again");
        Finding::new("program", Outcome::Fail, gone)
    } else if of_program.is_err() {
        // The reason is in the next line.
        let not_run = format!("{shown}; not started to ask for its version");
        Finding::new("program", Outcome::Fail, not_run)
    } else {
        let version = program
            .to_str()
            .map(|program| command(machine, program, &["--version"]));
        match version {
            Some(Ok(version)) => Finding::new(
                "program",
                Outcome::Ok,
                format!("{shown} ({})", version.trim()),
            ),
            _ => Finding::new(
                "program",
                Outcome::Unknown,
                format!("{shown}; it gave no version"),
            ),
        }
    }];
    let dangers = dangers(
        machine,
        host,
        &program,
        first.map(Path::new),
        data.as_deref().map(Path::new),
    );
    findings.extend(
        dangers
            .into_iter()
            .map(|(outcome, danger)| Finding::new("safety", outcome, danger.trim_end())),
    );
    findings
}
