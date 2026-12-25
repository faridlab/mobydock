//! Who may ask for what. Every address of the API is in the one table here; an address that is not in it
//! is refused, so a route cannot be reached because somebody forgot to say who may.
//!
//! `docs/panel.md` says what the table holds when there are people.

use axum::http::Method;

/// What somebody may do. A later one may do all that an earlier one may.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Role {
    /// Sees how the stacks are.
    Viewer,
    /// Also reads what programs wrote, and changes a stack.
    Operator,
}

/// Whom an address may be about.
#[derive(Debug, Clone, Copy)]
pub(crate) enum About {
    /// About no person, so only the one who asks counts.
    NoPerson,
}

/// Who is asking. It is with every request that reaches the router.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Who {
    /// Somebody who has the key of this machine.
    KeyHolder,
}

impl Who {
    fn role(self) -> Role {
        match self {
            Self::KeyHolder => Role::Operator,
        }
    }

    fn is_key(self) -> bool {
        match self {
            Self::KeyHolder => true,
        }
    }
}

/// What it takes to call one address.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Rule {
    /// The lowest role.
    lowest: Role,
    /// Whether a key may call it, and not only a person who signed in.
    key: bool,
    /// Whom it may be about.
    about: About,
}

impl Rule {
    pub(crate) fn allows(self, who: Who) -> bool {
        let about = match self.about {
            About::NoPerson => true,
        };
        about && who.role() >= self.lowest && (self.key || !who.is_key())
    }
}

const fn stacks(lowest: Role) -> Rule {
    Rule {
        lowest,
        key: true,
        about: About::NoPerson,
    }
}

const SEE: Rule = stacks(Role::Viewer);
const OPERATE: Rule = stacks(Role::Operator);

/// Every address, below `/api/v1/`. `*` stands for one part, such as the number of a stack.
const ADDRESSES: &[(Method, &str, Rule)] = &[
    (Method::GET, "stacks", SEE),
    (Method::GET, "stacks/*/status", SEE),
    (Method::GET, "stacks/*/history", SEE),
    (Method::GET, "stacks/*/jobs", SEE),
    (Method::GET, "stacks/*/usage", SEE),
    (Method::GET, "stacks/*/check", OPERATE),
    (Method::GET, "stacks/*/logs", OPERATE),
    (Method::GET, "stacks/*/job", OPERATE),
    (Method::POST, "stacks/*/act", OPERATE),
    (Method::POST, "stacks/*/reply", OPERATE),
];

/// The rule of an address, or nothing when there is no such address.
pub(crate) fn of(method: &Method, path: &str) -> Option<Rule> {
    ADDRESSES
        .iter()
        .find(|(wanted, pattern, _)| {
            let mut parts = path.split('/');
            wanted == method
                && pattern
                    .split('/')
                    .all(|want| parts.next().is_some_and(|part| want == "*" || want == part))
                && parts.next().is_none()
        })
        .map(|(.., rule)| *rule)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_in_the_table_as_a_whole_or_not_at_all() {
        assert!(of(&Method::GET, "stacks").is_some());
        assert!(of(&Method::GET, "stacks/7/logs").is_some());
        for path in ["", "stacks/", "stacks/7", "stacks/7/logs/", "stacks/7/act"] {
            assert!(of(&Method::GET, path).is_none(), "{path}");
        }
        assert!(of(&Method::DELETE, "stacks").is_none());
    }
}
