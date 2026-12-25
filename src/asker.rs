//! Who asks for something: what they may do, and what is written down about them. `docs/panel.md`
//! holds the rules.

use std::fmt;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::machine::Machine;
use crate::people::{is_plain, SessionId};

/// What somebody may do. A later one may do all that an earlier one may.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Sees how the stacks are, without the text of programs.
    Viewer,
    /// Also reads what programs wrote, and changes a stack.
    Operator,
    /// Also manages viewers and operators.
    Admin,
    /// Also manages admins and owners.
    Owner,
}

impl Role {
    /// Every role, the lowest first.
    pub const ALL: [Self; 4] = [Self::Viewer, Self::Operator, Self::Admin, Self::Owner];

    /// The word for it.
    #[must_use]
    pub const fn word(self) -> &'static str {
        match self {
            Self::Viewer => "viewer",
            Self::Operator => "operator",
            Self::Admin => "admin",
            Self::Owner => "owner",
        }
    }

    /// The role of this word.
    #[must_use]
    pub fn of(word: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|role| role.word() == word)
    }

    /// Whether somebody with this role may invite, change and remove somebody with that one. The
    /// same answer says which roles they may give.
    #[must_use]
    pub fn manages(self, other: Self) -> bool {
        match self {
            Self::Owner => true,
            Self::Admin => other <= Self::Operator,
            Self::Operator | Self::Viewer => false,
        }
    }
}

impl Asker {
    /// The number of the person who asks, when it is one of the accounts or their key.
    #[must_use]
    pub(crate) fn person(&self) -> Option<i64> {
        match self {
            Self::Person { id, .. } => Some(*id),
            Self::Key { person_id, .. } => Some(*person_id),
            Self::Terminal { .. } | Self::WebKey => None,
        }
    }
}

/// Takes out of an answer for a key every name but those of its own person, wherever somebody is
/// named. Names of people are for who is signed in; the numbers stay, so a key knows its own.
pub(crate) fn without_other_names(answer: &mut Value, own: i64) {
    match answer {
        Value::Array(all) => all.iter_mut().for_each(|one| without_other_names(one, own)),
        Value::Object(fields) => {
            let number = |name| fields.get(name).and_then(Value::as_i64);
            let names: &[&str] = match fields.get("kind").and_then(Value::as_str) {
                Some("person") if number("id") != Some(own) => &["name"],
                Some("key") if number("person_id") != Some(own) => &["name", "person"],
                Some("terminal") => &["user"],
                _ => &[],
            };
            for name in names {
                if let Some(value) = fields.get_mut(*name) {
                    *value = Value::String(String::new());
                }
            }
            fields
                .values_mut()
                .for_each(|one| without_other_names(one, own));
        }
        _ => {}
    }
}

impl fmt::Display for Role {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.word())
    }
}

/// Who asked for a change, or answered its question. It is written into the files of the change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Asker {
    /// In a terminal of this machine.
    Terminal {
        /// The system's name of the user.
        user: String,
    },
    /// Whoever holds the key of `orcargo web`.
    WebKey,
    /// Somebody who signed in.
    Person {
        /// Their number.
        id: i64,
        /// Their name.
        name: String,
    },
    /// A key for programs.
    Key {
        /// The number of the key.
        id: i64,
        /// Its name.
        name: String,
        /// The number of the person it belongs to.
        person_id: i64,
        /// The name of that person.
        person: String,
    },
}

impl Asker {
    /// The one at a terminal of this machine, by the name the system has for the user; nothing when
    /// the system does not tell it.
    #[must_use]
    pub fn at_terminal(machine: &impl Machine) -> Option<Self> {
        let output = machine
            .run("id", &["-un"], Duration::from_secs(10))
            .ok()
            .filter(|output| output.success)?;
        Self::terminal(output.stdout.trim())
    }

    /// A user of the system. A name with characters that are not seen as themselves is not used.
    fn terminal(user: &str) -> Option<Self> {
        let user = if user.chars().all(is_plain) {
            user
        } else {
            "unknown"
        };
        (!user.is_empty()).then(|| Self::Terminal {
            user: user.to_owned(),
        })
    }

    /// Whether it is a key, which some addresses do not take.
    #[must_use]
    pub fn is_key(&self) -> bool {
        matches!(self, Self::WebKey | Self::Key { .. })
    }

    /// May this one answer a question of a change that `began` started? People may answer for each
    /// other, as the page that asked may be closed. A key for programs answers its own changes only.
    #[must_use]
    pub fn may_answer(&self, began: Option<&Self>) -> bool {
        match self {
            Self::Key { id, .. } => {
                matches!(began, Some(Self::Key { id: other, .. }) if other == id)
            }
            Self::Terminal { .. } | Self::WebKey | Self::Person { .. } => true,
        }
    }
}

/// Who a request comes from, as the server learned it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caller {
    /// Who.
    pub asker: Asker,
    /// What they may do now.
    pub role: Role,
    /// Their session, when they signed in.
    pub session: Option<SessionId>,
    /// Whether they may do nothing but set up an authenticator app.
    pub must_set_up: bool,
}

impl Caller {
    /// Somebody without a session of the panel, such as a key.
    #[must_use]
    pub const fn new(asker: Asker, role: Role) -> Self {
        Self {
            asker,
            role,
            session: None,
            must_set_up: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn who_may_manage_whom_is_as_the_table_says() {
        for actor in Role::ALL {
            for other in Role::ALL {
                let expected = match actor {
                    Role::Owner => true,
                    Role::Admin => matches!(other, Role::Viewer | Role::Operator),
                    _ => false,
                };
                assert_eq!(actor.manages(other), expected, "{actor} about {other}");
            }
            assert_eq!(Role::of(actor.word()), Some(actor));
        }
        assert_eq!(Role::of("root"), None);
    }

    #[test]
    fn the_name_of_the_user_of_the_system_passes_the_filter_of_the_activity() {
        let user = |name: &str| match Asker::terminal(name) {
            Some(Asker::Terminal { user }) => Some(user),
            _ => None,
        };
        assert_eq!(user("ann").as_deref(), Some("ann"));
        for name in ["ann\u{202e}", "a\nb", "a\u{200b}"] {
            assert_eq!(user(name).as_deref(), Some("unknown"), "{name:?}");
        }
        assert_eq!(user(""), None);
    }
}
