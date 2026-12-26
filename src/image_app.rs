//! The Compose document for a single image. Docker supplies any registry credentials.

use serde::Deserialize;
use thiserror::Error;

#[derive(Deserialize)]
#[serde(try_from = "String")]
pub(crate) struct Reference(String);

#[derive(Debug, Error)]
#[error("give a Docker image reference such as nginx:1.28 or registry.example.com/team/app:1")]
pub(crate) struct InvalidReference;

impl TryFrom<String> for Reference {
    type Error = InvalidReference;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        // The registry can include a port or an IPv6 address. Docker validates the complete
        // reference when it pulls. Keep URLs, credentials and Compose interpolation out here.
        let (name, digest) = text
            .split_once('@')
            .map_or((text.as_str(), None), |(name, digest)| (name, Some(digest)));
        let good_digest = digest.is_none_or(|digest| {
            digest.strip_prefix("sha256:").is_some_and(|hash| {
                hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        });
        if !name.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '[')
            || text.len() > 512
            || name.contains("://")
            || !good_digest
            || !name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"./:_-[]".contains(&byte))
        {
            return Err(InvalidReference);
        }
        Ok(Self(text))
    }
}

impl Reference {
    pub(crate) fn compose(&self) -> String {
        // JSON quoting is valid YAML and keeps the reference in one scalar.
        let image = serde_json::json!(&self.0);
        format!("services:\n  app:\n    image: {image}\n    env_file: .env\n")
    }
}
