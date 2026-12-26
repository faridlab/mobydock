//! `orcargo serve`: the page and the alerts for every stack of the list, in one program.
//!
//! The list is read again while it runs. Every watched stack has a thread of its own, so one that
//! hangs, breaks or panics stops nothing else. Every thread sleeps until there is something to do.

use std::io::{self, Write as _};
use std::net::TcpListener;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, PoisonError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::accounts::Accounts;
use crate::addresses::AddressBook;
use crate::config::Stack;
use crate::http::{self, Identity};
use crate::lock;
use crate::machine::Machine;
use crate::panel::{Launch, Panel, Site};
use crate::stacks::{self, Listed};
use crate::store::{Number, Store, StoreError};
use crate::text::ProgramText;
use crate::watch::{self, Watcher};

/// How often the list and its settings files are read again.
pub const REREAD: Duration = Duration::from_secs(5);
/// How long a stack that cannot be watched waits for the next try.
const RETRY: Duration = Duration::from_secs(30);
/// How long the alerts may take to finish what they do when the program is told to stop. A message
/// that was not sent waits in its file for the next start.
const LAST: Duration = Duration::from_secs(3);

/// What `serve` needs besides its socket and the answer to "who is this?".
pub struct Options {
    /// The data folder that holds the list.
    pub data: PathBuf,
    /// How often the list is read again.
    pub reread: Duration,
    /// How a change is started.
    pub launch: Launch,
    /// The accounts, when people sign in here.
    pub accounts: Option<Arc<Accounts>>,
    /// Who opened the port.
    pub port: Port,
    /// What runs when it is told to stop, before its port closes.
    pub stopping: Box<dyn FnOnce() + Send>,
    /// Keeps the gateway up to date, on a thread of its own.
    pub gateway: Option<Gateway>,
    /// The names of the stacks, as the page asks for them.
    pub addresses: Option<Box<dyn AddressBook>>,
}

/// What the thread of the gateway wakes up for, besides the time.
#[derive(Debug, PartialEq, Eq)]
pub enum Wake {
    /// Docker said that a container or a network came or went.
    Happened,
    /// The program that says so has ended.
    Ended,
    /// `serve` stops.
    Stop,
}

/// Runs until it is woken with [`Wake::Stop`]. It gets what wakes it, how to wake itself, and where
/// to write what it did.
pub type Gateway =
    Box<dyn FnOnce(&mpsc::Receiver<Wake>, &mpsc::Sender<Wake>, &mut dyn FnMut(&str)) + Send>;

/// Who opened the port that is served.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Port {
    /// The system did, and keeps it while this program is down.
    System,
    /// This program did. While it was down, another one could have held the port and received what a
    /// browser sent.
    Own,
}

/// Serves the page on a socket that already listens, and watches the stacks, until the program gets
/// `SIGTERM` or `SIGINT`. A change that runs is a program of its own and goes on.
///
/// # Errors
/// When the server cannot start.
pub fn run<M>(
    listener: TcpListener,
    identity: impl Identity,
    options: Options,
    machine: impl Fn(&Stack) -> M + Send + 'static,
) -> io::Result<()>
where
    M: Machine + Send + Sync + 'static,
{
    let Options {
        data,
        reread,
        launch,
        accounts,
        port,
        stopping,
        gateway,
        addresses,
    } = options;
    // Before the first request is answered: another program could have held the port while this one
    // was down, and received the sessions that browsers sent.
    if let Some(accounts) = &accounts {
        accounts
            .start(port == Port::Own)
            .map_err(io::Error::other)?;
    }
    let panel = Panel::listed(Vec::new(), &machine, launch).names_in(data.clone());
    let panel = Arc::new(match addresses {
        Some(addresses) => panel.with_addresses(addresses),
        None => panel,
    });
    let (stop, stopped) = mpsc::channel::<()>();
    let supervisor = {
        let panel = panel.clone();
        std::thread::Builder::new()
            .name("alerts".to_owned())
            .spawn(move || supervise(&data, &panel, &machine, reread, &stopped))?
    };
    let gateway = gateway
        .map(|follow| {
            let (tell, wake) = mpsc::channel();
            let own = tell.clone();
            std::thread::Builder::new()
                .name("gateway".to_owned())
                .spawn(move || follow(&wake, &own, &mut |line| log(&format!("gateway: {line}"))))
                .map(|thread| (tell, thread))
        })
        .transpose()?;
    let result = http::serve_until_signal(listener, panel, identity, accounts, stopping);
    drop(stop);
    if let Some((tell, thread)) = gateway {
        // It has ended already when nobody listens.
        drop(tell.send(Wake::Stop));
        // It stops the program it follows; a command of Docker that hangs is not waited for.
        finish(&thread);
    }
    // It ends every watcher before it ends itself. Its panic was written by the hook.
    drop(supervisor.join());
    result
}

/// Waits a little for a thread that was told to end.
fn finish(thread: &JoinHandle<()>) {
    let until = Instant::now() + LAST;
    while !thread.is_finished() && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The thread that watches one stack.
struct Watching<M> {
    site: Arc<Site<M>>,
    /// Dropped to end it.
    stop: Option<mpsc::Sender<()>>,
    thread: JoinHandle<()>,
}

/// Reads the list again and again, and keeps one watcher for every stack that wants one.
fn supervise<M>(
    data: &Path,
    panel: &Panel<M>,
    machine: &dyn Fn(&Stack) -> M,
    reread: Duration,
    stopped: &mpsc::Receiver<()>,
) where
    M: Machine + Send + Sync + 'static,
{
    let mut watchers: Vec<Watching<M>> = Vec::new();
    let mut said = None;
    loop {
        match read(data) {
            Ok(list) => {
                panel.update(list, machine);
                said = None;
            }
            // What was known stays; said once.
            Err(error) => {
                let error = error.to_string();
                if said.as_ref() != Some(&error) {
                    log(&format!("cannot read the list of stacks: {error}"));
                    said = Some(error);
                }
            }
        }
        keep(&mut watchers, &panel.sites(), data);
        if !matches!(stopped.recv_timeout(reread), Err(RecvTimeoutError::Timeout)) {
            break;
        }
    }
    for watching in &mut watchers {
        watching.stop = None;
    }
    let until = Instant::now() + LAST;
    while watchers.iter().any(|one| !one.thread.is_finished()) && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn read(data: &Path) -> Result<Vec<Listed>, StoreError> {
    match Store::existing(data)? {
        Some(store) => stacks::listed(&store),
        None => Ok(Vec::new()),
    }
}

/// Ends the watchers of stacks that are gone or changed, and starts those that are missing.
fn keep<M>(watchers: &mut Vec<Watching<M>>, sites: &[Arc<Site<M>>], data: &Path)
where
    M: Machine + Send + Sync + 'static,
{
    for watching in watchers.iter_mut() {
        if !sites.iter().any(|site| Arc::ptr_eq(site, &watching.site)) {
            watching.stop = None;
        }
    }
    // One that still runs keeps its place: it holds the lock of its stack until it ends.
    watchers.retain(|watching| !watching.thread.is_finished());
    for site in sites {
        let wanted = site
            .ready
            .as_ref()
            .is_ok_and(|ready| ready.stack.settings.watch.is_some());
        if !wanted || watchers.iter().any(|one| one.site.number == site.number) {
            continue;
        }
        let (stop, stopped) = mpsc::channel();
        let theirs = site.clone();
        let data = data.to_owned();
        let thread = std::thread::Builder::new()
            .name(format!("watch {}", site.number))
            .spawn(move || watch_one(&theirs, &stopped, &data));
        match thread {
            Ok(thread) => watchers.push(Watching {
                site: site.clone(),
                stop: Some(stop),
                thread,
            }),
            Err(error) => note(site, Some(&format!("cannot start watching: {error}"))),
        }
    }
}

/// Watches a stack until told to stop. What goes wrong is tried again later.
fn watch_one<M: Machine>(site: &Site<M>, stopped: &mpsc::Receiver<()>, data: &Path) {
    loop {
        // A panic ends this try only. The hook writes where it was.
        let why = catch_unwind(AssertUnwindSafe(|| look_until(site, stopped, data)))
            .unwrap_or_else(|_| Some("watching broke off".to_owned()));
        let Some(why) = why else { return };
        note(site, Some(&why));
        if !matches!(stopped.recv_timeout(RETRY), Err(RecvTimeoutError::Timeout)) {
            return;
        }
    }
}

/// Looks again and again. Gives nothing when told to stop, else why it cannot watch.
fn look_until<M: Machine>(
    site: &Site<M>,
    stopped: &mpsc::Receiver<()>,
    data: &Path,
) -> Option<String> {
    let ready = site.ready.as_ref().ok()?;
    let every = ready.stack.settings.watch.as_ref()?.every.0;
    let mut watcher = match Watcher::new(&ready.stack, &ready.machine) {
        Ok(watcher) => watcher.names_in(data.to_owned()),
        Err(error) => return Some(error.to_string()),
    };
    let _lock = match lock::hold(
        &ready.stack,
        &watch::lock_file(&ready.stack),
        "another orcargo watches this environment already",
    ) {
        Ok(lock) => lock,
        Err(error) => return Some(error.to_string()),
    };
    note(site, None);
    loop {
        for line in watcher.look() {
            log(&format!(
                "{} {} {}: {line}",
                site.number, site.name, site.environment
            ));
        }
        if !matches!(stopped.recv_timeout(every), Err(RecvTimeoutError::Timeout)) {
            return None;
        }
    }
}

/// Keeps why a stack is not watched, for the page, and says it once.
fn note<M>(site: &Site<M>, why: Option<&str>) {
    let why = why.map(ProgramText::from);
    let mut trouble = site.trouble.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(why) = why.as_ref().filter(|why| trouble.as_ref() != Some(why)) {
        let Number(number) = site.number;
        log(&format!(
            "{number} {} {}: not watched: {why}",
            site.name, site.environment
        ));
    }
    *trouble = why;
}

/// A log that is gone must not stop the alerts.
fn log(line: &str) {
    drop(writeln!(std::io::stdout(), "{line}"));
}
