//! The command line of `orcargo service`: reads what is known about this run, and calls the library.

use std::num::NonZeroU16;
use std::path::PathBuf;
use std::process::ExitCode;

use anyhow::Context as _;
use clap::Subcommand;
use orcargo::http;
use orcargo::machine::{Local, Machine as _};
use orcargo::secret;
use orcargo::service::{self, Host, System};
use orcargo::store;

use super::{show, Terminal};

#[derive(Clone, Copy, Subcommand)]
pub(crate) enum Action {
    /// Write the files of systemd or launchd and start the panel. Asks first
    Install {
        /// The port on 127.0.0.1
        #[arg(long, default_value_t = NonZeroU16::new(http::PORT).unwrap_or(NonZeroU16::MIN))]
        port: NonZeroU16,
        /// Do not ask; for scripts
        #[arg(long, short)]
        yes: bool,
        /// Only show the files; changes nothing
        #[arg(long)]
        print: bool,
    },
    /// Is it installed, and does it run? Changes nothing
    Status {
        /// The result as JSON
        #[arg(long)]
        json: bool,
    },
    /// Stop it and remove the files that `install` made. The data folder stays. Asks first
    Remove {
        /// Do not ask; for scripts
        #[arg(long, short)]
        yes: bool,
    },
}

fn host(machine: &Local) -> anyhow::Result<Host> {
    let system = if cfg!(target_os = "macos") {
        System::Mac
    } else {
        System::Linux
    };
    let data = store::data_folder_here()?;
    let mut carried = Vec::new();
    for name in [store::FOLDER_VARIABLE, "DOCKER_HOST", "DOCKER_CONTEXT"] {
        let Some(value) = std::env::var_os(name).filter(|value| !value.is_empty()) else {
            continue;
        };
        // The folder as a full path: the service starts elsewhere.
        let value = if name == store::FOLDER_VARIABLE {
            data.clone().into_os_string()
        } else {
            value
        };
        let value = value
            .into_string()
            .ok()
            .with_context(|| format!("{name} is not UTF-8"))?;
        carried.push((name, value));
    }
    Ok(Host {
        system,
        user: rustix::process::geteuid().as_raw(),
        home: std::env::home_dir().context("this user has no home folder")?,
        config_home: std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from),
        path: std::env::var_os("PATH")
            .map(|path| std::env::split_paths(&path).collect())
            .unwrap_or_default(),
        program: std::env::current_exe().context("cannot find this program")?,
        data,
        carried,
        passphrase: machine.has_variable(secret::VARIABLE),
    })
}

pub(crate) fn run(action: Action) -> anyhow::Result<ExitCode> {
    let machine = Local::new(PathBuf::from("/"));
    let host = host(&machine)?;
    match action {
        Action::Install { port, yes, print } => {
            let mut terminal = Terminal::new(yes, &machine);
            service::install(&host, &machine, &mut terminal, port, print)?;
        }
        Action::Status { json } => return show(&service::status(&host, &machine)?, json),
        Action::Remove { yes } => {
            let mut terminal = Terminal::new(yes, &machine);
            service::remove(&host, &machine, &mut terminal)?;
        }
    }
    Ok(ExitCode::SUCCESS)
}
