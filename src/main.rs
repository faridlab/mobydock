//! The `mobydock` command.

use std::path::PathBuf;
use std::process::ExitCode;

use anyhow::Context as _;
use clap::{Args, Parser, Subcommand};
use mobydock::machine::Local;
use mobydock::report::Outcome;
use mobydock::{check, config, status};

/// Checks and shows the state of Docker Compose stacks. It changes nothing.
///
/// Exit code: 0 when nothing must be fixed, 1 when something must, 2 when it could not run.
#[derive(Parser)]
#[command(version)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Is this machine ready for the stack?
    Check(Options),
    /// How is the stack now?
    Status(Options),
}

#[derive(Args)]
struct Options {
    /// The environment in the settings file; needed when it has more than one
    #[arg(long, short)]
    env: Option<String>,
    /// The settings file; found by itself from this folder upward
    #[arg(long, short)]
    file: Option<PathBuf>,
    /// The result as JSON
    #[arg(long)]
    json: bool,
}

fn run(cli: &Cli) -> anyhow::Result<Outcome> {
    let options = match &cli.command {
        Command::Check(options) | Command::Status(options) => options,
    };
    let path = match &options.file {
        Some(path) => path.clone(),
        None => config::find(&std::env::current_dir().context("cannot read the current folder")?)?,
    };
    let path =
        std::path::absolute(&path).with_context(|| format!("cannot use {}", path.display()))?;
    let stack = config::load(&path, options.env.as_deref())?;
    let machine = Local::new(stack.folder.clone());
    let report = match cli.command {
        Command::Check(_) => check::run(&stack, &machine),
        Command::Status(_) => status::run(&stack, &machine),
    };
    let text = if options.json {
        serde_json::to_string_pretty(&report)? + "\n"
    } else {
        report.text()
    };
    std::io::Write::write_all(&mut std::io::stdout(), text.as_bytes())
        .context("cannot write the result")?;
    Ok(report.outcome)
}

fn main() -> ExitCode {
    match run(&Cli::parse()) {
        Ok(Outcome::Fail) => ExitCode::from(1),
        Ok(_) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("mobydock: {error:#}");
            ExitCode::from(2)
        }
    }
}
