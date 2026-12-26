//! The addresses about people: what each takes, and what it answers. `docs/api.md` shows every one.
//!
//! Who may call an address is settled before a request gets here, in `http::rules`. What somebody
//! may do to another is settled by the store, in the transaction that does it. A request is read
//! into types here, once; what was sent is never put into an error or a log.

use std::sync::Arc;

use axum::http::StatusCode;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::activity::{self, At};
use super::{Accounts, WEB};
use crate::apps;
use crate::asker::{Caller, Role};
use crate::catalogue;
use crate::http::{Endpoint, ForNobody, Vouched};
use crate::image_app;
use crate::machine::{Local, Machine};
use crate::panel::{refuse, shown_to, unknown, Panel, Refusal};
use crate::people::{
    AppCode, DeviceToken, KeyId, KeyName, LinkCode, Moment, Name, NewPassword, Password, PersonId,
    SessionId,
};
use crate::store::{
    AccessError, Change, Confirmed, KeyInfo, LinkLook, PasswordChange, Person, SessionInfo,
    SessionStart, SignIn, SignedIn, Stopped,
};
use crate::variables;

type Answer = Result<String, Refusal>;

/// The body of a refusal that the page acts on: give the password again.
const NEEDS_CONFIRM: &str = r#"{"needs":"confirm"}"#;
/// The same: set up an authenticator app.
const NEEDS_AUTHENTICATOR: &str = r#"{"needs":"authenticator"}"#;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Setup {
    code: String,
    name: String,
    password: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Login {
    name: String,
    password: String,
    code: Option<String>,
    device: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Look {
    code: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Link {
    code: String,
    password: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChangeOfPassword {
    old: String,
    new: String,
    code: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Again {
    password: String,
    code: Option<String>,
}

/// Without a code, setting up begins; with one, it ends.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Authenticator {
    code: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Invitation {
    name: String,
    role: Role,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewRole {
    role: Role,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewKey {
    name: String,
    role: Role,
    days: Option<u16>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    authenticator_required: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ImageApp {
    name: String,
    image: image_app::Reference,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CatalogueApp {
    name: String,
    recipe: catalogue::Recipe,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RemoveVariable {
    name: variables::Name,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RemoveApp {
    name: String,
}

/// An address that takes nothing.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Nothing {}

#[derive(Serialize)]
struct Done {}

#[derive(Serialize)]
struct Hello {
    mode: &'static str,
    setup: bool,
}

/// A new session, for the one who just showed who they are.
#[derive(Serialize)]
struct Session<'a> {
    token: &'a str,
    device: &'a str,
}

/// The password is right, and the code of the authenticator app is missing.
#[derive(Serialize)]
struct Needs {
    needs: &'static str,
}

const NEEDS_CODE: Needs = Needs { needs: "code" };

#[derive(Serialize)]
struct Me {
    id: PersonId,
    name: String,
    role: Role,
    authenticator: bool,
    must_set_up: bool,
    /// Until when a link of the terminal for them works, which using another link does not end.
    terminal_link_until: Option<Moment>,
    sessions: Vec<SessionInfo>,
}

#[derive(Serialize)]
struct Keys {
    /// The keys that stay after a change of the password.
    keys: Vec<KeyInfo>,
}

#[derive(Serialize)]
struct Secret<'a> {
    secret: &'a str,
    address: &'a str,
}

#[derive(Serialize)]
struct Invited<'a> {
    id: PersonId,
    code: &'a str,
}

#[derive(Serialize)]
struct Code<'a> {
    code: &'a str,
}

#[derive(Serialize)]
struct MadeKey<'a> {
    id: KeyId,
    key: &'a str,
    ends: Moment,
}

#[derive(Serialize)]
struct PanelSettings {
    authenticator_required: bool,
    would_stop: Stopped,
}

#[derive(Serialize)]
struct Changed {
    stopped: Stopped,
}

/// What a request brought along.
pub(crate) struct Request<'a> {
    pub(crate) endpoint: Endpoint,
    /// Nobody at an address for nobody.
    pub(crate) caller: Option<&'a Caller>,
    pub(crate) query: &'a str,
    pub(crate) body: &'a str,
}

/// Whose link or browser a request to an address for nobody brings; nothing for a stranger. It only
/// reads: the address judges again what it was given.
pub(super) fn vouches(accounts: &Accounts, asked: ForNobody, body: &str) -> Option<Vouched> {
    let link = |code: String| {
        let (code, now) = (LinkCode::from(code), accounts.now());
        // A database that cannot be read makes a stranger of everybody; the address says why.
        let found = accounts.with(|store| store.link_waits(&code, now)).ok()??;
        Some(Vouched {
            person: found.map(|person| person.0),
        })
    };
    match asked {
        ForNobody::SignIn => {
            let Login { name, device, .. } = serde_json::from_str(body).ok()?;
            let device = DeviceToken::from(device?);
            let found = accounts
                .with(|store| store.known_browser(&name, &device))
                .ok()??;
            Some(Vouched {
                person: Some(found.0),
            })
        }
        ForNobody::LookAtLink => link(serde_json::from_str::<Look>(body).ok()?.code),
        ForNobody::UseLink => link(serde_json::from_str::<Link>(body).ok()?.code),
        ForNobody::Setup => link(serde_json::from_str::<Setup>(body).ok()?.code),
    }
}

/// Answers an address that is not about one stack. Without accounts, this is `orcargo web`, which
/// says hello and shows what happened to its stacks. Blocks the thread.
pub(crate) fn answer<M: Machine + Sync>(
    accounts: Option<&Arc<Accounts>>,
    panel: &Panel<M>,
    request: &Request<'_>,
) -> Answer {
    let role = request.caller.map_or(Role::Viewer, |caller| caller.role);
    shown_to(role, || match (accounts, request.endpoint) {
        (Some(accounts), Endpoint::Activity) => {
            let before = before(request.query)?;
            // Only what one page can show, and one more to know whether there are older ones.
            let older = before.map(At::in_panel);
            let limit = u32::try_from(activity::PAGE + 1).unwrap_or(u32::MAX);
            let own = accounts
                .with(|store| Ok::<_, AccessError>(store.activity_older(role, older, limit)?))
                .map_err(|error| refusal(&error))?;
            text(&activity::page(own, panel, before))
        }
        (Some(accounts), Endpoint::TakeOff(number)) => {
            nothing(request.body)?;
            let by = session(request.caller)?;
            accounts.change(|change, now| change.take_off(by, number, now))?;
            panel.forget(number);
            text(&Done {})
        }
        (Some(accounts), Endpoint::ImageApp | Endpoint::CatalogueApp) => {
            create_app(accounts, request)
        }
        (Some(accounts), Endpoint::RemoveApp(number)) => {
            remove_app(accounts, panel, request, number)
        }
        (Some(accounts), Endpoint::AppVariables(number)) => text(
            &accounts
                .with(|store| variables::listed(store, number))
                .map_err(variable_refusal)?,
        ),
        (
            Some(accounts),
            Endpoint::SetAppVariable(number) | Endpoint::RemoveAppVariable(number),
        ) => {
            let by = session(request.caller)?;
            accounts.change(|change, now| change.may_edit_app(by, now))?;
            let edit = if matches!(request.endpoint, Endpoint::SetAppVariable(_)) {
                variables::Edit::Set(read(request.body)?)
            } else {
                variables::Edit::Remove(read::<RemoveVariable>(request.body)?.name)
            };
            let machine = Local::new(accounts.data.clone());
            accounts
                .with(|store| variables::apply(store, &machine, number, by, accounts.now(), edit))
                .map_err(variable_refusal)?;
            text(&Done {})
        }
        (_, Endpoint::Addresses) => panel.addresses()?.list(person(request.caller)),
        (_, Endpoint::LookAtAddress(number)) => {
            nothing(request.body)?;
            panel.addresses()?.look(number, person(request.caller))
        }
        (
            Some(accounts),
            endpoint @ (Endpoint::AddAddress | Endpoint::GiveName | Endpoint::RemoveAddress(_)),
        ) => {
            let by = session(request.caller)?;
            // Before anything is looked at: who may not, or has to give the password, learns nothing.
            let when = accounts.change(|change, now| {
                change.may_change_addresses(by, now)?;
                Ok(now)
            })?;
            // Asked again where the change is kept: the role or the session can go while Docker is looked at.
            let still = |change: &Change<'_>| change.may_change_addresses(by, when);
            let book = panel.addresses()?;
            let asker = &request.caller.ok_or_else(unknown)?.asker;
            match endpoint {
                Endpoint::AddAddress => book.add(asker, request.body, &still),
                Endpoint::GiveName => book.give(asker, request.body, &still),
                Endpoint::RemoveAddress(number) => {
                    nothing(request.body)?;
                    book.remove(asker, number, &still)
                }
                _ => Err(unknown()),
            }
        }
        (Some(accounts), _) => accounts.answer(request),
        (None, Endpoint::Hello) => text(&Hello {
            mode: "key",
            setup: false,
        }),
        (None, Endpoint::Activity) if role <= WEB => {
            text(&activity::page(Vec::new(), panel, before(request.query)?))
        }
        (None, _) => Err(unknown()),
    })
}

/// The number of the person who asks, when it is one.
fn person(caller: Option<&Caller>) -> Option<i64> {
    caller.and_then(|caller| caller.asker.person())
}

fn before(query: &str) -> Result<Option<At>, Refusal> {
    let Some(text) = query.strip_prefix("before=") else {
        return Ok(None);
    };
    At::parse(text)
        .map(Some)
        .ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "this is not a place in the list"))
}

fn read<T: DeserializeOwned>(body: &str) -> Result<T, Refusal> {
    // Why it does not fit is not said: the reason can hold what was sent.
    serde_json::from_str(body).map_err(|_| {
        refuse(
            StatusCode::BAD_REQUEST,
            "this is not what this address takes",
        )
    })
}

fn nothing(body: &str) -> Result<(), Refusal> {
    if body.is_empty() {
        return Ok(());
    }
    read::<Nothing>(body).map(drop)
}

fn text(value: &impl Serialize) -> Answer {
    serde_json::to_string(value).map_err(|_| {
        refuse(
            StatusCode::INTERNAL_SERVER_ERROR,
            "the answer cannot be written",
        )
    })
}

fn bad(why: &impl ToString) -> Refusal {
    refuse(StatusCode::BAD_REQUEST, why.to_string())
}

fn create_app(accounts: &Accounts, request: &Request<'_>) -> Answer {
    let by = session(request.caller)?;
    let now = accounts.now();
    accounts.change(|change, now| change.may_create_app(by, now))?;
    let (name, draft) = if matches!(request.endpoint, Endpoint::CatalogueApp) {
        let asked: CatalogueApp = read(request.body)?;
        let draft = asked.recipe.generate().map_err(|_| {
            refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "the app files could not be prepared",
            )
        })?;
        (asked.name, draft)
    } else {
        let asked: ImageApp = read(request.body)?;
        let draft = apps::Draft {
            compose: asked.image.compose(),
            env: String::new(),
            settings: String::new(),
        };
        (asked.name, draft)
    };
    let name = apps::Name::parse(name).map_err(|error| bad(&error))?;
    let actor = &request.caller.ok_or_else(unknown)?.asker;
    let machine = Local::new(accounts.data.clone());
    let app = accounts
        .with(|store| {
            apps::make_when(
                store,
                &machine,
                name,
                draft.definition(),
                Some(actor),
                now,
                |change| change.may_create_app(by, accounts.now()),
            )
        })
        .map_err(|error| match error {
            apps::Error::Access(error) => refusal(&error),
            _ => refuse(
                StatusCode::SERVICE_UNAVAILABLE,
                "the app files could not be made",
            ),
        })?;
    text(&serde_json::json!({"number": app.number}))
}

fn remove_app<M: Machine + Sync>(
    accounts: &Accounts,
    panel: &Panel<M>,
    request: &Request<'_>,
    number: crate::store::Number,
) -> Answer {
    let by = session(request.caller)?;
    let actor = accounts.change(|change, now| {
        let actor = change.may_edit_app(by, now)?;
        if !change.managed_app(number)? {
            return Err(AccessError::NotFound);
        }
        Ok(actor)
    })?;
    let asked: RemoveApp = read(request.body)?;
    panel.remove_app(number, &actor, asked.name)
}

fn variable_refusal(error: variables::Error) -> Refusal {
    use variables::Error as E;
    match error {
        E::Access(error) => refusal(&error),
        E::Missing => unknown(),
        E::Name | E::Value | E::Version => bad(&error),
        E::Removing | E::Lock(crate::lock::LockError::Busy(_)) => {
            refuse(StatusCode::CONFLICT, error.to_string())
        }
        _ => refuse(StatusCode::SERVICE_UNAVAILABLE, error.to_string()),
    }
}

fn session(caller: Option<&Caller>) -> Result<SessionId, Refusal> {
    caller
        .and_then(|caller| caller.session)
        .ok_or_else(|| refuse(StatusCode::FORBIDDEN, "sign in as a person for this"))
}

pub(crate) fn refusal(error: &AccessError) -> Refusal {
    use AccessError as E;
    let status = match error {
        E::Store(_) | E::Seal(_) => {
            // Names files and what the database said; nothing of what was sent.
            eprintln!("orcargo: {error}");
            return refuse(
                StatusCode::INTERNAL_SERVER_ERROR,
                "something is wrong on this machine; the log of the panel says what",
            );
        }
        E::NeedsConfirm => return refuse(StatusCode::FORBIDDEN, NEEDS_CONFIRM),
        E::NeedsAuthenticator => return refuse(StatusCode::FORBIDDEN, NEEDS_AUTHENTICATOR),
        E::Wait(seconds) => {
            return Refusal {
                retry_after: Some(*seconds),
                ..refuse(StatusCode::TOO_MANY_REQUESTS, error.to_string())
            }
        }
        E::SignedOut => StatusCode::UNAUTHORIZED,
        // At a sign-in a wrong one is 401; who is signed in already keeps their session.
        E::NotAllowed | E::Wrong | E::Yourself => StatusCode::FORBIDDEN,
        E::NotFound => StatusCode::NOT_FOUND,
        E::Link => StatusCode::GONE,
        E::Busy(_) => StatusCode::SERVICE_UNAVAILABLE,
        E::WrongCode | E::KeyRole | E::KeyDays => StatusCode::BAD_REQUEST,
        E::NameTaken
        | E::LastOwner
        | E::NotFirst
        | E::AuthenticatorRequired
        | E::OwnAuthenticatorFirst
        | E::NotBegun => StatusCode::CONFLICT,
    };
    refuse(status, error.to_string())
}

fn begun(start: &SessionStart) -> Answer {
    text(&Session {
        token: start.token.expose(),
        device: start.device.expose(),
    })
}

impl Accounts {
    /// One transaction with the time of now.
    fn change<T>(
        &self,
        work: impl FnOnce(&Change<'_>, Moment) -> Result<T, AccessError>,
    ) -> Result<T, Refusal> {
        let now = self.now();
        self.with(|store| store.change(|change| work(change, now)))
            .map_err(|error| refusal(&error))
    }

    fn answer(&self, request: &Request<'_>) -> Answer {
        let body = request.body;
        match request.endpoint {
            Endpoint::Hello => {
                let people = self.has_people().map_err(|error| refusal(&error.into()))?;
                text(&Hello {
                    mode: "people",
                    setup: !people,
                })
            }
            Endpoint::Setup => self.setup(read(body)?),
            Endpoint::SignIn => self.sign_in(read(body)?),
            Endpoint::LookAtLink => {
                let Look { code } = read(body)?;
                let code = LinkCode::from(code);
                let look: LinkLook = self.change(|change, now| change.look(&code, now))?;
                text(&look)
            }
            Endpoint::UseLink => {
                let Link { code, password } = read(body)?;
                let code = LinkCode::from(code);
                let password = NewPassword::parse(password).map_err(|why| bad(&why))?;
                let now = self.now();
                let start = self
                    .with(|store| store.use_link(&self.gate, &code, &password, now))
                    .map_err(|error| refusal(&error))?;
                begun(&start)
            }
            _ => self.signed_in(session(request.caller)?, request),
        }
    }

    fn setup(&self, asked: Setup) -> Answer {
        let code = LinkCode::from(asked.code);
        let name = Name::parse(&asked.name).map_err(|why| bad(&why))?;
        let password = NewPassword::parse(asked.password).map_err(|why| bad(&why))?;
        let now = self.now();
        let start = self
            .with(|store| store.first_owner(&self.gate, &code, &name, &password, now))
            .map_err(|error| refusal(&error))?;
        begun(&start)
    }

    fn sign_in(&self, asked: Login) -> Answer {
        let password = Password::from(asked.password);
        let code = asked.code.map(AppCode::from);
        let device = asked.device.map(DeviceToken::from);
        let ask = SignIn {
            name: &asked.name,
            password: &password,
            code: code.as_ref(),
            device: device.as_ref(),
        };
        let now = self.now();
        let signed = self
            .with(|store| store.sign_in(&self.gate, &self.vault, ask, now))
            .map_err(|error| match error {
                AccessError::Wrong => refuse(StatusCode::UNAUTHORIZED, error.to_string()),
                _ => refusal(&error),
            })?;
        match signed {
            SignedIn::Session(start) => begun(&start),
            SignedIn::NeedsCode => text(&NEEDS_CODE),
        }
    }

    /// The addresses of somebody who signed in, about their own account.
    fn signed_in(&self, by: SessionId, request: &Request<'_>) -> Answer {
        let body = request.body;
        match request.endpoint {
            Endpoint::SignOut => {
                nothing(body)?;
                self.change(|change, now| change.sign_out(by, now))?;
                text(&Done {})
            }
            Endpoint::Me => {
                let (me, must_set_up, terminal_link_until, sessions) =
                    self.change(|change, now| {
                        let (me, must_set_up) = change.me(by, now)?;
                        Ok((
                            me,
                            must_set_up,
                            change.terminal_link(by, now)?,
                            change.sessions(by, now)?,
                        ))
                    })?;
                text(&Me {
                    id: me.id,
                    name: me.name,
                    role: me.role,
                    authenticator: me.authenticator,
                    must_set_up,
                    terminal_link_until,
                    sessions,
                })
            }
            Endpoint::ChangePassword => self.change_password(by, read(body)?),
            Endpoint::Confirm => self.confirm(by, read(body)?),
            Endpoint::SetAuthenticator => self.set_authenticator(by, read(body)?),
            Endpoint::RemoveAuthenticator => {
                nothing(body)?;
                self.change(|change, now| change.remove_authenticator(by, now))?;
                text(&Done {})
            }
            Endpoint::SignOutOthers => {
                nothing(body)?;
                self.change(|change, now| change.sign_out_others(by, now))?;
                text(&Done {})
            }
            Endpoint::Keys => {
                let keys: Vec<KeyInfo> = self.change(|change, now| change.keys(by, now))?;
                text(&keys)
            }
            Endpoint::MakeKey => {
                let NewKey { name, role, days } = read(body)?;
                let name = KeyName::parse(&name).map_err(|why| bad(&why))?;
                let (id, key, ends) =
                    self.change(|change, now| change.make_key(by, &name, role, days, now))?;
                text(&MadeKey {
                    id,
                    key: key.expose(),
                    ends,
                })
            }
            Endpoint::EndKey(id) => {
                nothing(body)?;
                self.change(|change, now| change.end_key(by, id, now))?;
                text(&Done {})
            }
            _ => self.manage(by, request),
        }
    }

    /// The addresses about other people and about the panel.
    fn manage(&self, by: SessionId, request: &Request<'_>) -> Answer {
        let body = request.body;
        match request.endpoint {
            Endpoint::People => {
                let people: Vec<Person> = self.change(|change, now| change.people(by, now))?;
                text(&people)
            }
            Endpoint::Invite => {
                let Invitation { name, role } = read(body)?;
                let name = Name::parse(&name).map_err(|why| bad(&why))?;
                let invited = self.change(|change, now| change.invite(by, &name, role, now))?;
                text(&Invited {
                    id: invited.person,
                    code: invited.code.expose(),
                })
            }
            Endpoint::SetRole(id) => {
                let NewRole { role } = read(body)?;
                self.change(|change, now| change.set_role(by, id, role, now))?;
                text(&Done {})
            }
            Endpoint::RemovePerson(id) => {
                nothing(body)?;
                self.change(|change, now| change.remove_person(by, id, now))?;
                text(&Done {})
            }
            Endpoint::NewLink(id) => {
                nothing(body)?;
                let code = self.change(|change, now| change.new_link(by, id, now))?;
                text(&Code {
                    code: code.expose(),
                })
            }
            Endpoint::ShutOut(id) => {
                nothing(body)?;
                self.change(|change, now| change.shut_out(by, id, now))?;
                text(&Done {})
            }
            Endpoint::Settings => {
                let (authenticator_required, would_stop) =
                    self.change(|change, now| change.settings(by, now))?;
                text(&PanelSettings {
                    authenticator_required,
                    would_stop,
                })
            }
            Endpoint::ChangeSettings => {
                let Settings {
                    authenticator_required,
                } = read(body)?;
                let stopped = self.change(|change, now| {
                    change.require_authenticator(by, authenticator_required, now)
                })?;
                text(&Changed { stopped })
            }
            _ => Err(unknown()),
        }
    }

    fn confirm(&self, by: SessionId, asked: Again) -> Answer {
        let password = Password::from(asked.password);
        let code = asked.code.map(AppCode::from);
        let now = self.now();
        let confirmed = self
            .with(|store| store.confirm(&self.gate, &self.vault, by, &password, code.as_ref(), now))
            .map_err(|error| refusal(&error))?;
        match confirmed {
            Confirmed::Yes => text(&Done {}),
            Confirmed::NeedsCode => text(&NEEDS_CODE),
        }
    }

    fn change_password(&self, by: SessionId, asked: ChangeOfPassword) -> Answer {
        let old = Password::from(asked.old);
        let new = NewPassword::parse(asked.new).map_err(|why| bad(&why))?;
        let code = asked.code.map(AppCode::from);
        let now = self.now();
        let changed = self
            .with(|store| {
                store.change_password(&self.gate, &self.vault, by, &old, &new, code.as_ref(), now)
            })
            .map_err(|error| refusal(&error))?;
        match changed {
            PasswordChange::Changed(keys) => text(&Keys { keys }),
            PasswordChange::NeedsCode => text(&NEEDS_CODE),
        }
    }

    fn set_authenticator(&self, by: SessionId, asked: Authenticator) -> Answer {
        if let Some(code) = asked.code.map(AppCode::from) {
            self.change(|change, now| change.finish_authenticator(by, &self.vault, &code, now))?;
            return text(&Done {});
        }
        let (secret, me) = self.change(|change, now| {
            let secret = change.begin_authenticator(by, &self.vault, now)?;
            Ok((secret, change.me(by, now)?.0))
        })?;
        let name = Name::parse(&me.name).map_err(|why| bad(&why))?;
        text(&Secret {
            secret: &secret.words(),
            address: &secret.address(&name),
        })
    }
}
