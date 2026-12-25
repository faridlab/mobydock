//! `mobydock deploy`: from a laptop, send the files of a version to the server and let the Mobydock
//! there do the work. The work does not depend on the connection: it goes on when that breaks.

use std::path::Path;

use thiserror::Error;

use crate::check;
use crate::config::Stack;
use crate::machine::{Machine, RunError};
use crate::probe;
use crate::report::Outcome;
use crate::settings::Settings;
use crate::update::Person;
use crate::version::Version;

/// The last line of the log on the server, followed by the exit code.
const END: &str = "mobydock-exit ";
/// What the first look at the server prints when it could look.
const SEEN: &str = "mobydock-seen ";

/// Why a deploy stopped.
#[derive(Debug, Error)]
pub enum DeployError {
    /// The settings file does not say where the server is.
    #[error("no `server` is set for this environment")]
    NotSet,
    /// Nobody said which machine.
    #[error("say which server: `address` under `server` in the settings file, or --server")]
    NoAddress,
    /// The address could be read as an option or as two words.
    #[error("`{0}` is not an address for ssh; write user@host, or a name from ~/.ssh/config")]
    Address(String),
    /// The version has no tag, so there are no files to send.
    #[error("there is no git tag `{0}` here, so its files are not known; run `git fetch --tags`")]
    NoTag(String),
    /// The settings on this laptop are not ready to be sent.
    #[error("the settings for the server are not ready: {0}")]
    Settings(String),
    /// The server could not be used.
    #[error("{0}")]
    Server(String),
    /// A program did not run.
    #[error(transparent)]
    Run(#[from] RunError),
    /// The person said no.
    #[error("nothing was changed")]
    Refused,
    /// The connection broke while the server was working.
    #[error(
        "the connection was lost; the server goes on by itself. Look again with `mobydock deploy --follow`"
    )]
    Lost,
    /// The server says it failed, and has shown why.
    #[error("the server did not finish it; the reason is above. Commands named there run on the server, in {0}")]
    Failed(String),
}

/// What to do.
#[derive(Debug)]
pub struct Plan<'a> {
    /// The version to bring to the server.
    pub version: &'a Version,
    /// Whether this is the first start of a new server.
    pub first: bool,
    /// The program to send, built for the server.
    pub program: Option<&'a Path>,
}

/// A place on another machine, reached with `ssh`.
pub struct Server<'a> {
    stack: &'a Stack,
    machine: &'a dyn Machine,
    address: String,
    folder: &'a str,
    tag_prefix: &'a str,
}

/// A word for a shell, whatever is in it.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

impl<'a> Server<'a> {
    /// Finds the server of an environment. `address` wins over the settings file.
    ///
    /// # Errors
    /// When it is not known where the server is.
    pub fn new(
        stack: &'a Stack,
        machine: &'a dyn Machine,
        address: Option<&str>,
    ) -> Result<Self, DeployError> {
        let config = stack.settings.server.as_ref().ok_or(DeployError::NotSet)?;
        let address = address
            .or(config.address.as_deref())
            .ok_or(DeployError::NoAddress)?;
        let bad = |c: char| c.is_whitespace() || c.is_control();
        if address.is_empty() || address.starts_with('-') || address.contains(bad) {
            return Err(DeployError::Address(address.to_owned()));
        }
        Ok(Self {
            stack,
            machine,
            address: address.to_owned(),
            folder: &config.folder,
            tag_prefix: &config.tag_prefix,
        })
    }

    /// The line that runs a script on the server, in the folder of the stack.
    fn remote(&self, script: &str) -> String {
        let script = format!("cd {} || exit 1\n{script}", quoted(self.folder));
        self.anywhere(&script)
    }

    fn anywhere(&self, script: &str) -> String {
        // Two shells read it: the login shell of the server, and the `sh` it starts.
        let command = format!("exec sh -c {}", quoted(script));
        format!(
            "ssh -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -- {} {}",
            quoted(&self.address),
            quoted(&command)
        )
    }

    /// Runs a line and keeps what it says.
    fn quiet(&self, line: &str) -> Result<(bool, Vec<String>), DeployError> {
        let mut lines = Vec::new();
        let good = self.machine.step(line, &[], &mut |text| {
            lines.push(probe::clean(&Settings::default(), text));
        })?;
        Ok((good, lines))
    }

    /// Runs a line that must succeed.
    fn must(&self, line: &str, what: &str) -> Result<Vec<String>, DeployError> {
        let (good, lines) = self.quiet(line)?;
        if good {
            return Ok(lines);
        }
        let said = probe::message_of(&Settings::default(), &lines.join("\n"));
        Err(DeployError::Server(format!("{what} failed: {said}")))
    }

    fn state(&self) -> String {
        quoted(&format!(".mobydock/{}", self.stack.environment))
    }

    /// Brings a version to the server and waits until it runs there.
    ///
    /// # Errors
    /// What stopped it. Before the question nothing on the server was changed.
    pub fn deploy(&self, plan: &Plan<'_>, person: &mut dyn Person) -> Result<(), DeployError> {
        let tag = format!("{}{}", self.tag_prefix, plan.version);
        let known = format!(
            "git rev-parse --quiet --verify {}",
            quoted(&format!("refs/tags/{tag}^{{commit}}"))
        );
        if !self.quiet(&known)?.0 {
            return Err(DeployError::NoTag(tag));
        }
        let send_settings = self.look(person)?;
        let (action, what) = if plan.first {
            ("install", "for the first time")
        } else {
            ("update", "over the version that runs there")
        };
        person.show(&format!(
            "\n{}, {}: version {} on {}, {what}.",
            self.stack.name, self.stack.environment, plan.version, self.address
        ));
        person.show(&format!(
            "The files of {tag} go to {}. Files on the server that git does not know stay.",
            self.folder
        ));
        if let Some(path) = &send_settings {
            person.show(&format!(
                "The server has no {path} yet; the one on this laptop is sent, readable for its owner only."
            ));
        }
        if !person.agrees("The stack may stop. Go on?") {
            return Err(DeployError::Refused);
        }

        self.send(plan, &tag, send_settings.as_deref(), person)?;
        self.start(action, plan.version)?;
        self.follow(person)
    }

    /// Looks at the server without changing it. The answer is the env file that must be sent.
    fn look(&self, person: &mut dyn Person) -> Result<Option<String>, DeployError> {
        let env_file = self.stack.settings.env_file.as_deref();
        let env_path = env_file.map(|path| path.to_string_lossy().into_owned());
        // Absent folders are fine: it can be a new server.
        let script = format!(
            "docker compose version >/dev/null || exit 1\n\
             docker info >/dev/null || exit 1\n\
             cd {} 2>/dev/null && [ -e {} ] && echo '{SEEN}settings' || echo '{SEEN}nothing'",
            quoted(self.folder),
            quoted(env_path.as_deref().unwrap_or("."))
        );
        person.show(&format!("Looking at {}.", self.address));
        let lines = self.must(&self.anywhere(&script), "looking at the server")?;
        let there = lines
            .iter()
            .any(|line| line.trim() == format!("{SEEN}settings"));
        let (false, Some(path)) = (there, env_path) else {
            return Ok(None);
        };
        // What is sent is never replaced later, so it must be good now.
        let settings = probe::settings(self.stack, self.machine).map_err(|error| {
            DeployError::Settings(format!(
                "the server has no {path}, and here: {error}. Fill it in on one of the two"
            ))
        })?;
        let wrong: Vec<String> = check::compare(self.stack, self.machine, &settings)
            .into_iter()
            .filter(|finding| finding.outcome == Outcome::Fail)
            .map(|finding| finding.detail)
            .collect();
        if wrong.is_empty() {
            Ok(Some(path))
        } else {
            Err(DeployError::Settings(wrong.join("; ")))
        }
    }

    fn send(
        &self,
        plan: &Plan<'_>,
        tag: &str,
        env_file: Option<&str>,
        person: &mut dyn Person,
    ) -> Result<(), DeployError> {
        // In a folder of a repository, `git archive` takes that folder only. Files that git does not
        // know, such as the env file, are never in it.
        person.show(&format!("\nSending the files of {tag}."));
        let folder = quoted(self.folder);
        let unpack = self.anywhere(&format!(
            "[ ! -s {folder}/.mobydock/{0}/deploy.pid ] || ! kill -0 \"$(cat {folder}/.mobydock/{0}/deploy.pid)\" 2>/dev/null \
             || {{ echo 'an earlier deploy still runs there; look with: mobydock deploy --follow' >&2; exit 1; }}\n\
             mkdir -p {folder} && tar -x -C {folder} -f -",
            quoted(&self.stack.environment)
        ));
        let archive = format!(
            "git archive --format=tar {}",
            quoted(&format!("refs/tags/{tag}"))
        );
        self.must(&format!("{archive} | {unpack}"), "sending the files")?;
        if let Some(path) = env_file {
            person.show(&format!("Sending {path}."));
            // `set -C`: a file that appeared in the meantime is not replaced.
            let write = self.remote(&format!("umask 077; set -C; cat > {}", quoted(path)));
            let local = self.stack.path(Path::new(path));
            let line = format!("{write} < {}", quoted(&local.to_string_lossy()));
            self.must(&line, "sending the settings")?;
        }
        if let Some(program) = plan.program {
            person.show("Sending mobydock.");
            let write = self.remote(
                "mkdir -p .mobydock && cat > .mobydock/mobydock.new && chmod 755 .mobydock/mobydock.new \
                 && mv .mobydock/mobydock.new .mobydock/mobydock",
            );
            let program = std::path::absolute(program)
                .map_err(|error| DeployError::Server(format!("cannot use the program: {error}")))?;
            let line = format!("{write} < {}", quoted(&program.to_string_lossy()));
            self.must(&line, "sending mobydock")?;
        }
        Ok(())
    }

    /// Starts the work on the server, apart from this connection.
    fn start(&self, action: &str, version: &Version) -> Result<(), DeployError> {
        let state = self.state();
        let environment = quoted(&self.stack.environment);
        let work = format!(
            "MOBYDOCK_DETACHED=1 \"$0\" {action} {version} --env {environment} --yes; echo \"{END}$?\""
        );
        let script = format!(
            "program=./.mobydock/mobydock\n\
             [ -x \"$program\" ] || program=$(command -v mobydock) \
             || {{ echo 'mobydock is not on the server; send it with --program <file>' >&2; exit 1; }}\n\
             \"$program\" --version >/dev/null || exit 1\n\
             mkdir -p {state} && : > {state}/deploy.log && chmod 600 {state}/deploy.log || exit 1\n\
             setsid sh -c {} \"$program\" > {state}/deploy.log 2>&1 < /dev/null &\n\
             echo $! > {state}/deploy.pid",
            quoted(&work)
        );
        self.must(&self.remote(&script), "starting on the server")
            .map(drop)
    }

    /// Shows what the server writes until it has finished.
    ///
    /// # Errors
    /// When it failed there, or the connection broke.
    pub fn follow(&self, person: &mut dyn Person) -> Result<(), DeployError> {
        let state = self.state();
        let script = format!(
            "[ -s {state}/deploy.pid ] || {{ echo 'nothing was deployed there yet'; exit 1; }}\n\
             pid=$(cat {state}/deploy.pid)\n\
             tail -n +1 -f {state}/deploy.log & tail=$!\n\
             trap 'kill $tail 2>/dev/null' EXIT; trap 'exit 1' HUP TERM PIPE\n\
             while kill -0 \"$pid\" 2>/dev/null && kill -0 $tail 2>/dev/null; do sleep 1; done\n\
             sleep 1"
        );
        let mut code = None;
        self.machine.step(&self.remote(&script), &[], &mut |text| {
            let text = probe::clean(&Settings::default(), text);
            match text.strip_prefix(END) {
                Some(end) => code = Some(end.trim() == "0"),
                None => person.show(&text),
            }
        })?;
        match code {
            Some(true) => Ok(()),
            Some(false) => Err(DeployError::Failed(self.folder.to_owned())),
            None => Err(DeployError::Lost),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::quoted;

    #[test]
    fn a_word_stays_one_word() {
        for text in ["a b", "it's", "$(x)", "';rm -rf /;'", "\"\\\n"] {
            let output = std::process::Command::new("sh")
                .args(["-c", &format!("printf %s {}", quoted(text))])
                .output()
                .unwrap();
            assert_eq!(String::from_utf8(output.stdout).unwrap(), text);
        }
    }
}
