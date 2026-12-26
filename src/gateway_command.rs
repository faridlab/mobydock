//! The command line of `orcargo gateway`: reads what is known about this run, and calls the library.

use std::num::NonZeroU16;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Subcommand;
use orcargo::asker::Asker;
use orcargo::config::Stack;
use orcargo::gateway::name::Name;
use orcargo::gateway::{self, Applied, New, Projects, Round};
use orcargo::machine::{Local, Machine as _};
use orcargo::people::Moment;
use orcargo::stacks::Which;
use orcargo::store;

use super::{print, Terminal};

#[derive(Subcommand)]
pub(crate) enum Action {
    /// Make the gateway and start it: names such as `shop.localhost` for your stacks. Asks first
    Install {
        /// Open to everybody, on every address of this machine, with certificates. Without it the
        /// gateway is for this machine only, also when it was public before
        #[arg(long)]
        public: bool,
        /// The port on this machine; the addresses have it when it is not 80
        #[arg(long)]
        http_port: Option<NonZeroU16>,
        /// The port for https of a public gateway, 443 unless said
        #[arg(long, requires = "public")]
        https_port: Option<NonZeroU16>,
        /// Where the certificate authority may write to
        #[arg(long, requires = "public", value_parser = email)]
        email: Option<String>,
        /// Do not ask; for scripts
        #[arg(long, short)]
        yes: bool,
    },
    /// The gateway and each address. Changes nothing
    Status {
        /// The result as JSON
        #[arg(long)]
        json: bool,
    },
    /// An address that is not in the settings file
    Add {
        /// The stack: its name or number in `orcargo stacks`
        stack: String,
        /// The name, such as `shop.localhost`
        name: Name,
        /// The service of its Compose file
        #[arg(long)]
        service: String,
        /// The port inside its containers
        #[arg(long)]
        port: NonZeroU16,
        /// The public name leads here, though that cannot be told from this machine. Wrong, it
        /// costs tries at the certificate authority
        #[arg(long)]
        leads_here: bool,
    },
    /// Take an added address away
    RemoveAddress {
        /// The name
        name: Name,
    },
    /// Give a name that became free to a stack that asks for it
    Give {
        /// The name
        name: Name,
        /// The stack: its name or number in `orcargo stacks`
        stack: String,
    },
    /// Leave the networks of a stack, so that `docker compose` can change them
    Leave {
        /// Its name or number in `orcargo stacks`
        stack: String,
    },
    /// Apply what changed now; `serve` does this by itself
    Apply,
    /// Stop the gateway and leave all networks. Its volume stays. Asks first
    Remove {
        /// Do not ask; for scripts
        #[arg(long, short)]
        yes: bool,
    },
}

/// An address for mail, as far as it must be checked: it goes into the configuration as it is.
fn email(text: &str) -> Result<String, String> {
    let odd = |c: char| c.is_whitespace() || c.is_control() || "{}<>\"".contains(c);
    let parts = text.split_once('@');
    if text.len() <= 254
        && !text.contains(odd)
        && parts.is_some_and(|(a, b)| !a.is_empty() && b.contains('.'))
    {
        Ok(text.to_owned())
    } else {
        Err("not an address for mail, such as name@example.com".to_owned())
    }
}

/// Says what was done and what is not right.
fn told(applied: &Applied) -> anyhow::Result<ExitCode> {
    for change in &applied.changes {
        print(&format!("{change}\n"))?;
    }
    for problem in &applied.problems {
        print(&format!("{problem}\n"))?;
    }
    Ok(ExitCode::from(u8::from(!applied.problems.is_empty())))
}

pub(crate) fn run(action: Action) -> anyhow::Result<ExitCode> {
    let data = store::data_folder_here()?;
    let machine = Local::new(PathBuf::from("/"));
    let mut projects = Projects::new(|stack: &Stack| Local::new(stack.folder.clone()));
    let now = Moment(machine.now());
    let asker = Asker::at_terminal(&machine);
    let by = asker.as_ref();
    match action {
        Action::Install {
            public,
            http_port,
            https_port,
            email,
            yes,
        } => {
            let wanted = gateway::Install {
                public,
                http_port,
                https_port,
                email,
            };
            let mut terminal = Terminal::new(yes, &machine);
            told(&gateway::install(
                &data,
                &machine,
                &mut projects,
                &mut terminal,
                &wanted,
            )?)
        }
        Action::Status { json } => {
            let status = gateway::status(&data, &machine, &mut projects)?;
            if json {
                print(&(serde_json::to_string_pretty(&status)? + "\n"))?;
            } else {
                print(&status.text())?;
            }
            Ok(ExitCode::from(u8::from(status.broken())))
        }
        Action::Add {
            stack,
            name,
            service,
            port,
            leads_here,
        } => {
            let new = New {
                stack: Which::Written(&stack),
                name: &name,
                service: &service,
                port,
                leads_here,
            };
            told(&gateway::add(
                &data,
                &machine,
                &mut projects,
                &new,
                by,
                now,
            )?)
        }
        Action::RemoveAddress { name } => told(&gateway::remove_address(
            &data,
            &machine,
            &mut projects,
            &name,
            by,
            now,
        )?),
        Action::Give { name, stack } => told(&gateway::give(
            &data,
            &machine,
            &mut projects,
            &name,
            &stack,
            by,
            now,
        )?),
        Action::Leave { stack } => {
            let left = gateway::leave_stack(&data, &machine, &stack)?;
            if left.is_empty() {
                print("The gateway is in no network of this stack.\n")?;
            }
            for network in left {
                print(&format!("left the network {network}\n"))?;
            }
            Ok(ExitCode::SUCCESS)
        }
        Action::Apply => told(&gateway::apply(&data, &machine, &mut projects, Round::Now)?),
        Action::Remove { yes } => {
            let mut terminal = Terminal::new(yes, &machine);
            gateway::remove(&data, &machine, &mut terminal)?;
            Ok(ExitCode::SUCCESS)
        }
    }
}
