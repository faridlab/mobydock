//! `service` on a pretend machine: the files it writes and removes, and what it asks of the system.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a panic here is the failure report"
)]

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::io;
use std::num::NonZeroU16;
use std::path::{Path, PathBuf};
use std::time::Duration;

use orcargo::asker::Asker;
use orcargo::machine::{Files, Machine, Output, RunError};
use orcargo::report::Outcome;
use orcargo::service::{self, Host, ServiceError, System};
use orcargo::trust::{Entry, Kind};
use orcargo::update::Person;

const SOCKET: &str = "/etc/systemd/system/orcargo.socket";
const SERVICE: &str = "/etc/systemd/system/orcargo.service";
const AGENT: &str = "/home/ann/Library/LaunchAgents/io.github.faridlab.orcargo.plist";

/// Files in memory, and a systemd and launchd that remember what they were told.
#[derive(Default)]
struct World {
    files: RefCell<BTreeMap<PathBuf, String>>,
    /// Commands that change something, in order.
    told: RefCell<Vec<String>>,
    active: Cell<bool>,
    enabled: Cell<bool>,
    loaded: Cell<bool>,
    /// The service ends as soon as it starts.
    broken: Cell<bool>,
    /// The system's programs give no answer.
    mute: Cell<bool>,
    port_taken: Cell<bool>,
    lingers: Cell<bool>,
    /// Names whose owner, group or rights are not those of root with 755.
    rights: RefCell<BTreeMap<PathBuf, (u32, u32, u32)>>,
    /// Programs that were asked for their version.
    started: RefCell<Vec<String>>,
}

impl World {
    fn new() -> Self {
        let world = Self::default();
        for path in ["/run/systemd/system", "/usr/bin/docker"] {
            world.put(path, "");
        }
        world.put("/usr/local/bin/orcargo", "");
        world
    }

    fn put(&self, path: &str, text: &str) {
        self.files.borrow_mut().insert(path.into(), text.to_owned());
    }

    fn file(&self, path: &str) -> Option<String> {
        self.files.borrow().get(Path::new(path)).cloned()
    }

    /// Gives a name another owner, group and rights.
    fn own(&self, path: &str, owner: u32, group: u32, mode: u32) {
        self.rights
            .borrow_mut()
            .insert(path.into(), (owner, group, mode));
    }

    fn told(&self) -> Vec<String> {
        std::mem::take(&mut self.told.borrow_mut())
    }
}

impl Machine for World {
    fn run(&self, program: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
        if self.mute.get() {
            return Err(RunError::Missing(program.to_owned()));
        }
        let answer = |success, stdout: &str| {
            Ok(Output {
                success,
                stdout: format!("{stdout}\n"),
                stderr: String::new(),
            })
        };
        let line = format!("{program} {}", args.join(" "));
        let words: Vec<&str> = args
            .iter()
            .copied()
            .filter(|word| *word != "--user")
            .collect();
        match (program, words.first().copied()) {
            ("systemctl", Some("is-active")) => {
                let up = self.active.get() && !(self.broken.get() && words[1].ends_with("service"));
                answer(up, if up { "active" } else { "inactive" })
            }
            ("systemctl", Some("is-enabled")) => {
                let on = self.enabled.get();
                answer(on, if on { "enabled" } else { "disabled" })
            }
            ("systemctl", Some("show-environment")) => answer(true, ""),
            ("loginctl", _) => answer(true, if self.lingers.get() { "yes" } else { "no" }),
            ("launchctl", Some("print")) => Ok(Output {
                success: self.loaded.get(),
                stdout: "  state = running\n".to_owned(),
                stderr: "Could not find service".to_owned(),
            }),
            (_, Some("--version")) => {
                self.started.borrow_mut().push(program.to_owned());
                answer(true, "orcargo 9.9.9")
            }
            _ => {
                match words.first().copied() {
                    Some("enable") => self.enabled.set(true),
                    Some("disable") => self.enabled.set(false),
                    Some("start") => self.active.set(true),
                    Some("stop") => self.active.set(false),
                    Some("bootstrap") => self.loaded.set(true),
                    Some("bootout") => self.loaded.set(false),
                    _ => {}
                }
                self.told.borrow_mut().push(line);
                answer(true, "")
            }
        }
    }

    fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
        unreachable!()
    }

    fn step(&self, _: &str, _: &[(&str, &str)], _: &mut dyn FnMut(&str)) -> Result<bool, RunError> {
        unreachable!()
    }

    fn read(&self, path: &Path) -> io::Result<String> {
        self.files
            .borrow()
            .get(path)
            .cloned()
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }

    fn replace(&self, path: &Path, text: &str) -> io::Result<()> {
        assert!(self.exists(path), "replaces a file that is not there");
        self.files
            .borrow_mut()
            .insert(path.to_owned(), text.to_owned());
        Ok(())
    }

    fn create(&self, path: &Path, text: &str) -> io::Result<()> {
        assert!(!self.exists(path), "writes over a file");
        self.files
            .borrow_mut()
            .insert(path.to_owned(), text.to_owned());
        Ok(())
    }

    fn list(&self, _: &Path) -> io::Result<Vec<String>> {
        unreachable!()
    }

    fn append(&self, _: &Path, _: &str) -> io::Result<()> {
        unreachable!()
    }

    fn has_variable(&self, _: &str) -> bool {
        false
    }

    fn locked(&self, _: &Path) -> bool {
        false
    }

    fn wait(&self, _: Duration) {}

    fn exists(&self, path: &Path) -> bool {
        self.files.borrow().contains_key(path)
    }

    fn port_in_use(&self, _: &str, _: u16) -> bool {
        self.port_taken.get()
    }

    fn now(&self) -> u64 {
        0
    }
}

impl Files for World {
    fn make_folder(&self, _: &Path) -> io::Result<()> {
        Ok(())
    }

    fn remove(&self, path: &Path) -> io::Result<()> {
        self.files
            .borrow_mut()
            .remove(path)
            .map(drop)
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }

    /// Links are files here whose text starts with `-> `.
    fn real_path(&self, path: &Path) -> io::Result<PathBuf> {
        let text = self.read(path)?;
        Ok(text
            .strip_prefix("-> ")
            .map_or_else(|| path.to_owned(), PathBuf::from))
    }

    /// What has no file of its own is a folder, when a file is in it or it was given rights.
    fn entry(&self, path: &Path) -> io::Result<Entry> {
        let files = self.files.borrow();
        let rights = self.rights.borrow().get(path).copied();
        let kind = match files.get(path) {
            Some(text) => text
                .strip_prefix("-> ")
                .map_or(Kind::File, |target| Kind::Link(target.into())),
            None if rights.is_some() || files.keys().any(|file| file.starts_with(path)) => {
                Kind::Folder
            }
            None => return Err(io::ErrorKind::NotFound.into()),
        };
        let (owner, group, mode) = rights.unwrap_or((0, 0, 0o755));
        Ok(Entry {
            owner,
            group,
            mode,
            kind,
        })
    }
}

#[derive(Default)]
struct Answers {
    no: bool,
    shown: String,
    asked: u32,
}

impl Person for Answers {
    fn asker(&self) -> Option<Asker> {
        None
    }

    fn show(&mut self, line: &str) {
        self.shown.push_str(line);
        self.shown.push('\n');
    }

    fn agrees(&mut self, _: &str) -> bool {
        self.asked += 1;
        !self.no
    }
}

fn host(system: System, user: u32) -> Host {
    Host {
        system,
        user,
        home: "/home/ann".into(),
        config_home: None,
        path: vec!["relative".into(), "/usr/bin".into()],
        program: "/usr/local/bin/orcargo".into(),
        data: "/var/lib/orcargo".into(),
        carried: Vec::new(),
        passphrase: false,
    }
}

fn install(host: &Host, world: &World, port: u16) -> Result<Answers, ServiceError> {
    let mut person = Answers::default();
    let port = NonZeroU16::new(port).unwrap();
    service::install(host, world, &mut person, port, false)?;
    Ok(person)
}

fn remove(host: &Host, world: &World) -> Answers {
    let mut person = Answers::default();
    service::remove(host, world, &mut person).unwrap();
    person
}

#[test]
fn install_writes_both_units_and_starts_the_socket_first() {
    let (host, world) = (host(System::Linux, 0), World::new());
    let person = install(&host, &world, 7410).unwrap();
    let socket = world.file(SOCKET).unwrap();
    assert!(
        socket.contains("\nListenStream=127.0.0.1:7410\n"),
        "{socket}"
    );
    let service = world.file(SERVICE).unwrap();
    for line in [
        "ExecStart=\"/usr/local/bin/orcargo\" serve --port 7410",
        "User=root",
        "KillMode=process",
        "Restart=always",
        "StartLimitIntervalSec=0",
        "Environment=\"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\"",
        "WantedBy=multi-user.target",
    ] {
        assert!(service.lines().any(|one| one == line), "{line}\n{service}");
    }
    // What was shown is what was written.
    assert!(person.shown.contains(&socket) && person.shown.contains(&service));
    // Nobody sees the panel's own terminal, so the way to the first account is told here.
    assert!(
        person.shown.contains("run `orcargo setup-link` as root."),
        "{}",
        person.shown
    );
    assert_eq!(
        world.told(),
        [
            "systemctl daemon-reload",
            "systemctl enable orcargo.socket orcargo.service",
            "systemctl stop orcargo.service orcargo.socket",
            "systemctl start orcargo.socket",
            "systemctl start orcargo.service",
        ]
    );
}

#[test]
fn the_same_again_does_nothing_and_a_new_port_replaces() {
    let (host, world) = (host(System::Linux, 0), World::new());
    install(&host, &world, 7410).unwrap();
    world.told();
    // Our own socket holds the port now.
    world.port_taken.set(true);
    let person = install(&host, &world, 7410).unwrap();
    assert!(person.shown.contains("Nothing to do"), "{}", person.shown);
    assert_eq!((person.asked, world.told()), (0, Vec::<String>::new()));
    // Stopped by hand: the same files, started again.
    world.active.set(false);
    world.port_taken.set(false);
    install(&host, &world, 7410).unwrap();
    assert!(world.active.get());
    world.told();
    install(&host, &world, 8000).unwrap();
    assert!(world.file(SOCKET).unwrap().contains("127.0.0.1:8000"));
    assert!(world.file(SERVICE).unwrap().contains("--port 8000"));
    assert!(world
        .told()
        .contains(&"systemctl stop orcargo.service orcargo.socket".to_owned()));
}

#[test]
fn nothing_is_changed_without_a_yes_or_when_something_stands_in_the_way() {
    let host = host(System::Linux, 0);
    let unchanged = |world: &World| {
        assert_eq!(world.told(), Vec::<String>::new());
        assert!(world.file(SERVICE).is_none());
    };

    let world = World::new();
    let mut person = Answers {
        no: true,
        ..Answers::default()
    };
    let port = NonZeroU16::MIN;
    let error = service::install(&host, &world, &mut person, port, false).unwrap_err();
    assert!(matches!(error, ServiceError::NotAgreed), "{error}");
    unchanged(&world);

    let world = World::new();
    world.put(SOCKET, "[Socket]\nListenStream=80\n");
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::Foreign(_)), "{error}");
    unchanged(&world);

    let world = World::new();
    world.port_taken.set(true);
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::PortTaken(7410)), "{error}");
    unchanged(&world);

    let world = World::new();
    world
        .files
        .borrow_mut()
        .remove(Path::new("/usr/bin/docker"));
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::NoDocker), "{error}");
    unchanged(&world);
}

#[test]
fn a_docker_in_an_unusual_folder_comes_first_in_the_path() {
    let (mut host, world) = (host(System::Linux, 0), World::new());
    world.put("/opt/docker/bin/docker", "");
    host.path.insert(0, "/opt/docker/bin".into());
    install(&host, &world, 7410).unwrap();
    let service = world.file(SERVICE).unwrap();
    assert!(
        service.contains("PATH=/opt/docker/bin:/usr/local/sbin:"),
        "{service}"
    );
}

#[test]
fn a_panel_that_ends_at_once_is_said() {
    let (host, world) = (host(System::Linux, 0), World::new());
    world.broken.set(true);
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(
        error.to_string().contains("journalctl -u orcargo.service"),
        "{error}"
    );
}

#[test]
fn remove_takes_away_only_what_install_made() {
    let (host, world) = (host(System::Linux, 0), World::new());
    world.put("/var/lib/orcargo/orcargo.db", "list");
    install(&host, &world, 7410).unwrap();
    world.told();
    let person = remove(&host, &world);
    assert!(world.file(SOCKET).is_none() && world.file(SERVICE).is_none());
    assert_eq!(
        world.file("/var/lib/orcargo/orcargo.db").as_deref(),
        Some("list")
    );
    assert!(person.shown.contains("stays"), "{}", person.shown);
    assert_eq!(
        world.told(),
        [
            "systemctl stop orcargo.socket orcargo.service",
            "systemctl disable orcargo.socket orcargo.service",
            "systemctl daemon-reload",
        ]
    );
    // Somebody else's file, and nothing of ours.
    world.put(SERVICE, "[Service]\n");
    let person = remove(&host, &world);
    assert_eq!((person.asked, world.told()), (0, Vec::<String>::new()));
    assert_eq!(world.file(SERVICE).as_deref(), Some("[Service]\n"));
}

#[test]
fn a_user_gets_a_user_service_and_is_told_about_lingering() {
    let (host, world) = (host(System::Linux, 1000), World::new());
    let person = install(&host, &world, 7410).unwrap();
    let service = world
        .file("/home/ann/.config/systemd/user/orcargo.service")
        .unwrap();
    assert!(service.contains("WantedBy=default.target"), "{service}");
    assert!(!service.contains("User="), "{service}");
    assert!(person.shown.contains("loginctl enable-linger"));
    let told = world.told();
    assert!(
        told.iter()
            .all(|line| line.starts_with("systemctl --user ")),
        "{told:?}"
    );
    let report = service::status(&host, &world).unwrap();
    assert_eq!(report.outcome, Outcome::Warn, "{}", report.text());
    world.lingers.set(true);
    let report = service::status(&host, &world).unwrap();
    assert_eq!(report.outcome, Outcome::Ok, "{}", report.text());
}

#[test]
fn status_says_what_it_sees_and_unknown_for_what_it_cannot() {
    let (host, world) = (host(System::Linux, 0), World::new());
    let report = service::status(&host, &world).unwrap();
    assert_eq!(report.outcome, Outcome::Fail);
    assert!(
        report.text().contains("orcargo service install"),
        "{}",
        report.text()
    );

    install(&host, &world, 7410).unwrap();
    let report = service::status(&host, &world).unwrap();
    let text = report.text();
    assert_eq!(report.outcome, Outcome::Ok, "{text}");
    for part in [
        "127.0.0.1:7410",
        "/usr/local/bin/orcargo (orcargo 9.9.9)",
        "journalctl -u",
    ] {
        assert!(text.contains(part), "{part}\n{text}");
    }

    world.active.set(false);
    let report = service::status(&host, &world).unwrap();
    assert_eq!(report.outcome, Outcome::Fail, "{}", report.text());

    world.mute.set(true);
    let report = service::status(&host, &world).unwrap();
    assert_eq!(report.outcome, Outcome::Unknown, "{}", report.text());
}

#[test]
fn a_mac_gets_an_agent_of_the_user() {
    let (mut host, world) = (host(System::Mac, 501), World::new());
    host.carried = vec![("ORCARGO_DATA", "/home/ann/data".to_owned())];
    install(&host, &world, 7410).unwrap();
    let agent = world.file(AGENT).unwrap();
    for part in [
        "<string>/usr/local/bin/orcargo</string>",
        "<string>/opt/homebrew/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin</string>",
        "<key>ORCARGO_DATA</key>",
        "<key>AbandonProcessGroup</key>",
        "<string>/home/ann/Library/Logs/orcargo.log</string>",
    ] {
        assert!(agent.contains(part), "{part}\n{agent}");
    }
    assert_eq!(
        world.told(),
        [format!("launchctl bootstrap gui/501 {AGENT}")]
    );
    assert_eq!(service::status(&host, &world).unwrap().outcome, Outcome::Ok);
    install(&host, &world, 7410).unwrap();
    assert_eq!(world.told(), Vec::<String>::new());
    install(&host, &world, 8000).unwrap();
    assert_eq!(
        world.told(),
        [
            "launchctl bootout gui/501/io.github.faridlab.orcargo".to_owned(),
            format!("launchctl bootstrap gui/501 {AGENT}"),
        ]
    );
    remove(&host, &world);
    assert!(world.file(AGENT).is_none());
    assert!(!world.loaded.get());

    host.user = 0;
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::MacRoot), "{error}");
}

#[test]
fn without_systemd_it_says_so_and_still_shows_the_units() {
    let (host, world) = (host(System::Linux, 0), World::new());
    world
        .files
        .borrow_mut()
        .remove(Path::new("/run/systemd/system"));
    let error = install(&host, &world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::NoSystemd), "{error}");
    assert!(matches!(
        service::status(&host, &world),
        Err(ServiceError::NoSystemd)
    ));
    let mut person = Answers::default();
    let port = NonZeroU16::new(7410).unwrap();
    service::install(&host, &world, &mut person, port, true).unwrap();
    assert!(person.shown.contains("ListenStream=127.0.0.1:7410"));
    assert_eq!((person.asked, world.told()), (0, Vec::<String>::new()));
    assert!(world.file(SERVICE).is_none());
}

#[test]
fn the_unit_names_the_link_of_homebrew_not_the_folder_of_the_version() {
    let (mut host, world) = (host(System::Linux, 0), World::new());
    let real = "/brew/Cellar/orcargo/1.0.0/bin/orcargo";
    world.put(real, "");
    world.put("/brew/bin/orcargo", &format!("-> {real}"));
    host.program = real.into();
    install(&host, &world, 7410).unwrap();
    let service = world.file(SERVICE).unwrap();
    assert!(
        service.contains("ExecStart=\"/brew/bin/orcargo\" serve"),
        "{service}"
    );
}

/// Root's service, and the service of user 1000.
const BOTH: [u32; 2] = [0, 1000];

fn refused(host: &Host, world: &World) -> String {
    let error = install(host, world, 7410).err().unwrap();
    assert!(matches!(error, ServiceError::Replaceable(_)), "{error}");
    assert_eq!(world.told(), Vec::<String>::new());
    error.to_string()
}

#[test]
fn a_program_of_another_owner_or_that_a_group_can_write_is_refused() {
    for user in BOTH {
        let host = host(System::Linux, user);
        for (path, owner, mode, why) in [
            (
                "/usr/local/bin/orcargo",
                2000,
                0o755,
                "belongs to user number 2000",
            ),
            ("/usr/local", 2000, 0o755, "belongs to user number 2000"),
            ("/usr/local/bin", 0, 0o775, "can write /usr/local/bin"),
            (
                "/usr/local/bin/orcargo",
                0,
                0o757,
                "can write /usr/local/bin/orcargo",
            ),
            ("/usr", 0, 0o1777, "everybody can write in /usr"),
        ] {
            let world = World::new();
            world.own(path, owner, 50, mode);
            let said = refused(&host, &world);
            assert!(said.contains(why), "{user}: {said}");
        }
        // Root's own, and for a user also their own.
        let world = World::new();
        world.own("/usr/local/bin/orcargo", user, user, 0o755);
        install(&host, &world, 7410).unwrap();
    }
    // What belongs to the user who installs is not good enough for root's service.
    let world = World::new();
    world.own("/usr/local/bin/orcargo", 1000, 1000, 0o755);
    let said = refused(&host(System::Linux, 0), &world);
    assert!(said.contains("not only root"), "{said}");
    assert!(said.contains("chown root:root"), "{said}");
    // One that is elsewhere is copied there.
    let mut elsewhere = host(System::Linux, 0);
    elsewhere.program = "/home/ann/orcargo".into();
    world.put("/home/ann/orcargo", "");
    world.own("/home/ann", 1000, 1000, 0o700);
    let said = refused(&elsewhere, &world);
    assert!(
        said.contains("install -m 755 /home/ann/orcargo /usr/local/bin/orcargo"),
        "{said}"
    );
}

#[test]
fn a_link_into_a_folder_that_others_can_write_is_refused() {
    for user in BOTH {
        let mut host = host(System::Linux, user);
        host.program = "/usr/bin/orcargo".into();
        let world = World::new();
        world.put("/usr/bin/orcargo", "-> ../../srv/tools/orcargo");
        world.put("/srv/tools/orcargo", "");
        install(&host, &world, 7410).unwrap();
        world.told();
        world.own("/srv/tools", 0, 50, 0o775);
        let said = refused(&host, &world);
        assert!(said.contains("can write /srv/tools"), "{said}");
    }
}

#[test]
fn only_a_user_of_a_mac_accepts_what_the_administrators_can_write() {
    let mac = host(System::Mac, 501);
    let world = World::new();
    world.own("/usr/local/bin", 501, 80, 0o775);
    install(&mac, &world, 7410).unwrap();
    // Another group, or everybody, is not accepted.
    for (group, mode) in [(20, 0o775), (80, 0o777)] {
        let world = World::new();
        world.own("/usr/local/bin", 501, group, mode);
        refused(&mac, &world);
    }
    // Linux has no such group.
    let world = World::new();
    world.own("/usr/local/bin", 1000, 80, 0o775);
    refused(&host(System::Linux, 1000), &world);
}

#[test]
fn an_unusual_docker_and_a_named_data_folder_are_checked_too() {
    for user in BOTH {
        let mut host = host(System::Linux, user);
        host.path = vec!["/opt/tools".into()];
        host.data = "/srv/data".into();
        host.carried = vec![("ORCARGO_DATA", "/srv/data".to_owned())];
        let world = World::new();
        world.put("/opt/tools/docker", "");
        world.put("/srv/data/orcargo.db", "");
        install(&host, &world, 7410).unwrap();
        world.told();
        world.own("/opt/tools", 2000, 2000, 0o755);
        world.own("/srv/data", 0, 50, 0o770);
        let said = refused(&host, &world);
        assert!(said.contains("replace `docker`"), "{said}");
        assert!(said.contains("replace the data folder"), "{said}");
        // `--print` shows the files and says the same.
        let mut person = Answers::default();
        let port = NonZeroU16::new(7410).unwrap();
        service::install(&host, &world, &mut person, port, true).unwrap();
        assert!(person.shown.contains("ExecStart="), "{}", person.shown);
        assert!(person.shown.contains("WARNING"), "{}", person.shown);
    }
}

#[test]
fn status_tells_of_what_became_replaceable_and_does_not_start_that_program() {
    for user in BOTH {
        let (host, world) = (host(System::Linux, user), World::new());
        world.lingers.set(true);
        install(&host, &world, 7410).unwrap();
        world.own("/usr/local/bin/orcargo", 2000, 2000, 0o755);
        let report = service::status(&host, &world).unwrap();
        let text = report.text();
        assert_eq!(report.outcome, Outcome::Fail, "{text}");
        assert!(text.contains("belongs to user number 2000"), "{text}");
        assert!(!text.contains("9.9.9"), "{text}");
        assert_eq!(*world.started.borrow(), Vec::<String>::new());
    }
}

#[test]
fn a_user_is_pointed_to_the_service_of_the_whole_machine() {
    let world = World::new();
    install(&host(System::Linux, 0), &world, 7410).unwrap();
    let text = service::status(&host(System::Linux, 1000), &world)
        .unwrap()
        .text();
    assert!(text.contains("`sudo orcargo service status`"), "{text}");
    assert!(!text.contains("service install"), "{text}");
}
