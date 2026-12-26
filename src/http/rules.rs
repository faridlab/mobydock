//! Who may ask for what. Every address of the API is in the one table here; an address that is not in it
//! is refused, so a route cannot be reached because somebody forgot to say who may.
//!
//! `docs/panel.md` holds the same table for people.

use axum::http::Method;

use crate::asker::{Caller, Role};
use crate::people::{KeyId, PersonId};
use crate::store::Number;

/// Whom an address may be about. An address about a person or a key is only for somebody who signed
/// in; which persons and keys that somebody may touch is decided with the database, in one
/// transaction with the change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum About {
    /// About no person, so only the one who asks counts.
    NoPerson,
    /// The account of the one who asks.
    Yourself,
    /// People that the one who asks may manage.
    Others,
    /// The keys of the one who asks, and of people they may manage.
    OwnAndOthers,
}

/// What it takes to call one address, for somebody who is known.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Rule {
    /// The lowest role.
    lowest: Role,
    /// Whether a key may call it, and not only a person who signed in.
    key: bool,
    /// Whom it may be about.
    about: About,
    /// Whether it is also for somebody who has to set up an authenticator app first.
    setting_up: bool,
}

/// Who may call an address.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Access {
    /// Anybody: it is how somebody becomes known. What it takes is in the body, such as a code or a
    /// password.
    Nobody,
    /// Somebody who is known.
    Known(Rule),
}

/// Why a known caller may not call an address.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Denied {
    /// The role, or a key where a person must ask.
    NotAllowed,
    /// An authenticator app must be set up before anything else.
    SetUpFirst,
}

impl Rule {
    pub(crate) fn check(self, caller: &Caller) -> Result<(), Denied> {
        if caller.must_set_up && !self.setting_up {
            return Err(Denied::SetUpFirst);
        }
        let person = self.about == About::NoPerson || caller.session.is_some();
        if person && caller.role >= self.lowest && (self.key || !caller.asker.is_key()) {
            Ok(())
        } else {
            Err(Denied::NotAllowed)
        }
    }
}

/// What an address does, with the numbers that are in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Endpoint {
    /// Answered by [`crate::panel::Panel`], which reads the address itself.
    Stacks,
    Hello,
    Setup,
    SignIn,
    LookAtLink,
    UseLink,
    SignOut,
    Me,
    ChangePassword,
    Confirm,
    SetAuthenticator,
    RemoveAuthenticator,
    SignOutOthers,
    People,
    Invite,
    SetRole(PersonId),
    RemovePerson(PersonId),
    NewLink(PersonId),
    ShutOut(PersonId),
    Keys,
    MakeKey,
    EndKey(KeyId),
    Activity,
    Settings,
    ChangeSettings,
    TakeOff(Number),
    ImageApp,
    CatalogueApp,
    AppVariables(Number),
    SetAppVariable(Number),
    RemoveAppVariable(Number),
    RemoveApp(Number),
    Addresses,
    AddAddress,
    GiveName,
    RemoveAddress(i64),
    LookAtAddress(i64),
}

const fn known(lowest: Role, key: bool, about: About) -> Access {
    Access::Known(Rule {
        lowest,
        key,
        about,
        setting_up: false,
    })
}

/// The same, also for somebody who has to set up an authenticator app first.
const fn until_set_up(about: About) -> Access {
    Access::Known(Rule {
        lowest: Role::Viewer,
        key: false,
        about,
        setting_up: true,
    })
}

/// Somebody who signed in, with this role at least: a key is not enough.
const fn person(lowest: Role) -> Access {
    known(lowest, false, About::NoPerson)
}

const SEE: Access = known(Role::Viewer, true, About::NoPerson);
const OPERATE: Access = known(Role::Operator, true, About::NoPerson);
const YOURSELF: Access = known(Role::Viewer, false, About::Yourself);
const MANAGE: Access = known(Role::Admin, false, About::Others);
const KEYS: Access = known(Role::Viewer, false, About::OwnAndOthers);

/// An address: how it is asked, its path below `/api/v1/`, who may, and what it does. `*` stands
/// for a number. The function gets that number.
pub(crate) type Address = (Method, &'static str, Access, fn(i64) -> Endpoint);

/// Every address.
pub(crate) const ADDRESSES: &[Address] = &[
    (Method::GET, "hello", Access::Nobody, |_| Endpoint::Hello),
    (Method::POST, "setup", Access::Nobody, |_| Endpoint::Setup),
    (Method::POST, "session", Access::Nobody, |_| {
        Endpoint::SignIn
    }),
    (Method::POST, "link/look", Access::Nobody, |_| {
        Endpoint::LookAtLink
    }),
    (Method::POST, "link", Access::Nobody, |_| Endpoint::UseLink),
    (
        Method::DELETE,
        "session",
        until_set_up(About::Yourself),
        |_| Endpoint::SignOut,
    ),
    (Method::GET, "me", until_set_up(About::Yourself), |_| {
        Endpoint::Me
    }),
    (Method::POST, "me/password", YOURSELF, |_| {
        Endpoint::ChangePassword
    }),
    // Setting up an app asks for the password again when the sign-in is not fresh.
    (
        Method::POST,
        "me/confirm",
        until_set_up(About::Yourself),
        |_| Endpoint::Confirm,
    ),
    (
        Method::POST,
        "me/authenticator",
        until_set_up(About::Yourself),
        |_| Endpoint::SetAuthenticator,
    ),
    (Method::DELETE, "me/authenticator", YOURSELF, |_| {
        Endpoint::RemoveAuthenticator
    }),
    (Method::DELETE, "me/sessions", YOURSELF, |_| {
        Endpoint::SignOutOthers
    }),
    (Method::GET, "people", MANAGE, |_| Endpoint::People),
    (Method::POST, "people", MANAGE, |_| Endpoint::Invite),
    (Method::PATCH, "people/*", MANAGE, |id| {
        Endpoint::SetRole(PersonId(id))
    }),
    (Method::DELETE, "people/*", MANAGE, |id| {
        Endpoint::RemovePerson(PersonId(id))
    }),
    (Method::POST, "people/*/link", MANAGE, |id| {
        Endpoint::NewLink(PersonId(id))
    }),
    (Method::POST, "people/*/shut-out", MANAGE, |id| {
        Endpoint::ShutOut(PersonId(id))
    }),
    (Method::GET, "keys", KEYS, |_| Endpoint::Keys),
    (Method::DELETE, "keys/*", KEYS, |id| {
        Endpoint::EndKey(KeyId(id))
    }),
    (
        Method::POST,
        "keys",
        known(Role::Operator, false, About::Yourself),
        |_| Endpoint::MakeKey,
    ),
    (Method::GET, "activity", SEE, |_| Endpoint::Activity),
    (
        Method::GET,
        "settings",
        known(Role::Admin, false, About::NoPerson),
        |_| Endpoint::Settings,
    ),
    (
        Method::PATCH,
        "settings",
        known(Role::Owner, false, About::NoPerson),
        |_| Endpoint::ChangeSettings,
    ),
    (
        Method::DELETE,
        "stacks/*",
        known(Role::Admin, false, About::NoPerson),
        |id| Endpoint::TakeOff(Number(id)),
    ),
    (Method::GET, "addresses", SEE, |_| Endpoint::Addresses),
    (Method::POST, "apps/image", person(Role::Owner), |_| {
        Endpoint::ImageApp
    }),
    (Method::POST, "apps/catalogue", person(Role::Owner), |_| {
        Endpoint::CatalogueApp
    }),
    (
        Method::GET,
        "stacks/*/variables",
        person(Role::Owner),
        |id| Endpoint::AppVariables(Number(id)),
    ),
    (
        Method::POST,
        "stacks/*/variables",
        person(Role::Owner),
        |id| Endpoint::SetAppVariable(Number(id)),
    ),
    (
        Method::DELETE,
        "stacks/*/variables",
        person(Role::Owner),
        |id| Endpoint::RemoveAppVariable(Number(id)),
    ),
    (Method::POST, "stacks/*/remove", person(Role::Owner), |id| {
        Endpoint::RemoveApp(Number(id))
    }),
    (Method::POST, "addresses", person(Role::Admin), |_| {
        Endpoint::AddAddress
    }),
    (Method::POST, "addresses/give", person(Role::Admin), |_| {
        Endpoint::GiveName
    }),
    (Method::DELETE, "addresses/*", person(Role::Admin), |id| {
        Endpoint::RemoveAddress(id)
    }),
    (Method::POST, "addresses/*/look", OPERATE, |id| {
        Endpoint::LookAtAddress(id)
    }),
    (Method::GET, "stacks", SEE, |_| Endpoint::Stacks),
    (
        Method::GET,
        "stacks/*/services",
        person(Role::Admin),
        |_| Endpoint::Stacks,
    ),
    (Method::GET, "problems", SEE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/status", SEE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/history", SEE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/jobs", SEE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/usage", SEE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/check", OPERATE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/logs", OPERATE, |_| Endpoint::Stacks),
    (Method::GET, "stacks/*/job", OPERATE, |_| Endpoint::Stacks),
    (Method::POST, "stacks/*/act", OPERATE, |_| Endpoint::Stacks),
    (Method::POST, "stacks/*/reply", OPERATE, |_| {
        Endpoint::Stacks
    }),
];

/// Who may call an address, and what it does; nothing when there is no such address.
pub(crate) fn of(method: &Method, path: &str) -> Option<(Access, Endpoint)> {
    ADDRESSES
        .iter()
        .find_map(|(wanted, pattern, access, what)| {
            let mut parts = path.split('/');
            let mut number = 0;
            let fits = wanted == method
                && pattern.split('/').all(|want| {
                    parts.next().is_some_and(|part| {
                        if want != "*" {
                            return want == part;
                        }
                        number = part.parse().ok().filter(|_| is_number(part)).unwrap_or(-1);
                        number >= 0
                    })
                })
                && parts.next().is_none();
            fits.then(|| (*access, what(number)))
        })
}

/// Digits only, so that one number has one address.
fn is_number(part: &str) -> bool {
    part.bytes().all(|byte| byte.is_ascii_digit())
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
        let (_, what) = of(&Method::DELETE, "people/12").unwrap();
        assert_eq!(what, Endpoint::RemovePerson(PersonId(12)));
        for path in ["people/x", "people/-1", "people/+1", "people/"] {
            assert!(of(&Method::DELETE, path).is_none(), "{path}");
        }
    }
}
