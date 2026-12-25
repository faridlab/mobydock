//! The gateway inside `serve`: one thread that applies what changed. It hears from one program,
//! `docker events`, when a container or a network comes or goes, and asks Docker nothing while there
//! is nothing new.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

use super::{apply, file, Pace, Projects, Round};
use crate::machine::{Follow, Machine};
use crate::serve::Wake;

/// A container that is made again gives several events; they are answered together.
const SETTLE: Duration = Duration::from_millis(300);
const LONGEST_SETTLE: Duration = Duration::from_secs(2);
const EVENTS: [&str; 16] = [
    "events",
    "--format",
    "{{.Type}} {{.Action}}",
    "--filter",
    "type=container",
    "--filter",
    "type=network",
    "--filter",
    "event=start",
    "--filter",
    "event=die",
    "--filter",
    "event=connect",
    "--filter",
    "event=destroy",
    "--filter",
];
const LAST_EVENT: &str = "event=disconnect";

/// Applies again and again until told to stop. `log` gets what changed, and what is wrong once.
pub fn follow<M: Machine + Send + 'static>(
    data: &Path,
    host: &dyn Follow,
    projects: &mut Projects<M>,
    wake: &Receiver<Wake>,
    tell: &Sender<Wake>,
    every: Duration,
    log: &mut dyn FnMut(&str),
) {
    let mut pace = Pace::default();
    let mut events: Option<Box<dyn Send>> = None;
    let mut said: Vec<String> = Vec::new();
    loop {
        let installed = file::read(host, data).is_ok_and(|state| state.installed);
        let mut problems = Vec::new();
        if !installed {
            events = None;
        } else if events.is_none() {
            let tell = tell.clone();
            let mut args = EVENTS.to_vec();
            args.push(LAST_EVENT);
            let line = move |line: Option<String>| {
                // Nobody listens any more once `serve` stops.
                drop(tell.send(line.map_or(Wake::Ended, |_| Wake::Happened)));
            };
            match host.follow("docker", &args, Box::new(line)) {
                Ok(following) => {
                    events = Some(following);
                    // Whatever happened while nobody listened.
                    pace.happened = true;
                }
                Err(error) => problems.push(format!("cannot follow what Docker does: {error}")),
            }
        }
        let round = catch_unwind(AssertUnwindSafe(|| {
            apply(data, host, projects, Round::Served(&mut pace))
        }));
        match round {
            Ok(Ok(applied)) => {
                for change in &applied.changes {
                    log(change);
                }
                problems.extend(applied.problems);
            }
            Ok(Err(error)) => problems.push(error.to_string()),
            // The hook writes where it was.
            Err(_) => problems.push("applying broke off".to_owned()),
        }
        for problem in problems.iter().filter(|one| !said.contains(one)) {
            log(problem);
        }
        said = problems;
        let mut next = wake.recv_timeout(every);
        // Events that keep coming do not put the round off for ever.
        let mut until = None;
        loop {
            match next {
                Ok(Wake::Stop) | Err(RecvTimeoutError::Disconnected) => return,
                Ok(Wake::Happened) => {
                    pace.happened = true;
                    until.get_or_insert_with(|| Instant::now() + LONGEST_SETTLE);
                }
                // Docker went away, or the program was stopped: it is started again after the usual
                // wait.
                Ok(Wake::Ended) => events = None,
                Err(RecvTimeoutError::Timeout) => break,
            }
            let wait = match until {
                Some(until) if Instant::now() >= until => break,
                Some(_) => SETTLE,
                None => every,
            };
            next = wake.recv_timeout(wait);
        }
    }
}
