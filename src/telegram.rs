//! Sends a message to a Telegram chat.

use std::time::Duration;

use serde::Deserialize;
use thiserror::Error;

use crate::config::TelegramConfig;
use crate::machine::{Machine, RunError};
use crate::probe::message_of;
use crate::settings::Settings;

const LIMIT: Duration = Duration::from_secs(20);

/// Why a chat cannot be used.
#[derive(Debug, Error)]
pub enum ChatError {
    /// A setting is missing or empty in the env file.
    #[error("the setting `{0}` is missing or empty in the env file")]
    Missing(String),
    /// The token cannot be one of Telegram.
    #[error("the setting `{0}` does not hold a Telegram bot token")]
    NotAToken(String),
}

/// Why a message was not delivered.
#[derive(Debug, Error)]
pub enum SendError {
    /// `curl` cannot run.
    #[error(transparent)]
    Run(#[from] RunError),
    /// No answer came.
    #[error("Telegram does not answer: {0}")]
    NoAnswer(String),
    /// Telegram answered that it will not send this.
    #[error("Telegram refused the message: {0}")]
    Refused(String),
}

/// One chat, and the bot that writes in it.
pub struct Chat {
    token: String,
    id: String,
    /// The env file, whose values stay out of messages about a failure.
    settings: Settings,
}

impl std::fmt::Debug for Chat {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Chat").finish_non_exhaustive()
    }
}

impl Chat {
    /// Finds the bot and the chat in the env file.
    ///
    /// # Errors
    /// When a setting is missing or cannot be right.
    pub fn new(config: &TelegramConfig, settings: Settings) -> Result<Self, ChatError> {
        let get = |name: &str| {
            settings
                .get(name)
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .ok_or_else(|| ChatError::Missing(name.to_owned()))
        };
        let (token, id) = (get(&config.token_setting)?, get(&config.chat_setting)?);
        // The token becomes a part of an address, so nothing else may be in it.
        let allowed = |c: char| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-');
        if !token.contains(':') || !token.chars().all(allowed) {
            return Err(ChatError::NotAToken(config.token_setting.clone()));
        }
        Ok(Self {
            token,
            id,
            settings,
        })
    }

    /// Sends one message.
    ///
    /// # Errors
    /// When it was not delivered, or nobody can tell.
    pub fn send(&self, machine: &dyn Machine, text: &str) -> Result<(), SendError> {
        #[derive(Deserialize)]
        struct Answer {
            ok: bool,
            #[serde(default)]
            description: String,
        }
        // Everyone on the machine can read the arguments of a program, so the token goes in another way.
        let request = format!(
            "url = {}\ndata-urlencode = {}\ndata-urlencode = {}\n",
            quoted(&format!(
                "https://api.telegram.org/bot{}/sendMessage",
                self.token
            )),
            quoted(&format!("chat_id={}", self.id)),
            quoted(&format!("text={text}")),
        );
        let args = [
            "--disable",
            "--silent",
            "--show-error",
            "--max-time",
            "15",
            "--proto",
            "=https",
            "--config",
            "-",
        ];
        let output = machine.feed("curl", &args, &request, LIMIT)?;
        match serde_json::from_str::<Answer>(&output.stdout) {
            Ok(answer) if output.success && answer.ok => Ok(()),
            Ok(answer) if output.success => Err(SendError::Refused(message_of(
                &self.settings,
                &answer.description,
            ))),
            _ => Err(SendError::NoAnswer(message_of(
                &self.settings,
                &output.stderr,
            ))),
        }
    }
}

/// A value in a settings file of `curl`.
fn quoted(text: &str) -> String {
    let mut quoted = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\n' => quoted.push_str("\\n"),
            '\r' => quoted.push_str("\\r"),
            c => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_cannot_add_a_line_to_the_request() {
        assert_eq!(quoted("a\"\nurl = \"b\\"), r#""a\"\nurl = \"b\\""#);
    }

    #[test]
    fn a_token_that_would_change_the_address_is_refused() {
        let config = TelegramConfig {
            token_setting: "TOKEN".to_owned(),
            chat_setting: "CHAT".to_owned(),
        };
        let chat = |text| Chat::new(&config, Settings::parse(text));
        assert!(chat("TOKEN=12:ab_C-d\nCHAT=-5").is_ok());
        assert!(matches!(
            chat("TOKEN=12:ab/../x\nCHAT=5"),
            Err(ChatError::NotAToken(_))
        ));
        assert!(matches!(
            chat("TOKEN=12:ab\nCHAT="),
            Err(ChatError::Missing(_))
        ));
    }
}
