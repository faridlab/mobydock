//! The names of stacks as the page asks for them: the list of `gateway status`, and what an admin
//! adds, gives and removes. A change is only kept here; the thread of the gateway inside `serve`
//! applies it within seconds, as `orcargo gateway apply` does. `docs/addresses.md` holds the rules.

use std::num::NonZeroU16;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::asker::Asker;
use crate::config::Stack;
use crate::gateway::name::Name;
use crate::gateway::{self, file, AddressState, GatewayError, New, Projects, Status, Still, Turns};
use crate::machine::Machine;
use crate::panel::{object, refuse, text_of, Refusal, Turn};
use crate::people::Moment;
use crate::stacks::{ListError, Which};
use crate::store::{Number, Store};

/// Pages that ask at the same time get one look: it runs Docker and asks every name.
const FRESH: Duration = Duration::from_secs(5);

type Answer = Result<String, Refusal>;

fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the page can ask about names. Who may ask what is settled before; see the table of the server.
pub trait AddressBook: Send + Sync {
    /// Every address and the gateway, as `orcargo gateway status --json` prints them.
    ///
    /// # Errors
    /// Why there is no answer.
    fn list(&self, person: Option<i64>) -> Answer;

    /// The same, looked at again now, for an address that was added. DNS is asked about a public name once a minute at
    /// most; when it was asked too lately, `dns_again_in_seconds` says when it can be again.
    ///
    /// # Errors
    /// When no added address has this number, or nothing can be looked at.
    fn look(&self, number: i64, person: Option<i64>) -> Answer;

    /// Keeps a new address, from `{"stack", "name", "service", "port"}`. As `remove` and `give`, it asks `still` in the
    /// transaction that keeps the change.
    ///
    /// # Errors
    /// Why it was not added.
    fn add(&self, by: &Asker, body: &str, still: Still<'_>) -> Answer;

    /// Takes an added address away.
    ///
    /// # Errors
    /// Why it was not removed.
    fn remove(&self, by: &Asker, number: i64, still: Still<'_>) -> Answer;

    /// Gives a free name to a stack that waits for it, from `{"stack", "name"}`.
    ///
    /// # Errors
    /// Why it was not given.
    fn give(&self, by: &Asker, body: &str, still: Still<'_>) -> Answer;
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Wanted {
    stack: i64,
    name: String,
    service: String,
    port: NonZeroU16,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Gift {
    stack: i64,
    name: String,
}

/// The answer to a change: what happens next.
#[derive(Serialize)]
struct Kept {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<i64>,
    next: &'static str,
}

/// What a look takes, which only one does at a time: it can wait long for names that do not answer.
struct Looking<M> {
    projects: Projects<M>,
    /// Which names the next look asks first.
    turns: Turns,
}

/// The last list, and how many changes were kept since the start. Held for a moment only.
#[derive(Default)]
struct Seen {
    changes: u64,
    last: Option<Last>,
}

struct Last {
    at: Instant,
    /// How many changes there were when this look began.
    of: u64,
    status: Status,
}

/// A list, as the page gets it.
#[derive(Serialize)]
struct Told<'a> {
    #[serde(flatten)]
    status: &'a Status,
    /// How old it is.
    seen_seconds_ago: u64,
    /// Whether something was changed after it was looked at.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    before_a_change: bool,
    /// After a look for a name whose DNS was not asked again: in how many seconds it can be.
    #[serde(skip_serializing_if = "Option::is_none")]
    dns_again_in_seconds: Option<u64>,
}

/// The addresses of the stacks of one data folder.
pub struct Addresses<M> {
    data: PathBuf,
    /// The machine where nothing is about one stack: Docker and the gateway are asked there.
    host: M,
    looking: Mutex<Looking<M>>,
    /// The Compose files for a change, apart from those of a look, so that a change does not wait for one.
    keeping: Mutex<Projects<M>>,
    seen: Mutex<Seen>,
    /// Who has a request that waits to look.
    busy: Mutex<Vec<Option<i64>>>,
}

impl<M: Machine + Send + Sync + 'static> Addresses<M> {
    /// `machine` gives the machine in the folder of a stack.
    pub fn new(
        data: PathBuf,
        host: M,
        machine: impl Fn(&Stack) -> M + Clone + Send + 'static,
    ) -> Self {
        Self {
            data,
            host,
            looking: Mutex::new(Looking {
                projects: Projects::new(machine.clone()),
                turns: Turns::default(),
            }),
            keeping: Mutex::new(Projects::new(machine)),
            seen: Mutex::default(),
            busy: Mutex::default(),
        }
    }

    /// A place among those who wait to look. Only so many wait, so that a stack that hangs leaves the server room.
    fn place(&self, person: Option<i64>) -> Result<Turn<'_>, Refusal> {
        Turn::take(&self.busy, person).ok_or_else(|| Refusal {
            retry_after: Some(5),
            ..refuse(
                StatusCode::TOO_MANY_REQUESTS,
                "the addresses are answered slowly; try again",
            )
        })
    }

    /// The last list, written for who asks: any, or only one that is new and holds every change.
    fn last(&self, only_fresh: bool) -> Option<Answer> {
        let seen = held(&self.seen);
        let last = seen.last.as_ref()?;
        let before_a_change = last.of != seen.changes;
        let age = last.at.elapsed();
        if only_fresh && (before_a_change || age >= FRESH) {
            return None;
        }
        Some(text_of(&Told {
            status: &last.status,
            seen_seconds_ago: age.as_secs(),
            before_a_change,
            dns_again_in_seconds: None,
        }))
    }

    /// Looks now, and keeps what was seen. `wanted` is the name that somebody asked to be looked at.
    fn anew(&self, looking: &mut Looking<M>, wanted: Option<&Name>) -> Answer {
        let of = held(&self.seen).changes;
        let Looking { projects, turns } = looking;
        let again = wanted.and_then(|name| Some((name, projects.asks_again_in(name)?)));
        let status = gateway::status_in_turns(&self.data, &self.host, projects, turns)
            .map_err(|error| refusal(&error))?;
        // Only for a name that still waits for its DNS is there anything to wait for.
        let dns_again_in_seconds = again.and_then(|(name, left)| {
            let waits = status.addresses.iter().any(|one| {
                one.name == name.as_str()
                    && matches!(
                        one.state,
                        AddressState::WaitsForDns | AddressState::DnsUnknown
                    )
            });
            waits.then_some(left.as_secs().max(1))
        });
        let told = text_of(&Told {
            status: &status,
            seen_seconds_ago: 0,
            before_a_change: held(&self.seen).changes != of,
            dns_again_in_seconds,
        });
        held(&self.seen).last = Some(Last {
            at: Instant::now(),
            of,
            status,
        });
        told
    }

    /// Whether there is a gateway, to say what happens to a change.
    fn installed(&self) -> bool {
        file::read(&self.host, &self.data).is_ok_and(|state| state.installed)
    }

    /// What was seen is not true any more, and what becomes of the change.
    fn changed(&self, id: Option<i64>, with: &'static str, without: &'static str) -> Answer {
        held(&self.seen).changes += 1;
        let next = if self.installed() { with } else { without };
        text_of(&Kept { id, next })
    }

    fn now(&self) -> Moment {
        Moment(self.host.now())
    }
}

impl<M: Machine + Send + Sync + 'static> AddressBook for Addresses<M> {
    /// Answers at once when it can: with the last list while a look runs, however many ask.
    fn list(&self, person: Option<i64>) -> Answer {
        if let Some(fresh) = self.last(true) {
            return fresh;
        }
        match self.looking.try_lock() {
            Ok(mut looking) => self.anew(&mut looking, None),
            Err(TryLockError::Poisoned(poisoned)) => self.anew(&mut poisoned.into_inner(), None),
            Err(TryLockError::WouldBlock) => {
                if let Some(old) = self.last(false) {
                    return old;
                }
                // Nothing was seen yet: wait for the look that runs.
                let _place = self.place(person)?;
                let mut looking = held(&self.looking);
                match self.last(true) {
                    Some(fresh) => fresh,
                    None => self.anew(&mut looking, None),
                }
            }
        }
    }

    fn look(&self, number: i64, person: Option<i64>) -> Answer {
        let name = self.added(number)?;
        let _place = self.place(person)?;
        let mut looking = held(&self.looking);
        self.anew(&mut looking, Some(&name))
    }

    fn add(&self, by: &Asker, body: &str, still: Still<'_>) -> Answer {
        let wanted: Wanted = read(body)?;
        let name = name(&wanted.name)?;
        let new = New {
            stack: Which::Numbered(Number(wanted.stack)),
            name: &name,
            service: &wanted.service,
            port: wanted.port,
            // A person says that a name leads here in the terminal only.
            leads_here: false,
        };
        let number = {
            let mut projects = held(&self.keeping);
            gateway::keep_added(&self.data, &mut projects, &new, Some(by), self.now(), still)
                .map_err(|error| refusal(&error))?
        };
        self.changed(
            Some(number),
            "Orcargo gives it to the gateway within a few seconds.",
            "There is no gateway yet. The address is kept, and answers once `orcargo gateway install` \
             has been run in a terminal of this machine.",
        )
    }

    fn remove(&self, by: &Asker, number: i64, still: Still<'_>) -> Answer {
        let name = self.added(number)?;
        gateway::forget_added(&self.data, &name, Some(by), self.now(), still)
            .map_err(|error| refusal(&error))?;
        self.changed(
            None,
            "The name stops answering within a few seconds.",
            "It is removed.",
        )
    }

    fn give(&self, by: &Asker, body: &str, still: Still<'_>) -> Answer {
        let gift: Gift = read(body)?;
        let name = name(&gift.name)?;
        {
            let mut projects = held(&self.keeping);
            gateway::keep_given(
                &self.data,
                &mut projects,
                &name,
                Which::Numbered(Number(gift.stack)),
                Some(by),
                self.now(),
                still,
            )
            .map_err(|error| refusal(&error))?;
        }
        self.changed(
            None,
            "The name leads to this stack within a few seconds.",
            "The stack has the name now. It answers once there is a gateway.",
        )
    }
}

impl<M: Machine + Send + Sync + 'static> Addresses<M> {
    /// The name of the added address with this number.
    fn added(&self, number: i64) -> Result<Name, Refusal> {
        let store = Store::existing(&self.data).map_err(|error| refusal(&error.into()))?;
        let all = store
            .map(|store| store.added_addresses())
            .transpose()
            .map_err(|error| refusal(&error.into()))?;
        all.into_iter()
            .flatten()
            .find(|one| one.number == number)
            .map(|one| one.name)
            .ok_or_else(|| {
                refuse(
                    StatusCode::NOT_FOUND,
                    "there is no added address with this number",
                )
            })
    }
}

fn read<T: DeserializeOwned>(body: &str) -> Result<T, Refusal> {
    object(body).ok_or_else(|| {
        refuse(
            StatusCode::BAD_REQUEST,
            "this is not what this address takes",
        )
    })
}

fn name(written: &str) -> Result<Name, Refusal> {
    Name::parse(written).map_err(|why| refuse(StatusCode::BAD_REQUEST, why.to_string()))
}

/// Why, for the page. What went wrong on this side can hold what a program said, and is hidden from
/// who may only look.
fn refusal(error: &GatewayError) -> Refusal {
    let status = match error {
        GatewayError::Access(error) => return crate::accounts::refusal(error),
        GatewayError::Address(_) => StatusCode::CONFLICT,
        GatewayError::List(ListError::Unknown(_)) => StatusCode::NOT_FOUND,
        _ => StatusCode::BAD_GATEWAY,
    };
    refuse(status, error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The names that the page accepts and refuses while they are typed, held to the same list as
    /// the program.
    const NAMES: &str = include_str!("../webapp/src/orcargo/panel/names.json");

    #[test]
    fn the_page_and_the_program_refuse_the_same_names() {
        #[derive(Deserialize)]
        struct Case {
            written: String,
            wrong: Option<String>,
            /// For a name that is right: whether it is for this machine only.
            local: Option<bool>,
        }
        let cases: Vec<Case> = serde_json::from_str(NAMES).expect("the list of names");
        assert!(cases.len() > 10);
        for Case {
            written,
            wrong,
            local,
        } in cases
        {
            assert_eq!(
                Name::parse(&written).ok().map(|name| name.is_local()),
                local,
                "{written:?}"
            );
            let found = Name::parse(&written).err().map(|error| {
                use crate::gateway::name::NameError as E;
                match error {
                    E::Length => "length",
                    E::Wildcard(_) => "wildcard",
                    E::Number(_) => "number",
                    E::Characters(_) => "characters",
                    E::Localhost => "localhost",
                    E::Kept => "kept",
                    E::Single(_) => "single",
                }
            });
            assert_eq!(found, wrong.as_deref(), "{written:?}");
        }
    }
}
