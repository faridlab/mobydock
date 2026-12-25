//! The only door to the machine: programs, files, ports and the clock.

use std::io::Read;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use thiserror::Error;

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

    /// The text of a file.
    ///
    /// # Errors
    /// When the file cannot be read.
    fn read(&self, path: &Path) -> std::io::Result<String>;

    /// Whether a path exists on this machine.
    fn exists(&self, path: &Path) -> bool;

    /// Whether something answers on this port.
    fn port_in_use(&self, host: &str, port: u16) -> bool;

    /// Seconds since 1970.
    fn now(&self) -> u64;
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

impl Machine for Local {
    fn run(&self, program: &str, args: &[&str], limit: Duration) -> Result<Output, RunError> {
        let failed = |source| RunError::Failed {
            program: program.to_owned(),
            source,
        };
        let too_slow = || RunError::TooSlow {
            program: program.to_owned(),
            limit,
        };
        let end = Instant::now() + limit;
        let mut child = Command::new(program)
            .args(args)
            .current_dir(&self.folder)
            .stdin(Stdio::null())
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

    fn read(&self, path: &Path) -> std::io::Result<String> {
        std::fs::read_to_string(path)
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
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sh(script: &str, limit: Duration) -> Result<Output, RunError> {
        Local::new(std::env::temp_dir()).run("sh", &["-c", script], limit)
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
