//! Who asks for something: what they may do, and what is written down about them. `docs/panel.md`
//! holds the rules.

use serde::{Deserialize, Serialize};

/// What somebody may do. A later one may do all that an earlier one may.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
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
}
