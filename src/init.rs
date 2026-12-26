//! `orcargo init`: writes a first `orcargo.yaml` from what Docker Compose answers about the files of
//! a folder. It never writes over a settings file, and never copies a value of a setting: from the
//! answer of Compose it takes the names of services only, and env files are named, not quoted.

use std::fmt::Write as _;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use thiserror::Error;

use crate::compose::{self, Project};
use crate::config::{self, ConfigError, Environment, Stack, FILE_NAME};
use crate::machine::Machine;
use crate::probe::{self, message_of};

/// The names Compose looks for by itself, the one it prefers first.
const STANDARD: [&str; 4] = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yaml",
    "docker-compose.yml",
];
/// The name of the environment of a standard Compose file; nothing tells what it is used for.
const DEFAULT: &str = "default";
const EXAMPLES: [&str; 2] = [".env.example", ".env.sample"];

/// Why no settings file was written.
#[derive(Debug, Error)]
pub enum InitError {
    /// There is one already.
    #[error("{0} is there already; init never writes over it")]
    Exists(PathBuf),
    /// The folder cannot be read.
    #[error("cannot read {folder}: {source}")]
    Folder {
        /// The folder.
        folder: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// Nothing to write it from.
    #[error(
        "no Compose file in {0}; init looks for compose.yaml, docker-compose.yaml and files such as \
         compose.dev.yaml. Name the folder that has one: orcargo init <folder>"
    )]
    NoComposeFile(PathBuf),
    /// Docker Compose accepted none of the files.
    #[error("nothing was written, because Docker Compose did not answer for any file:\n{0}")]
    NothingUsable(String),
    /// The text would not be accepted by Orcargo itself.
    #[error("nothing was written, because the text would not be valid: {0}")]
    Invalid(#[from] ConfigError),
    /// The file cannot be written.
    #[error("cannot write {path}: {source}")]
    Write {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
}

/// One environment that was written, and where it comes from.
#[derive(Debug)]
pub struct Found {
    /// The name given to the environment.
    pub environment: String,
    /// The Compose file.
    pub compose_file: String,
    /// The env file named for it, which may still have to be made.
    pub env_file: Option<String>,
    /// Whether that env file is there now.
    pub env_file_there: bool,
    /// The example of the env file.
    pub example: Option<String>,
    /// The services Compose names.
    pub services: Vec<String>,
    /// Those that open a port of the machine.
    pub with_ports: Vec<String>,
}

/// What [`run`] did.
#[derive(Debug)]
pub struct Written {
    /// The new settings file.
    pub path: PathBuf,
    /// What is in it.
    pub found: Vec<Found>,
    /// Files that were left out, and why, without values of settings.
    pub left_out: Vec<String>,
}

impl Written {
    /// What to tell the person.
    #[must_use]
    pub fn text(&self) -> String {
        let mut text = format!("Wrote {}\n\n", self.path.display());
        for found in &self.found {
            let env_file = match &found.env_file {
                Some(file) if found.env_file_there => format!(", env file {file}"),
                Some(file) => {
                    format!(", env file {file} (not there yet: make it from the example)")
                }
                None => String::new(),
            };
            // Writing to a String cannot fail.
            let _: std::fmt::Result = writeln!(
                text,
                "  {}: {}, services {}{env_file}",
                found.environment,
                found.compose_file,
                found.services.join(", ")
            );
        }
        for line in &self.left_out {
            let _: std::fmt::Result = writeln!(text, "  left out {line}");
        }
        text.push_str(
            "\nA Compose file cannot tell these, so they are only commented examples in the file: the health\n\
             address, the backup, the version, the update and migration steps, going back, the first start,\n\
             the server and the alerts. Until you fill them in, Orcargo cannot update this stack.\n\n\
             Read the file, then run `orcargo config` and `orcargo check`",
        );
        if self.found.len() > 1 {
            text.push_str(" with `--env <name>`");
        }
        text.push_str(".\n");
        text
    }
}

/// Writes `orcargo.yaml` in `folder`, which must be a full path.
///
/// # Errors
/// When there is a settings file already, or nothing to write one from; nothing is written then.
pub fn run(folder: &Path, machine: &dyn Machine) -> Result<Written, InitError> {
    let path = folder.join(FILE_NAME);
    // A file in `deployment` is found for this folder too, and a new one would hide it.
    for existing in [path.clone(), folder.join("deployment").join(FILE_NAME)] {
        if machine.exists(&existing) {
            return Err(InitError::Exists(existing));
        }
    }
    let names = machine.list(folder).map_err(|source| InitError::Folder {
        folder: folder.to_owned(),
        source,
    })?;
    let (files, mut left_out) = compose_files(&names);
    if files.is_empty() {
        return Err(InitError::NoComposeFile(folder.to_owned()));
    }
    let name = stack_name(folder);
    let mut found = Vec::new();
    for (environment, compose_file) in files {
        match look(folder, machine, &name, &names, environment, compose_file) {
            Ok(one) => found.push(one),
            Err(reason) => left_out.push(format!("{compose_file}: {reason}")),
        }
    }
    if found.is_empty() {
        return Err(InitError::NothingUsable(left_out.join("\n")));
    }
    let text = compose_text(&name, &found);
    for (environment, settings) in config::parse(&text, &path)?.environments() {
        settings.verify(environment)?;
    }
    machine.create(&path, &text).map_err(|source| {
        if source.kind() == ErrorKind::AlreadyExists {
            InitError::Exists(path.clone())
        } else {
            InitError::Write {
                path: path.clone(),
                source,
            }
        }
    })?;
    Ok(Written {
        path,
        found,
        left_out,
    })
}

/// The environment a file name stands for: none for the standard names, `dev` for `compose.dev.yaml`.
/// An override file and other files give nothing.
fn suffix(file: &str) -> Option<&str> {
    let stem = file
        .strip_suffix(".yaml")
        .or_else(|| file.strip_suffix(".yml"))?;
    let suffix = stem
        .strip_prefix("docker-compose.")
        .or_else(|| stem.strip_prefix("compose."))?;
    (!suffix.is_empty() && !suffix.split('.').any(|part| part == "override")).then_some(suffix)
}

/// The files to ask Compose about, each with its environment, and the ones left out for another.
fn compose_files(names: &[String]) -> (Vec<(&str, &str)>, Vec<String>) {
    let mut files: Vec<(&str, &str)> = Vec::new();
    let mut left_out = Vec::new();
    let standard = STANDARD
        .iter()
        .filter_map(|standard| names.iter().find(|name| name == standard))
        .map(|name| (DEFAULT, name.as_str()));
    let others = names
        .iter()
        .filter_map(|name| Some((suffix(name)?, name.as_str())));
    for (environment, file) in standard.chain(others) {
        match files.iter().find(|(taken, _)| *taken == environment) {
            Some((_, first)) => left_out.push(format!("{file}: {first} is used in its place")),
            None => files.push((environment, file)),
        }
    }
    (files, left_out)
}

/// The name of the folder, or of the one above a `deployment` folder. The name Compose gives the stack
/// is not taken: it can come from a value in the env file.
fn stack_name(folder: &Path) -> String {
    let folder = match folder.parent() {
        Some(parent) if folder.ends_with("deployment") => parent,
        _ => folder,
    };
    folder
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("stack")
        .to_owned()
}

/// Asks Compose about one file.
fn look(
    folder: &Path,
    machine: &dyn Machine,
    name: &str,
    names: &[String],
    environment: &str,
    compose_file: &str,
) -> Result<Found, String> {
    let there = |file: &str| names.iter().any(|name| name == file);
    let example = EXAMPLES.into_iter().find(|file| there(file));
    let own = format!(".env.{environment}");
    let env_file = if environment != DEFAULT && !EXAMPLES.contains(&own.as_str()) && there(&own) {
        Some(own)
    } else {
        (there(".env") || example.is_some()).then(|| ".env".to_owned())
    };
    let env_file_there = env_file.as_deref().is_some_and(there);
    let stack = Stack {
        name: name.to_owned(),
        environment: environment.to_owned(),
        file: folder.join(FILE_NAME),
        folder: folder.to_owned(),
        settings: Environment::of(
            compose_file.into(),
            env_file.as_ref().filter(|_| env_file_there).map(Into::into),
        ),
    };
    // Read for one purpose: to hide its values in a message of Compose.
    let settings = probe::settings(&stack, machine)?;
    let project: Project =
        compose::project(&stack, machine).map_err(|error| message_of(&settings, &error))?;
    if project.services.is_empty() {
        return Err("Docker Compose names no service in it".to_owned());
    }
    Ok(Found {
        environment: environment.to_owned(),
        compose_file: compose_file.to_owned(),
        env_file,
        env_file_there,
        example: example.map(ToOwned::to_owned),
        with_ports: project
            .services
            .iter()
            .filter(|(_, service)| !service.ports.is_empty())
            .map(|(name, _)| name.clone())
            .collect(),
        services: project.services.into_keys().collect(),
    })
}

/// A text as YAML reads it back: bare when that is safe, else in quotes.
fn scalar(text: &str) -> String {
    let first = text.chars().next();
    let bare = first.is_some_and(|c| c.is_ascii_alphabetic() || c == '.')
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        && !["true", "false", "null", "yes", "no", "on", "off"]
            .iter()
            .any(|word| text.eq_ignore_ascii_case(word));
    if bare {
        text.to_owned()
    } else {
        // A JSON string is a YAML string.
        serde_json::Value::from(text).to_string()
    }
}

/// The settings file. Lines that start with `##` explain. Lines that start with a single `#` are
/// examples: without the `# ` they are settings, which a test holds them to.
fn compose_text(name: &str, found: &[Found]) -> String {
    let mut text = format!(
        "## Written by `orcargo init` from what Docker Compose answered about the files of this folder.\n\
         ## Check it with `orcargo config`, then `orcargo check`. Every setting: https://github.com/faridlab/orcargo/blob/master/docs/guide/settings.md\n\
         ## A line with one `#` is an example that does nothing. Put your own words where it has <...>,\n\
         ## then remove the `# `.\n\n\
         version: 1\nname: {}\n\nenvironments:\n",
        scalar(name)
    );
    for (number, one) in found.iter().enumerate() {
        if number > 0 {
            text.push('\n');
        }
        environment_text(&mut text, one);
        if number == 0 {
            examples(&mut text, one.env_file.is_some());
        } else {
            text.push_str("    ## The examples of the first environment work here too.\n");
        }
    }
    text
}

fn environment_text(text: &mut String, found: &Found) {
    let mut line = |words: String| {
        text.push_str(&words);
        text.push('\n');
    };
    line(format!("  {}:", scalar(&found.environment)));
    line(format!("    ## Services: {}", found.services.join(", ")));
    if !found.with_ports.is_empty() {
        let names = found.with_ports.join(", ");
        line(format!("    ## These open a port: {names}"));
    }
    line(format!("    compose_file: {}", scalar(&found.compose_file)));
    if let Some(env_file) = &found.env_file {
        line(format!("    env_file: {}", scalar(env_file)));
    }
    if let (Some(example), Some(_)) = (&found.example, &found.env_file) {
        line("    check:".to_owned());
        line(format!("      settings_example: {}", scalar(example)));
    }
}

/// What no Compose file can tell, as examples that do nothing.
fn examples(text: &mut String, has_env_file: bool) {
    // `check` may stand in the file already; its examples then go inside it.
    if text.ends_with(".example\n") || text.ends_with(".sample\n") {
        text.push_str("      # min_free_disk: 10GB\n      # min_memory: 2GB\n");
    } else {
        text.push_str("    # check:\n    #   min_free_disk: 10GB\n    #   min_memory: 2GB\n");
    }
    text.push_str(
        "
    ## Addresses: http://shop.localhost on this machine, or https://shop.example.com on a server, after
    ## `orcargo gateway install` (with `--public` on a server). The port is the one inside
    ## the container; it need not be published.
    # routes:
    #   - name: shop.localhost
    #     service: <service>
    #     port: 8080

    ## Services that do their work and stop. Those that another service waits for are known already.
    # finishes: [<service>]

    ## How to ask the application whether it is healthy.
    # health:
    #   url: https://<your address>/<your health page>

    ## The command prints when the last backup was made, in seconds since 1970. It only reads.
    # backup:
    #   max_age: 26h
    #   last_backup_command: <your command>
",
    );
    if !has_env_file {
        text.push_str(
            "
    ## Updates and alerts need an env file.
    # env_file: .env
",
        );
    }
    text.push_str(
        "
    ## `update` and `rollback` need the version in the env file, and your own steps.
    ## Read https://github.com/faridlab/orcargo/blob/master/docs/guide/updates.md first, and rehearse on a copy.
    # version_setting: <NAME_IN_THE_ENV_FILE>
    # update:
    #   before_migrate:
    #     - <fetch the new images>
    #     - <stop the application>
    #     - <back up the database>
    #   migrate:
    #     - <change the database>
    #   after_migrate:
    #     - <start the new version>
    # rollback:
    #   restore_database:
    #     - <put the database back>

    ## The first start on a new server, and where `deploy` finds it.
    # install:
    #   - <your first steps>
    # server:
    #   address: <user@host>
    #   folder: /<folder on the server>

    ## Alerts. Name the settings of the env file that hold the bot and the chat, never their values.
    # watch:
    #   telegram:
    #     token_setting: <NAME_OF_THE_TOKEN>
    #     chat_setting: <NAME_OF_THE_CHAT>
",
    );
}
