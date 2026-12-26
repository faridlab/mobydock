//! The env file of a stack: which settings are there, never what they hold.

use std::collections::BTreeMap;

use crate::version::Version;

pub(crate) const REDACT: &str = "# orcargo redact ";

/// Values shorter than this are not hidden: hiding `1` or `on` would make every message unreadable.
const SHORTEST_HIDDEN: usize = 4;

/// The settings of an env file. The values never leave this type.
#[derive(Default)]
pub struct Settings(
    BTreeMap<String, String>,
    /// The name of the setting that holds the version.
    Option<String>,
    /// Secrets explicitly marked by the managed app, including values still in old container logs.
    Vec<String>,
);

impl std::fmt::Debug for Settings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_tuple("Settings").field(&self.0.keys()).finish()
    }
}

/// How the settings differ from the example.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Difference {
    /// Named in the example, absent here.
    pub missing: Vec<String>,
    /// Filled in the example, empty here.
    pub empty: Vec<String>,
    /// Still holding a text such as `<your key>` or `change-me`.
    pub placeholder: Vec<String>,
}

impl Settings {
    /// Reads the text of an env file. As in Compose, the last line of a name wins.
    #[must_use]
    pub fn parse(text: &str) -> Self {
        let mut settings = BTreeMap::new();
        let mut secrets = Vec::new();
        let mut lines = text.lines();
        while let Some(line) = lines.next() {
            let line = line.trim_start();
            let line = line.strip_prefix("export ").unwrap_or(line);
            if let Some(encoded) = line.strip_prefix(REDACT) {
                if let Ok(bytes) = data_encoding::BASE64URL_NOPAD.decode(encoded.as_bytes()) {
                    if let Ok(text) = String::from_utf8(bytes) {
                        secrets.push(text);
                    }
                }
            }
            if line.starts_with('#') {
                continue;
            }
            let Some((name, rest)) = line.split_once('=') else {
                continue;
            };
            let value = value(rest.trim_start(), &mut lines);
            settings.insert(name.trim_end().to_owned(), value);
        }
        Self(settings, None, secrets)
    }

    /// Names the setting that holds the version. A bare version there is no secret, so messages keep
    /// it; a value that is more than the version, such as an image with its version, stays hidden.
    #[must_use]
    pub(crate) fn with_version_in(mut self, name: Option<&str>) -> Self {
        self.1 = name.map(ToOwned::to_owned);
        self
    }

    /// The value of one setting, for the one place that may use it: the version.
    #[must_use]
    pub(crate) fn get(&self, name: &str) -> Option<&str> {
        self.0.get(name).map(String::as_str)
    }

    /// Compares with the example the product ships.
    #[must_use]
    pub fn compare(&self, example: &Self) -> Difference {
        let mut difference = Difference::default();
        for (name, sample) in &example.0 {
            match self.0.get(name) {
                None => difference.missing.push(name.clone()),
                Some(value) if value.is_empty() && !sample.is_empty() => {
                    difference.empty.push(name.clone());
                }
                Some(_) => {}
            }
        }
        difference.placeholder = self
            .0
            .iter()
            .filter(|(_, value)| is_placeholder(value))
            .map(|(name, _)| name.clone())
            .collect();
        difference
    }

    /// Replaces the values of the settings in a text, so messages of other programs can be shown.
    /// A plain word such as `redis` stays, unless the name of its setting sounds secret: hiding every
    /// `redis` and `file` makes a message about a failure useless.
    #[must_use]
    pub fn hide(&self, text: &str) -> String {
        let mut values: Vec<String> = self
            .0
            .iter()
            .filter(|(name, value)| {
                let version = self.1.as_ref() == Some(name) && value.parse::<Version>().is_ok();
                !version && (sounds_secret(name) || !is_plain_word(value))
            })
            .flat_map(|(_, value)| [value.clone(), without_escapes(value)])
            .chain(self.0.values().filter_map(|value| password_in(value)))
            .flat_map(|value| {
                let lines: Vec<_> = value.lines().map(|line| line.trim().to_owned()).collect();
                lines
            })
            .filter(|value| value.len() >= SHORTEST_HIDDEN)
            .collect();
        values.extend(
            self.2
                .iter()
                .flat_map(|value| [value.clone(), without_escapes(value)])
                .filter(|value| !value.is_empty()),
        );
        // Longest first, so a value inside another one leaves nothing of the longer one behind.
        values.sort_unstable_by_key(|value| std::cmp::Reverse(value.len()));
        values.iter().fold(text.to_owned(), |text, value| {
            text.replace(value.as_str(), "[hidden]")
        })
    }
}

/// One value, without its quotes. A quoted value may go on over several lines.
fn value(rest: &str, lines: &mut std::str::Lines<'_>) -> String {
    let Some(quote) = rest.chars().next().filter(|c| matches!(c, '"' | '\'')) else {
        let end = rest.find(" #").unwrap_or(rest.len());
        let value = rest.get(..end).unwrap_or(rest).trim_end();
        return if value.starts_with('#') {
            String::new()
        } else {
            value.to_owned()
        };
    };
    let mut value = String::new();
    let mut line = rest.strip_prefix(quote).unwrap_or(rest);
    loop {
        let mut escaped = false;
        for c in line.chars() {
            if c == quote && !escaped {
                return value;
            }
            escaped = c == '\\' && !escaped && quote == '"';
            value.push(c);
        }
        let Some(next) = lines.next() else {
            return value;
        };
        value.push('\n');
        line = next;
    }
}

/// The value as a program gets it when the file writes `\"` for `"`.
fn without_escapes(value: &str) -> String {
    let mut chars = value.chars();
    let mut clean = String::new();
    while let Some(c) = chars.next() {
        clean.extend(if c == '\\' { chars.next() } else { Some(c) });
    }
    clean
}

/// The password inside an address such as `postgres://shop:password@db/shop`; programs also show it alone.
fn password_in(value: &str) -> Option<String> {
    let (_, rest) = value.split_once("://")?;
    let (user, _) = rest.rsplit_once('@')?;
    let (_, password) = user.split_once(':')?;
    Some(password.to_owned())
}

fn sounds_secret(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    [
        "KEY",
        "SECRET",
        "PASS",
        "PW",
        "TOKEN",
        "CREDENTIAL",
        "AUTH",
        "PRIVATE",
        "SALT",
        "PIN",
    ]
    .iter()
    .any(|word| name.contains(word))
}

fn is_plain_word(value: &str) -> bool {
    value.len() <= 20 && value.chars().all(|c| c.is_ascii_lowercase() || c == '-')
}

fn is_placeholder(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    (value.starts_with('<') && value.ends_with('>'))
        || [
            "change-me",
            "changeme",
            "change_me",
            "replace-me",
            "replace_me",
        ]
        .iter()
        .any(|word| lower.contains(word))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_forms_compose_reads() {
        let settings = Settings::parse(
            "# comment\nA=one\nexport B = \"two # not a comment\"\nC='three' # comment\nD=four # comment\nE=\nA=last\nF=\"a\nb\"\nG=after\nH= # empty\nnot a setting\n",
        );
        let expected = [
            ("A", "last"),
            ("B", "two # not a comment"),
            ("C", "three"),
            ("D", "four"),
            ("E", ""),
            ("F", "a\nb"),
            ("G", "after"),
            ("H", ""),
        ];
        assert_eq!(
            settings.0,
            expected
                .iter()
                .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
                .collect()
        );
    }

    #[test]
    fn names_what_differs_from_the_example() {
        let example =
            Settings::parse("URL=https://example.com\nKEY=\nPASSWORD=<a password>\nMAIL=x");
        let settings = Settings::parse("URL=\nPASSWORD=<a password>\nMAIL=change-me\nEXTRA=1");
        assert_eq!(
            settings.compare(&example),
            Difference {
                missing: vec!["KEY".to_owned()],
                empty: vec!["URL".to_owned()],
                placeholder: vec!["MAIL".to_owned(), "PASSWORD".to_owned()],
            }
        );
    }

    #[test]
    fn hides_every_value_also_over_several_lines() {
        let settings =
            Settings::parse("A_KEY=secret\nB_KEY=secret-long\nC=\"first line\nsecond line\"\nD=on");
        assert_eq!(
            settings.hide("got secret-long, secret, second line; on"),
            "got [hidden], [hidden], [hidden]; on"
        );
    }

    #[test]
    fn hides_a_secret_in_the_form_a_program_shows_it() {
        let settings = Settings::parse(
            "A=\"pa\\\"ss99\"\nURL=postgres://shop:horse@db/shop\nROOT_PW=battery\nB=https://example.com/a",
        );
        assert_eq!(
            settings.hide("pa\"ss99, horse, battery, shop at db"),
            "[hidden], [hidden], [hidden], shop at db"
        );
    }

    #[test]
    fn a_plain_word_stays_readable_unless_its_setting_sounds_secret() {
        let settings = Settings::parse("CACHE=redis\nDB_PASSWORD=horse\nDB_USER=shop7");
        assert_eq!(
            settings.hide("redis refused horse for shop7"),
            "redis refused [hidden] for [hidden]"
        );
    }

    #[test]
    fn debug_shows_names_only() {
        let shown = format!("{:?}", Settings::parse("KEY=secret"));
        assert!(
            shown.contains("KEY") && !shown.contains("secret"),
            "{shown}"
        );
    }
}
