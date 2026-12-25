//! The names of stacks as the page asks for them: the list of `gateway status`, and what an admin
//! adds, gives and removes. A change is only kept here; the thread of the gateway inside `serve`
//! applies it within seconds, as `orcargo gateway apply` does. `docs/addresses.md` holds the rules.

use std::num::NonZeroU16;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::asker::Asker;
use crate::config::Stack;
use crate::gateway::name::Name;
use crate::gateway::{self, file, GatewayError, New, Projects, Status, Still, Turns};
use crate::machine::Machine;
use crate::panel::{object, refuse, text_of, Refusal, Turn};
use crate::people::Moment;
use crate::stacks::ListError;
use crate::store::{Number, Store};

/// Pages that ask at the same time get one look: it runs Docker and asks every name.
const FRESH: Duration = Duration::from_secs(5);

type Answer = Result<String, Refusal>;

/// What the page can ask about names. Who may ask what is settled before; see the table of the server.
pub trait AddressBook: Send + Sync {
    /// Every address and the gateway, as `orcargo gateway status --json` prints them.
    ///
    /// # Errors
    /// Why there is no answer.
    fn list(&self, person: Option<i64>) -> Answer;

    /// The same, looked at again now, for an address that was added.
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

struct Looked<M> {
    projects: Projects<M>,
    seen: Option<(Instant, Status)>,
    /// Which names the next look asks first.
    turns: Turns,
}

/// The addresses of the stacks of one data folder.
pub struct Addresses<M> {
    data: PathBuf,
    /// The machine where nothing is about one stack: Docker and the gateway are asked there.
    host: M,
    looked: Mutex<Looked<M>>,
    /// Who has a request in work that looks.
    busy: Mutex<Vec<Option<i64>>>,
}

impl<M: Machine + Send + Sync + 'static> Addresses<M> {
    /// `machine` gives the machine in the folder of a stack.
    pub fn new(data: PathBuf, host: M, machine: impl Fn(&Stack) -> M + Send + 'static) -> Self {
        Self {
            data,
            host,
            looked: Mutex::new(Looked {
                projects: Projects::new(machine),
                seen: None,
                turns: Turns::default(),
            }),
            busy: Mutex::default(),
        }
    }

    fn looked(&self) -> MutexGuard<'_, Looked<M>> {
        self.looked.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// One look at a time: who asks during a look waits for it and gets the same answer, written
    /// for each who asks. Only so many wait, so that a stack that hangs leaves the server room.
    fn answer(&self, person: Option<i64>, anew: bool) -> Answer {
        let _turn = Turn::take(&self.busy, person).ok_or_else(|| Refusal {
            retry_after: Some(5),
            ..refuse(
                StatusCode::TOO_MANY_REQUESTS,
                "the addresses are answered slowly; try again",
            )
        })?;
        let mut looked = self.looked();
        if !anew {
            if let Some((_, status)) = looked.seen.as_ref().filter(|(at, _)| at.elapsed() < FRESH) {
                return text_of(status);
            }
        }
        let Looked {
            projects,
            seen,
            turns,
        } = &mut *looked;
        let status = gateway::status_in_turns(&self.data, &self.host, projects, turns)
            .map_err(|error| refusal(&error))?;
        let text = text_of(&status);
        *seen = Some((Instant::now(), status));
        text
    }

    /// Whether there is a gateway, to say what happens to a change.
    fn installed(&self) -> bool {
        file::read(&self.host, &self.data).is_ok_and(|state| state.installed)
    }

    /// What was seen is not true any more, and what becomes of the change.
    fn changed(&self, id: Option<i64>, with: &'static str, without: &'static str) -> Answer {
        self.looked().seen = None;
        let next = if self.installed() { with } else { without };
        text_of(&Kept { id, next })
    }

    fn now(&self) -> Moment {
        Moment(self.host.now())
    }
}

impl<M: Machine + Send + Sync + 'static> AddressBook for Addresses<M> {
    fn list(&self, person: Option<i64>) -> Answer {
        self.answer(person, false)
    }

    fn look(&self, number: i64, person: Option<i64>) -> Answer {
        self.added(number)?;
        self.answer(person, true)
    }

    fn add(&self, by: &Asker, body: &str, still: Still<'_>) -> Answer {
        let wanted: Wanted = read(body)?;
        let name = name(&wanted.name)?;
        let stack = wanted.stack.to_string();
        let new = New {
            stack: &stack,
            name: &name,
            service: &wanted.service,
            port: wanted.port,
        };
        let number = {
            let mut looked = self.looked();
            gateway::keep_added(
                &self.data,
                &mut looked.projects,
                &new,
                Some(by),
                self.now(),
                still,
            )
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
            let mut looked = self.looked();
            gateway::keep_given(
                &self.data,
                &mut looked.projects,
                &name,
                &Number(gift.stack).0.to_string(),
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
        }
        let cases: Vec<Case> = serde_json::from_str(NAMES).expect("the list of names");
        assert!(cases.len() > 10);
        for Case { written, wrong } in cases {
            let found = Name::parse(&written).err().map(|error| {
                use crate::gateway::name::NameError as E;
                match error {
                    E::Length => "length",
                    E::Wildcard(_) => "wildcard",
                    E::Number(_) => "number",
                    E::Characters(_) => "characters",
                    E::Localhost => "localhost",
                    E::Kept => "kept",
                    E::Public(_) => "public",
                }
            });
            assert_eq!(found, wrong.as_deref(), "{written:?}");
        }
    }
}
