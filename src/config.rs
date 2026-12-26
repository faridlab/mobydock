//! The settings file, `orcargo.yaml`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use std::num::NonZeroU16;

use serde::Deserialize;
use thiserror::Error;

use crate::gateway::name::Name;
use crate::gateway::plan::PER_STACK;

use crate::units::{Bytes, Length};

/// The name of the settings file.
pub const FILE_NAME: &str = "orcargo.yaml";

/// The JSON schema of the settings file, for editors. A test keeps it the same as the types below.
pub const SCHEMA: &str = include_str!("../schema/orcargo.schema.json");

/// Why the settings file cannot be used.
#[derive(Debug, Error)]
pub enum ConfigError {
    /// No settings file here or in a parent folder.
    #[error("no {FILE_NAME} in {0}, in its deployment folder, or in a folder above it")]
    NotFound(PathBuf),
    /// The file exists but cannot be read.
    #[error("cannot read {path}: {source}")]
    Read {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: std::io::Error,
    },
    /// The file is not valid.
    #[error("{path} is not valid: {source}")]
    Parse {
        /// The file.
        path: PathBuf,
        /// What went wrong.
        source: Box<serde_saphyr::Error>,
    },
    /// The file was written for another version of this tool.
    #[error("{path} says version {found}; this orcargo reads version 1")]
    Version {
        /// The file.
        path: PathBuf,
        /// The version it names.
        found: u32,
    },
    /// The health address is not a web address.
    #[error("the health address of `{0}` must start with http:// or https://")]
    HealthUrl(String),
    /// The settings to update an environment are not complete.
    #[error("`{environment}` cannot be updated: {reason}")]
    Update {
        /// The environment.
        environment: String,
        /// What is missing.
        reason: &'static str,
    },
    /// The folder on the server is not a full path.
    #[error("the server folder of `{0}` must be a full path, such as /srv/shop")]
    ServerFolder(String),
    /// The settings to watch an environment are not complete.
    #[error("`{environment}` cannot be watched: {reason}")]
    Watch {
        /// The environment.
        environment: String,
        /// What is wrong.
        reason: &'static str,
    },
    /// The addresses of an environment are not right.
    #[error("the routes of `{environment}` are not right: {reason}")]
    Routes {
        /// The environment.
        environment: String,
        /// What is wrong.
        reason: String,
    },
    /// The environment asked for is not in the file.
    #[error("there is no environment `{asked}`; the file has: {known}")]
    UnknownEnvironment {
        /// The name asked for.
        asked: String,
        /// The names in the file.
        known: String,
    },
    /// Several environments and none was chosen.
    #[error("choose an environment with --env: {0}")]
    ChooseEnvironment(String),
}

/// The settings file as written.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    version: u32,
    /// The name of the stack, shown in reports.
    pub name: String,
    environments: BTreeMap<String, Environment>,
}

impl Config {
    /// Every environment of the file with its name, in the order of the names.
    pub fn environments(&self) -> impl Iterator<Item = (&str, &Environment)> {
        self.environments
            .iter()
            .map(|(name, environment)| (name.as_str(), environment))
    }
}

/// One place the stack runs, such as `dev` or `production`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Environment {
    /// The Compose file, relative to the settings file.
    pub compose_file: PathBuf,
    /// The file with the settings of the stack. Without it, Compose reads `.env` by itself.
    pub env_file: Option<PathBuf>,
    /// Services that do their work and stop, so a stopped one is not a problem.
    #[serde(default)]
    pub finishes: Vec<String>,
    /// What `check` looks at besides the basics.
    #[serde(default)]
    pub check: CheckConfig,
    /// How to ask the application itself whether it is healthy.
    #[serde(default)]
    pub health: HealthConfig,
    /// How to learn when the last backup was made.
    pub backup: Option<BackupConfig>,
    /// The setting in the env file that holds the version, or an image with its version.
    pub version_setting: Option<String>,
    /// Whether to ask before every change.
    #[serde(default = "yes")]
    pub confirm: bool,
    /// The steps of an update.
    pub update: Option<UpdateConfig>,
    /// The steps of going back.
    #[serde(default)]
    pub rollback: RollbackConfig,
    /// How to watch, and whom to tell.
    pub watch: Option<WatchConfig>,
    /// The steps of the first start on a new server.
    #[serde(default)]
    pub install: Vec<String>,
    /// Where `deploy` finds the server.
    pub server: Option<ServerConfig>,
    /// The names under which visitors reach services of the stack, through the gateway.
    #[serde(default)]
    pub routes: Vec<Route>,
}

/// One name under which visitors reach a service.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Route {
    /// The name, such as `shop.example.com` or `shop.localhost`.
    pub name: Name,
    /// The service of the Compose file.
    pub service: String,
    /// The port inside its containers; it need not be published.
    pub port: NonZeroU16,
}

/// Where `deploy` finds the server.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ServerConfig {
    /// What `ssh` takes: `user@host`, or a name from `~/.ssh/config`.
    pub address: Option<String>,
    /// The folder on the server that gets the files of the folder this settings file is in.
    pub folder: String,
    /// What stands before the version in a git tag, such as `v`.
    #[serde(default)]
    pub tag_prefix: String,
}

/// How to watch, and whom to tell.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WatchConfig {
    /// The time between two looks.
    #[serde(default = "one_minute")]
    pub every: Length,
    /// The chat that gets the alerts.
    pub telegram: TelegramConfig,
}

/// Which settings in the env file hold the bot and the chat. The values themselves do not belong in
/// the settings file, which is often in a repository.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TelegramConfig {
    /// The name of the setting with the token of the bot.
    pub token_setting: String,
    /// The name of the setting with the number of the chat.
    pub chat_setting: String,
}

impl Environment {
    /// An environment that only names its files, as a file with nothing else set would.
    #[must_use]
    pub fn of(compose_file: PathBuf, env_file: Option<PathBuf>) -> Self {
        Self {
            compose_file,
            env_file,
            finishes: Vec::new(),
            check: CheckConfig::default(),
            health: HealthConfig::default(),
            backup: None,
            version_setting: None,
            confirm: yes(),
            update: None,
            rollback: RollbackConfig::default(),
            watch: None,
            install: Vec::new(),
            server: None,
            routes: Vec::new(),
        }
    }

    /// The rules that hold between settings, which reading the file alone does not check.
    ///
    /// # Errors
    /// The first rule that does not hold; `name` is the name of this environment.
    pub fn verify(&self, name: &str) -> Result<(), ConfigError> {
        let environment = || name.to_owned();
        if let Some(url) = &self.health.url {
            if !url.starts_with("http://") && !url.starts_with("https://") {
                return Err(ConfigError::HealthUrl(environment()));
            }
        }
        if self.update.is_some() || !self.install.is_empty() {
            let reason = if self.version_setting.is_none() {
                Some("`version_setting` is missing")
            } else if self.env_file.is_none() {
                Some("`env_file` is missing, and the version is kept there")
            } else {
                None
            };
            if let Some(reason) = reason {
                return Err(ConfigError::Update {
                    environment: environment(),
                    reason,
                });
            }
        }
        if let Some(server) = &self.server {
            if !server.folder.starts_with('/') || server.folder.trim_end_matches('/').is_empty() {
                return Err(ConfigError::ServerFolder(environment()));
            }
        }
        if self.routes.len() > PER_STACK {
            return Err(ConfigError::Routes {
                environment: environment(),
                reason: format!("a stack has at most {PER_STACK} names"),
            });
        }
        for (at, route) in self.routes.iter().enumerate() {
            let twice = self
                .routes
                .iter()
                .take(at)
                .any(|one| one.name == route.name);
            let reason = if route.service.is_empty() {
                Some(format!("`{}` names no service", route.name))
            } else if twice {
                Some(format!("`{}` is there twice", route.name))
            } else {
                None
            };
            if let Some(reason) = reason {
                return Err(ConfigError::Routes {
                    environment: environment(),
                    reason,
                });
            }
        }
        if let Some(watch) = &self.watch {
            let reason = if self.env_file.is_none() {
                Some("`env_file` is missing, and the bot and the chat are named there")
            } else if watch.every.0 < std::time::Duration::from_secs(10) {
                Some("`every` must be at least 10s")
            } else {
                None
            };
            if let Some(reason) = reason {
                return Err(ConfigError::Watch {
                    environment: environment(),
                    reason,
                });
            }
        }
        Ok(())
    }
}

fn one_minute() -> Length {
    Length(std::time::Duration::from_mins(1))
}

fn yes() -> bool {
    true
}

/// The steps of an update, in three parts, because what may happen after a failure depends on the part.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateConfig {
    /// Fetch, stop, back up. After a failure here the old version starts again.
    pub before_migrate: Vec<String>,
    /// Change the database. From here on, only a person decides to go back.
    #[serde(default)]
    pub migrate: Vec<String>,
    /// Start the new version.
    pub after_migrate: Vec<String>,
}

/// The steps of going back.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RollbackConfig {
    /// Put the database back to the moment before the migration. Empty when a person does that by hand.
    #[serde(default)]
    pub restore_database: Vec<String>,
    /// Start the old version. Without it, `docker compose up -d` does.
    #[serde(default)]
    pub start: Vec<String>,
}

/// What `check` looks at besides the basics.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckConfig {
    /// An example of the env file; settings named there and missing here are reported.
    pub settings_example: Option<PathBuf>,
    /// The least free disk space.
    pub min_free_disk: Option<Bytes>,
    /// The least memory of the machine Docker runs on.
    pub min_memory: Option<Bytes>,
    /// Commands of the product that must succeed.
    #[serde(default)]
    pub commands: Vec<String>,
}

/// How to ask the application itself whether it is healthy.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HealthConfig {
    /// An address that answers with a success code while the application works.
    pub url: Option<String>,
    /// A command that succeeds while the application works.
    pub command: Option<String>,
    /// How long a new version may take to become healthy.
    #[serde(default = "two_minutes")]
    pub wait: Length,
    /// The certificate to look at. Without it, the one of `url`.
    pub certificate: Option<CertificateConfig>,
}

/// The certificate of a web address.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CertificateConfig {
    /// The setting in the env file that holds the address, such as `APP_URL`.
    pub address_setting: String,
}

impl Default for HealthConfig {
    fn default() -> Self {
        Self {
            url: None,
            command: None,
            wait: two_minutes(),
            certificate: None,
        }
    }
}

fn two_minutes() -> Length {
    Length(std::time::Duration::from_mins(2))
}

/// How to make a backup and learn when the last one was made.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackupConfig {
    /// The oldest the last backup may be.
    pub max_age: Length,
    /// A command that prints the time of the last backup in seconds since 1970.
    pub last_backup_command: String,
    /// The command that makes a backup now.
    pub command: Option<String>,
}

/// One environment, with everything needed to look at it.
#[derive(Debug)]
pub struct Stack {
    /// The name of the stack.
    pub name: String,
    /// The name of the environment.
    pub environment: String,
    /// The settings file.
    pub file: PathBuf,
    /// The folder of the settings file; every path and command starts here.
    pub folder: PathBuf,
    /// The settings of the environment.
    pub settings: Environment,
}

impl Stack {
    /// A path from the settings file as a full path.
    #[must_use]
    pub fn path(&self, path: &Path) -> PathBuf {
        self.folder.join(path)
    }
}

/// Finds the settings file in `start`, its `deployment` folder, or the same in a folder above it.
///
/// # Errors
/// When there is none.
pub fn find(start: &Path) -> Result<PathBuf, ConfigError> {
    start
        .ancestors()
        .flat_map(|folder| {
            [
                folder.join(FILE_NAME),
                folder.join("deployment").join(FILE_NAME),
            ]
        })
        .find(|path| path.is_file())
        .ok_or_else(|| ConfigError::NotFound(start.to_path_buf()))
}

/// Reads the settings file and picks one environment.
///
/// # Errors
/// When the file cannot be read or is not valid, or the environment is not clear.
pub fn load(path: &Path, environment: Option<&str>) -> Result<Stack, ConfigError> {
    let text = std::fs::read_to_string(path).map_err(|source| ConfigError::Read {
        path: path.to_path_buf(),
        source,
    })?;
    pick(parse(&text, path)?, path, environment)
}

/// Reads the text of a settings file. The rules between settings are [`Environment::verify`].
///
/// # Errors
/// When the text is not a settings file of the version this tool reads; `path` names it in the message.
pub fn parse(text: &str, path: &Path) -> Result<Config, ConfigError> {
    let config: Config = serde_saphyr::from_str(text).map_err(|source| ConfigError::Parse {
        path: path.to_path_buf(),
        source: Box::new(source),
    })?;
    if config.version != 1 {
        return Err(ConfigError::Version {
            path: path.to_path_buf(),
            found: config.version,
        });
    }
    Ok(config)
}

fn pick(config: Config, file: &Path, asked: Option<&str>) -> Result<Stack, ConfigError> {
    let known = config
        .environments
        .keys()
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let mut environments = config.environments;
    let (environment, settings) = match asked {
        Some(asked) => {
            environments
                .remove_entry(asked)
                .ok_or_else(|| ConfigError::UnknownEnvironment {
                    asked: asked.to_owned(),
                    known,
                })?
        }
        None if environments.len() == 1 => environments
            .pop_first()
            .ok_or(ConfigError::ChooseEnvironment(known))?,
        None => return Err(ConfigError::ChooseEnvironment(known)),
    };
    settings.verify(&environment)?;
    Ok(Stack {
        name: config.name,
        environment,
        file: file.to_owned(),
        folder: file.parent().unwrap_or(Path::new(".")).to_owned(),
        settings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TWO: &str = "
version: 1
name: shop
environments:
  dev: {compose_file: compose.dev.yaml}
  production:
    compose_file: compose.yaml
    env_file: .env
    backup: {max_age: 26h, last_backup_command: ./last.sh}
";

    fn stack(text: &str, environment: Option<&str>) -> Result<Stack, ConfigError> {
        pick(
            serde_saphyr::from_str(text).unwrap(),
            Path::new("/srv/shop/orcargo.yaml"),
            environment,
        )
    }

    #[test]
    fn picks_the_environment_asked_for() {
        let stack = stack(TWO, Some("production")).unwrap();
        assert_eq!(stack.environment, "production");
        assert_eq!(
            stack.path(&stack.settings.compose_file),
            PathBuf::from("/srv/shop/compose.yaml")
        );
    }

    #[test]
    fn asks_to_choose_between_several() {
        let error = stack(TWO, None).unwrap_err().to_string();
        assert!(error.contains("dev, production"), "{error}");
        let error = stack(TWO, Some("uat")).unwrap_err().to_string();
        assert!(error.contains("`uat`"), "{error}");
    }

    #[test]
    fn a_misspelled_setting_is_refused() {
        let text = TWO.replace("env_file", "envfile");
        let error = serde_saphyr::from_str::<Config>(&text)
            .unwrap_err()
            .to_string();
        assert!(error.contains("envfile"), "{error}");
    }

    #[test]
    fn an_update_needs_a_place_for_the_version() {
        let text = TWO.replace(
            "    env_file: .env\n",
            "    env_file: .env\n    update: {before_migrate: [], after_migrate: []}\n",
        );
        let error = stack(&text, Some("production")).unwrap_err().to_string();
        assert!(error.contains("version_setting"), "{error}");
    }

    #[test]
    fn routes_name_a_service_and_each_name_once() {
        let text = |routes: &str| {
            format!("version: 1\nname: shop\nenvironments:\n  dev: {{compose_file: c.yaml, routes: [{routes}]}}\n")
        };
        let one = "{name: shop.localhost, service: web, port: 80}";
        let found = stack(&text(one), None).unwrap();
        assert_eq!(found.settings.routes[0].name.as_str(), "shop.localhost");
        for (routes, word) in [
            (format!("{one}, {one}"), "twice"),
            (
                "{name: a.localhost, service: '', port: 80}".to_owned(),
                "no service",
            ),
        ] {
            let error = stack(&text(&routes), None).unwrap_err().to_string();
            assert!(error.contains(word), "{error}");
        }
        for (routes, word) in [
            ("{name: shop, service: web, port: 80}", "no dot"),
            ("{name: shop.localhost, service: web, port: 0}", "0"),
            ("{name: shop.localhost, service: web}", "port"),
        ] {
            let error = serde_saphyr::from_str::<Config>(&text(routes))
                .unwrap_err()
                .to_string();
            assert!(error.contains(word), "{error}");
        }
    }

    #[test]
    fn the_health_address_must_be_a_web_address() {
        let text = "
version: 1
name: shop
environments:
  dev: {compose_file: c.yaml, health: {url: 'file:///etc/passwd'}}
";
        assert!(matches!(stack(text, None), Err(ConfigError::HealthUrl(_))));
    }
}
