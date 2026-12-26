//! The only door to the machine: programs, files, ports and the clock.

use std::fs::OpenOptions;
use std::io::{BufRead as _, BufReader, Read, Write as _};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream, ToSocketAddrs, UdpSocket};
use std::os::unix::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use thiserror::Error;

use crate::trust::Entry;

/// What a program left behind.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Output {
    /// Whether it ended with exit code 0.
    pub success: bool,
    /// What it wrote as its result.
    pub stdout: String,
    /// What it wrote as messages.
    pub stderr: String,
}

/// Why a program gave no result.
#[derive(Debug, Error)]
pub enum RunError {
    /// It is not installed.
    #[error("`{0}` is not installed")]
    Missing(String),
    /// It took too long and was stopped.
    #[error("`{program}` gave no answer within {} seconds", .limit.as_secs())]
    TooSlow {
        /// The program.
        program: String,
        /// How long it had.
        limit: Duration,
    },
    /// It could not be started or read.
    #[error("`{program}` could not run: {source}")]
    Failed {
        /// The program.
        program: String,
        /// What went wrong.
        source: std::io::Error,
    },
}

/// What the checks need from the machine they run on.
pub trait Machine {
    /// Runs a program and waits for it, at most `limit`.
    ///
    /// # Errors
    /// When the program is missing, too slow or cannot run. A failing exit code is not an error.
    fn run(&self, program: &str, args: &[&str], limit: Duration) -> Result<Output, RunError>;

    /// The same, for a program that also reads a short text. Other users of the machine can see the
    /// arguments of a program, not this text.
    ///
    /// # Errors
    /// As `run`.
    fn feed(
        &self,
        program: &str,
        args: &[&str],
        input: &str,
        limit: Duration,
    ) -> Result<Output, RunError>;

    /// Runs one line of the settings file and shows what it writes while it runs. It has no time
    /// limit: stopping a slow migration halfway does more harm than waiting for it.
    ///
    /// # Errors
    /// When it cannot run. A failing exit code is not an error.
    fn step(
        &self,
        line: &str,
        variables: &[(&str, &str)],
        show: &mut dyn FnMut(&str),
    ) -> Result<bool, RunError>;

    /// The text of a file.
    ///
    /// # Errors
    /// When the file cannot be read.
    fn read(&self, path: &Path) -> std::io::Result<String>;

    /// Replaces the text of a file in one move, so a crash leaves the old or the new text, never half.
    /// The file keeps its owner and its rights.
    ///
    /// # Errors
    /// When the file cannot be written.
    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()>;

    /// Writes a new file, and never over anything that has its name already, a broken link included.
    ///
    /// # Errors
    /// `AlreadyExists` when the name is taken, or why the file cannot be written.
    fn create(&self, path: &Path, text: &str) -> std::io::Result<()>;

    /// Makes a new directory for its owner only. Its parent must already exist.
    ///
    /// # Errors
    /// When the name is taken or the directory cannot be made.
    fn create_private_folder(&self, _path: &Path) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }

    /// Writes a new file that only its owner can read, even when moved outside its folder.
    ///
    /// # Errors
    /// As [`Self::create`].
    fn create_private(&self, _path: &Path, _text: &str) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }

    /// The names of the files in a folder, in order. A name that is not UTF-8 is left out.
    ///
    /// # Errors
    /// When the folder cannot be read.
    fn list(&self, folder: &Path) -> std::io::Result<Vec<String>>;

    /// Adds a line to a file that only its owner may read, and waits until it is on the disk.
    ///
    /// # Errors
    /// When the file cannot be written.
    fn append(&self, path: &Path, line: &str) -> std::io::Result<()>;

    /// Whether this program itself was started with a variable of this name.
    fn has_variable(&self, name: &str) -> bool;

    /// Whether another program holds this file locked now.
    fn locked(&self, path: &Path) -> bool;

    /// Holds a file against other programs until the answer is dropped, or this program ends; waits
    /// at most `wait` for one that holds it. Nothing when it stays held. A pretend machine has no
    /// other programs, so there it always works.
    ///
    /// # Errors
    /// When the file cannot be opened or locked.
    fn hold(&self, _path: &Path, _wait: Duration) -> std::io::Result<Option<Held>> {
        Ok(Some(Box::new(())))
    }

    /// Lets time pass.
    fn wait(&self, time: Duration);

    /// Whether a path exists on this machine.
    fn exists(&self, path: &Path) -> bool;

    /// Whether something answers on this port.
    fn port_in_use(&self, host: &str, port: u16) -> bool;

    /// Seconds since 1970.
    fn now(&self) -> u64;

    /// Every address this machine's resolver gives for a name, `A` and `AAAA`. It has no time limit
    /// of its own, so it is asked on a thread that nothing waits for without end.
    ///
    /// # Errors
    /// Why the name has no answer, or that this machine cannot be asked.
    fn resolve(&self, _name: &str) -> Result<Vec<IpAddr>, String> {
        Err("cannot ask DNS".to_owned())
    }

    /// The address this machine would send from to reach `to`. It is `to` itself when that is an
    /// address of this machine. Nothing is sent.
    fn source_address(&self, _to: IpAddr) -> Option<IpAddr> {
        None
    }
}

/// A file that is held until this is dropped.
pub type Held = Box<dyn Send>;

/// What `serve` needs besides, to hear what happens: a program that runs for as long as it is
/// wanted.
pub trait Follow: Machine {
    /// Starts a program and gives every line it writes to `line`, on another thread, and `None`
    /// once it has ended. Dropping what comes back stops the program.
    ///
    /// # Errors
    /// When it is missing or cannot be started.
    fn follow(
        &self,
        program: &str,
        args: &[&str],
        line: Box<dyn FnMut(Option<String>) + Send>,
    ) -> Result<Box<dyn Send>, RunError>;
}

/// What `service` needs besides, to add and take away files of its own.
pub trait Files: Machine {
    /// Makes a folder, and those above it that are missing.
    ///
    /// # Errors
    /// When it cannot be made.
    fn make_folder(&self, path: &Path) -> std::io::Result<()>;

    /// Removes one file.
    ///
    /// # Errors
    /// When it cannot be removed.
    fn remove(&self, path: &Path) -> std::io::Result<()>;

    /// Where a path leads, with no link left in it.
    ///
    /// # Errors
    /// When it leads nowhere.
    fn real_path(&self, path: &Path) -> std::io::Result<PathBuf>;

    /// Who owns a name and who may write it; a link is not followed.
    ///
    /// # Errors
    /// When the system cannot say.
    fn entry(&self, path: &Path) -> std::io::Result<Entry>;
}

/// A program to start. It gets the variables of this one, without the passphrase of the stored
/// secrets and without what tells of an inherited socket. Every program Orcargo starts begins here.
#[must_use]
pub fn program(name: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(name);
    command.env_remove(crate::secret::VARIABLE);
    for variable in crate::inherited::VARIABLES {
        command.env_remove(variable);
    }
    command
}

/// The machine this program runs on.
#[derive(Debug)]
pub struct Local {
    folder: PathBuf,
}

impl Local {
    /// Programs start in `folder`.
    #[must_use]
    pub fn new(folder: PathBuf) -> Self {
        Self { folder }
    }
}

/// Reads a stream on its own thread, so a full pipe never blocks the program.
fn collect(stream: Option<impl Read + Send + 'static>) -> mpsc::Receiver<std::io::Result<Vec<u8>>> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let result = stream.map_or(Ok(0), |mut stream| stream.read_to_end(&mut bytes));
        // Nobody listens any more after a timeout; the text is not needed then.
        drop(sender.send(result.map(|_| bytes)));
    });
    receiver
}

/// The longest a line of a followed program can be; what comes after it in the same line is dropped.
const LONGEST_FOLLOWED: u64 = 4096;

/// Sends the lines of a program that runs for as long as it is wanted, each at most
/// `LONGEST_FOLLOWED` long, so that one without an end does not fill the memory.
fn stream_short_lines(stream: Option<impl Read + Send + 'static>, sender: mpsc::Sender<String>) {
    std::thread::spawn(move || {
        let Some(stream) = stream else { return };
        let mut stream = BufReader::new(stream);
        loop {
            let mut line = Vec::new();
            // A stream that breaks ends the output, as its end does.
            let Ok(1..) = (&mut stream)
                .take(LONGEST_FOLLOWED)
                .read_until(b'\n', &mut line)
            else {
                return;
            };
            if line.last() == Some(&b'\n') {
                line.pop();
            } else if line.len() as u64 == LONGEST_FOLLOWED && stream.skip_until(b'\n').is_err() {
                return;
            }
            if sender
                .send(String::from_utf8_lossy(&line).into_owned())
                .is_err()
            {
                return;
            }
        }
    });
}

/// Sends every line of a stream as soon as it is there.
fn stream_lines(stream: Option<impl Read + Send + 'static>, sender: mpsc::Sender<String>) {
    std::thread::spawn(move || {
        let Some(stream) = stream else { return };
        for line in BufReader::new(stream).split(b'\n') {
            // A stream that breaks ends the output; the exit code still tells how the step went.
            let Ok(line) = line else { return };
            if sender
                .send(String::from_utf8_lossy(&line).into_owned())
                .is_err()
            {
                return;
            }
        }
    });
}

fn create_file(path: &Path, text: &str, mode: u32) -> std::io::Result<()> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(mode)
        .open(path)?;
    let written = file
        .write_all(text.as_bytes())
        .and_then(|()| file.sync_all());
    if written.is_err() {
        // Half a file would stand in the way of the next try.
        std::fs::remove_file(path)?;
    }
    written
}

impl Machine for Local {
    fn run(&self, program: &str, args: &[&str], limit: Duration) -> Result<Output, RunError> {
        self.feed(program, args, "", limit)
    }

    fn feed(
        &self,
        program: &str,
        args: &[&str],
        input: &str,
        limit: Duration,
    ) -> Result<Output, RunError> {
        let failed = |source| RunError::Failed {
            program: program.to_owned(),
            source,
        };
        let too_slow = || RunError::TooSlow {
            program: program.to_owned(),
            limit,
        };
        let end = Instant::now() + limit;
        let mut child = self::program(program)
            .args(args)
            .current_dir(&self.folder)
            .stdin(if input.is_empty() {
                Stdio::null()
            } else {
                Stdio::piped()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|source| match source.kind() {
                std::io::ErrorKind::NotFound if self.folder.is_dir() => {
                    RunError::Missing(program.to_owned())
                }
                _ => failed(source),
            })?;
        let stdout = collect(child.stdout.take());
        let stderr = collect(child.stderr.take());
        if let Some(mut stdin) = child.stdin.take() {
            let input = input.to_owned();
            // On its own thread: a program that does not read must not hold this one up. One that
            // stops early shows that in its exit code.
            std::thread::spawn(move || drop(stdin.write_all(input.as_bytes())));
        }

        let status = loop {
            if let Some(status) = child.try_wait().map_err(failed)? {
                break status;
            }
            if Instant::now() >= end {
                child.kill().map_err(failed)?;
                child.wait().map_err(failed)?;
                return Err(too_slow());
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        // A background child of the program can keep the pipe open, so this waits with a limit too.
        let text = |receiver: mpsc::Receiver<std::io::Result<Vec<u8>>>| {
            let left = end.saturating_duration_since(Instant::now());
            receiver
                .recv_timeout(left.max(Duration::from_secs(1)))
                .map_err(|_| too_slow())?
                .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
                .map_err(failed)
        };
        Ok(Output {
            success: status.success(),
            stdout: text(stdout)?,
            stderr: text(stderr)?,
        })
    }

    fn step(
        &self,
        line: &str,
        variables: &[(&str, &str)],
        show: &mut dyn FnMut(&str),
    ) -> Result<bool, RunError> {
        let failed = |source| RunError::Failed {
            program: "sh".to_owned(),
            source,
        };
        let mut child = self::program("sh")
            .args(["-c", line])
            .envs(variables.iter().copied())
            .current_dir(&self.folder)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(failed)?;
        let (sender, lines) = mpsc::channel();
        stream_lines(child.stdout.take(), sender.clone());
        stream_lines(child.stderr.take(), sender);
        let status = loop {
            match lines.recv_timeout(Duration::from_millis(50)) {
                Ok(line) => show(&line),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(status) = child.try_wait().map_err(failed)? {
                        break status;
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break child.wait().map_err(failed)?,
            }
        };
        while let Ok(line) = lines.try_recv() {
            show(&line);
        }
        Ok(status.success())
    }

    fn read(&self, path: &Path) -> std::io::Result<String> {
        std::fs::read_to_string(path)
    }

    fn replace(&self, path: &Path, text: &str) -> std::io::Result<()> {
        // Follow a link, so the link stays and the file behind it changes.
        let path = path.canonicalize()?;
        let old = std::fs::metadata(&path)?;
        let mut name = path.file_name().unwrap_or_default().to_owned();
        name.push(".orcargo-new");
        let new = path.with_file_name(name);
        // A file left by a crash could have other rights; start clean.
        match std::fs::remove_file(&new) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&new)?;
        file.write_all(text.as_bytes())?;
        let mine = file.metadata()?;
        if (mine.uid(), mine.gid()) != (old.uid(), old.gid()) {
            std::os::unix::fs::fchown(&file, Some(old.uid()), Some(old.gid()))?;
        }
        file.set_permissions(old.permissions())?;
        file.sync_all()?;
        std::fs::rename(&new, &path)
    }

    fn create(&self, path: &Path, text: &str) -> std::io::Result<()> {
        create_file(path, text, 0o666)
    }

    fn create_private(&self, path: &Path, text: &str) -> std::io::Result<()> {
        create_file(path, text, 0o600)
    }

    fn create_private_folder(&self, path: &Path) -> std::io::Result<()> {
        use std::os::unix::fs::DirBuilderExt as _;
        std::fs::DirBuilder::new().mode(0o700).create(path)
    }

    fn list(&self, folder: &Path) -> std::io::Result<Vec<String>> {
        let mut names = Vec::new();
        for entry in std::fs::read_dir(folder)? {
            let entry = entry?;
            if !entry.path().is_file() {
                continue;
            }
            if let Ok(name) = entry.file_name().into_string() {
                names.push(name);
            }
        }
        names.sort();
        Ok(names)
    }

    fn append(&self, path: &Path, line: &str) -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .append(true)
            .create(true)
            .mode(0o600)
            .open(path)?;
        file.write_all(format!("{line}\n").as_bytes())?;
        file.sync_all()
    }

    fn has_variable(&self, name: &str) -> bool {
        std::env::var_os(name).is_some()
    }

    fn locked(&self, path: &Path) -> bool {
        std::fs::File::open(path)
            .is_ok_and(|file| matches!(file.try_lock(), Err(std::fs::TryLockError::WouldBlock)))
    }

    fn hold(&self, path: &Path, wait: Duration) -> std::io::Result<Option<Held>> {
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(false).mode(0o600);
        let file = options.open(path)?;
        let since = Instant::now();
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(Some(Box::new(file))),
                Err(std::fs::TryLockError::Error(error)) => return Err(error),
                Err(std::fs::TryLockError::WouldBlock) if since.elapsed() >= wait => {
                    return Ok(None)
                }
                Err(std::fs::TryLockError::WouldBlock) => {
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }
    }

    fn wait(&self, time: Duration) {
        std::thread::sleep(time);
    }

    fn exists(&self, path: &Path) -> bool {
        path.exists()
    }

    fn port_in_use(&self, host: &str, port: u16) -> bool {
        let Ok(addresses) = (host, port).to_socket_addrs() else {
            return false;
        };
        addresses
            .collect::<Vec<SocketAddr>>()
            .iter()
            .any(|address| TcpStream::connect_timeout(address, Duration::from_millis(500)).is_ok())
    }

    fn now(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |time| time.as_secs())
    }

    fn resolve(&self, name: &str) -> Result<Vec<IpAddr>, String> {
        // The dot at the end keeps the search list of the machine out of it.
        let asked = format!("{name}.");
        let found = match (asked.as_str(), 0).to_socket_addrs() {
            Ok(found) => found,
            Err(error) if no_such_name(&error.to_string()) => return Ok(Vec::new()),
            Err(error) => return Err(error.to_string()),
        };
        let mut all: Vec<IpAddr> = found.map(|address| address.ip()).collect();
        all.sort_unstable();
        all.dedup();
        Ok(all)
    }

    fn source_address(&self, to: IpAddr) -> Option<IpAddr> {
        // Connecting a datagram socket only chooses a route; no packet leaves.
        let from: IpAddr = match to {
            IpAddr::V4(_) => Ipv4Addr::UNSPECIFIED.into(),
            IpAddr::V6(_) => Ipv6Addr::UNSPECIFIED.into(),
        };
        let socket = UdpSocket::bind((from, 0)).ok()?;
        socket.connect((to, 9)).ok()?;
        socket.local_addr().ok().map(|address| address.ip())
    }
}

/// Whether a resolver said that there is no address for the name, which is no failure of its own. The system
/// gives only its sentence for this: these are those of macOS, glibc and musl.
fn no_such_name(message: &str) -> bool {
    [
        "nodename nor servname provided",
        "Name or service not known",
        "No address associated with",
        "Name does not resolve",
    ]
    .iter()
    .any(|one| message.contains(one))
}

/// A program that is stopped when this is dropped.
struct Followed(std::process::Child);

impl Drop for Followed {
    fn drop(&mut self) {
        // It may have ended by itself; either way it is collected here.
        drop(self.0.kill());
        drop(self.0.wait());
    }
}

impl Follow for Local {
    fn follow(
        &self,
        program: &str,
        args: &[&str],
        mut line: Box<dyn FnMut(Option<String>) + Send>,
    ) -> Result<Box<dyn Send>, RunError> {
        let mut child = self::program(program)
            .args(args)
            .current_dir(&self.folder)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|source| match source.kind() {
                std::io::ErrorKind::NotFound if self.folder.is_dir() => {
                    RunError::Missing(program.to_owned())
                }
                _ => RunError::Failed {
                    program: program.to_owned(),
                    source,
                },
            })?;
        let (sender, lines) = mpsc::channel();
        stream_short_lines(child.stdout.take(), sender);
        let followed = Followed(child);
        std::thread::spawn(move || {
            for text in lines {
                line(Some(text));
            }
            line(None);
        });
        Ok(Box::new(followed))
    }
}

impl Files for Local {
    fn make_folder(&self, path: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(path)
    }

    fn remove(&self, path: &Path) -> std::io::Result<()> {
        std::fs::remove_file(path)
    }

    fn real_path(&self, path: &Path) -> std::io::Result<PathBuf> {
        path.canonicalize()
    }

    fn entry(&self, path: &Path) -> std::io::Result<Entry> {
        crate::trust::entry(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sh(script: &str, limit: Duration) -> Result<Output, RunError> {
        Local::new(std::env::temp_dir()).run("sh", &["-c", script], limit)
    }

    #[test]
    fn a_name_without_an_address_is_told_apart_from_a_resolver_that_fails() {
        let said =
            |text: &str| no_such_name(&format!("failed to lookup address information: {text}"));
        assert!(said("nodename nor servname provided, or not known"));
        assert!(said("Name or service not known"));
        assert!(said("No address associated with hostname"));
        assert!(!said("Temporary failure in name resolution"));
        assert!(!said("Non-recoverable failure in name resolution"));
    }

    #[test]
    fn keeps_result_and_messages_apart() {
        let output = sh("echo out; echo err >&2; exit 3", Duration::from_secs(5)).unwrap();
        assert!(!output.success);
        assert_eq!(
            (output.stdout.as_str(), output.stderr.as_str()),
            ("out\n", "err\n")
        );
    }

    #[test]
    fn no_program_gets_the_passphrase_or_the_socket() {
        let command = program("docker");
        for name in [crate::secret::VARIABLE]
            .into_iter()
            .chain(crate::inherited::VARIABLES)
        {
            let removed = (std::ffi::OsStr::new(name), None);
            assert!(command.get_envs().any(|variable| variable == removed));
        }
    }

    #[test]
    fn a_program_reads_its_text() {
        let machine = Local::new(std::env::temp_dir());
        let output = machine
            .feed("cat", &[], "one\ntwo", Duration::from_secs(5))
            .unwrap();
        assert_eq!(output.stdout, "one\ntwo");
    }

    #[test]
    fn a_followed_program_gives_its_lines_until_it_is_dropped() {
        let machine = Local::new(std::env::temp_dir());
        let (sender, lines) = mpsc::channel();
        let followed = machine
            .follow(
                "sh",
                &["-c", "echo one; echo two; exec sleep 600"],
                Box::new(move |line| drop(sender.send(line))),
            )
            .unwrap();
        let next = || lines.recv_timeout(Duration::from_secs(30)).unwrap();
        assert_eq!(next().as_deref(), Some("one"));
        assert_eq!(next().as_deref(), Some("two"));
        drop(followed);
        assert_eq!(next(), None);
    }

    #[test]
    fn a_followed_line_has_a_longest_length() {
        let machine = Local::new(std::env::temp_dir());
        let (sender, lines) = mpsc::channel();
        let _followed = machine
            .follow(
                "sh",
                &[
                    "-c",
                    "head -c 1000000 /dev/zero | tr '\\0' x; echo; echo next",
                ],
                Box::new(move |line| drop(sender.send(line))),
            )
            .unwrap();
        let next = || {
            lines
                .recv_timeout(Duration::from_secs(30))
                .unwrap()
                .unwrap()
        };
        assert!(next().len() <= 4096);
        assert_eq!(next(), "next");
    }

    #[test]
    fn sees_whether_a_file_is_locked() {
        let path = std::env::temp_dir().join(format!("orcargo-lock-{}", std::process::id()));
        let machine = Local::new(std::env::temp_dir());
        assert!(!machine.locked(&path));
        let file = std::fs::File::create(&path).unwrap();
        assert!(!machine.locked(&path));
        file.lock().unwrap();
        assert!(machine.locked(&path));
        drop(file);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn a_file_is_held_by_one_until_it_is_dropped() {
        let path = std::env::temp_dir().join(format!("orcargo-hold-{}", std::process::id()));
        let machine = Local::new(std::env::temp_dir());
        let held = machine.hold(&path, Duration::ZERO).unwrap();
        assert!(held.is_some());
        assert!(machine.hold(&path, Duration::ZERO).unwrap().is_none());
        drop(held);
        assert!(machine.hold(&path, Duration::ZERO).unwrap().is_some());
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn a_large_output_does_not_block() {
        let output = sh(
            "head -c 1000000 /dev/zero | tr '\\0' x",
            Duration::from_secs(10),
        )
        .unwrap();
        assert_eq!(output.stdout.len(), 1_000_000);
    }

    #[test]
    fn a_slow_program_is_stopped() {
        let error = sh("exec sleep 30", Duration::from_millis(100)).unwrap_err();
        assert!(matches!(error, RunError::TooSlow { .. }), "{error}");
    }

    #[test]
    fn a_step_shows_its_lines_and_gets_its_variables() {
        let machine = Local::new(std::env::temp_dir());
        let mut lines = Vec::new();
        let good = machine
            .step(
                "echo $NAME; sleep 0.1; echo later >&2; exit 4",
                &[("NAME", "first")],
                &mut |line| lines.push(line.to_owned()),
            )
            .unwrap();
        assert!(!good);
        assert_eq!(lines, ["first", "later"]);
    }

    #[test]
    fn a_step_does_not_wait_for_what_it_left_behind() {
        let start = Instant::now();
        let machine = Local::new(std::env::temp_dir());
        assert!(machine
            .step("sleep 5 & echo done", &[], &mut |_| {})
            .unwrap());
        assert!(start.elapsed() < Duration::from_secs(4));
    }

    #[test]
    fn a_new_file_never_takes_the_place_of_another() {
        let folder = std::env::temp_dir().join(format!("orcargo-create-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("sub")).unwrap();
        let machine = Local::new(folder.clone());
        machine.create(&folder.join("new"), "one").unwrap();
        let error = machine.create(&folder.join("new"), "two").unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::AlreadyExists);
        std::os::unix::fs::symlink(folder.join("nowhere"), folder.join("link")).unwrap();
        let error = machine.create(&folder.join("link"), "two").unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::AlreadyExists);
        assert!(!folder.join("nowhere").exists());
        assert_eq!(std::fs::read_to_string(folder.join("new")).unwrap(), "one");
        assert_eq!(machine.list(&folder).unwrap(), ["new"]);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn replacing_keeps_the_rights_and_the_link() {
        use std::os::unix::fs::PermissionsExt as _;
        let folder = std::env::temp_dir().join(format!("orcargo-replace-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (file, link) = (folder.join("real"), folder.join("link"));
        std::fs::write(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        let machine = Local::new(folder.clone());
        machine.replace(&link, "new").unwrap();
        machine.append(&folder.join("log"), "one").unwrap();
        machine.append(&folder.join("log"), "two").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o640
        );
        assert!(std::fs::symlink_metadata(&link).unwrap().is_symlink());
        let log = folder.join("log");
        assert_eq!(std::fs::read_to_string(&log).unwrap(), "one\ntwo\n");
        assert_eq!(
            std::fs::metadata(&log).unwrap().permissions().mode() & 0o777,
            0o600
        );
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn a_missing_program_is_named() {
        let error = Local::new(std::env::temp_dir())
            .run("no-such-program-here", &[], Duration::from_secs(1))
            .unwrap_err();
        assert_eq!(error.to_string(), "`no-such-program-here` is not installed");
    }

    #[test]
    fn sees_a_port_in_use() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let machine = Local::new(std::env::temp_dir());
        assert!(machine.port_in_use("127.0.0.1", port));
        drop(listener);
        // A program another test starts at this moment can hold the port a little longer.
        let end = Instant::now() + Duration::from_secs(5);
        while machine.port_in_use("127.0.0.1", port) {
            assert!(Instant::now() < end, "port {port} still answers");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
