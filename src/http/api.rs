//! `/api/v1/`: what the page asks and orders. The [`Panel`] knows the addresses about stacks, and
//! [`crate::accounts`] those about people.

use std::any::Any;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{Extension, State};
use axum::http::header::{HeaderValue, RETRY_AFTER};
use axum::http::{Method, Response, StatusCode, Uri};
use axum::routing::any;
use axum::Router;
use tokio::sync::Semaphore;

use super::entry::{busy, refused, text, Known, PLAIN};
use super::rules::Endpoint;
use super::server::Place;
use crate::accounts::{self, Accounts};
use crate::asker::{without_other_names, Asker, Caller};
use crate::machine::Machine;
use crate::panel::{Ask, Panel, Refusal};

const BASE: &str = "/api/v1/";

/// How many strangers' requests of one kind are in work at a time. Such work goes on when its
/// connection is closed, so it holds none of the places of the server: a stranger who connects again
/// and again cannot take the places that are kept for who is signed in. A request that brings a
/// link that waits, or comes from a browser that signed in before, is not a stranger's.
const FOR_STRANGERS: usize = 8;

/// The kinds, apart, so that a flood of one does not stop the others.
struct Strangers {
    hello: Arc<Semaphore>,
    sign_in: Arc<Semaphore>,
    links: Arc<Semaphore>,
}

impl Default for Strangers {
    fn default() -> Self {
        let places = || Arc::new(Semaphore::new(FOR_STRANGERS));
        Self {
            hello: places(),
            sign_in: places(),
            links: places(),
        }
    }
}

struct Served<M> {
    panel: Arc<Panel<M>>,
    accounts: Option<Arc<Accounts>>,
    strangers: Strangers,
}

impl<M> Served<M> {
    /// What a request of a stranger holds while it is in work; nothing when there is no room.
    fn room_for(&self, endpoint: Endpoint) -> Option<Box<dyn Any + Send>> {
        let kind = match endpoint {
            // Answered from memory once there are people.
            Endpoint::Hello
                if self
                    .accounts
                    .as_ref()
                    .is_none_or(|accounts| accounts.knows_of_people()) =>
            {
                return Some(Box::new(()))
            }
            Endpoint::Hello => &self.strangers.hello,
            Endpoint::SignIn => &self.strangers.sign_in,
            _ => &self.strangers.links,
        };
        let permit = kind.clone().try_acquire_owned().ok()?;
        Some(Box::new(permit))
    }
}

/// The routes. Who asks is settled before a request gets here; see [`super::entry`].
pub(crate) fn router<M>(panel: Arc<Panel<M>>, accounts: Option<Arc<Accounts>>) -> Router
where
    M: Machine + Send + Sync + 'static,
{
    let served = Served {
        panel,
        accounts,
        strangers: Strangers::default(),
    };
    Router::new()
        .route(&format!("{BASE}{{*path}}"), any(ask::<M>))
        .fallback(async || refused(StatusCode::NOT_FOUND))
        .with_state(Arc::new(served))
}

#[allow(
    clippy::too_many_arguments,
    reason = "each is one part that the server hands over"
)]
async fn ask<M>(
    State(served): State<Arc<Served<M>>>,
    Extension(place): Extension<Place>,
    Extension(endpoint): Extension<Endpoint>,
    caller: Option<Extension<Caller>>,
    known: Option<Extension<Arc<Known>>>,
    method: Method,
    uri: Uri,
    body: Bytes,
) -> Response<Body>
where
    M: Machine + Send + Sync + 'static,
{
    let Ok(body) = String::from_utf8(body.into()) else {
        return refused(StatusCode::BAD_REQUEST);
    };
    // Every address takes an object. A list in its place would be read field by field. The orders
    // about a stack are looked at by the panel.
    if endpoint != Endpoint::Stacks && !body.is_empty() && !body.trim_start().starts_with('{') {
        return text(
            StatusCode::BAD_REQUEST,
            PLAIN,
            "this is not what this address takes",
        );
    }
    let caller = caller.map(|Extension(caller)| caller);
    // Held for as long as the work runs, also when the browser left.
    let held: Box<dyn Any + Send> = match known {
        Some(Extension(known)) => Box::new((place, known)),
        None => match served.room_for(endpoint) {
            Some(held) => held,
            None => return busy("too many are asking at this moment; try again"),
        },
    };
    let key_of = match &caller {
        Some(Caller {
            asker: Asker::Key { person_id, .. },
            ..
        }) => Some(*person_id),
        _ => None,
    };
    // It runs Docker and waits for it: on a thread of its own, so other requests go on.
    let work = tokio::task::spawn_blocking(move || {
        let _held = held;
        let path = uri.path().strip_prefix(BASE).unwrap_or_default();
        let query = uri.query().unwrap_or_default();
        match (endpoint, &caller) {
            (Endpoint::Stacks, Some(caller)) => served.panel.answer(Ask {
                caller,
                method: method.as_str(),
                path,
                query,
                body: &body,
            }),
            _ => accounts::answer(
                served.accounts.as_ref(),
                &served.panel,
                &accounts::Request {
                    endpoint,
                    caller: caller.as_ref(),
                    query,
                    body: &body,
                },
            ),
        }
    });
    match work.await {
        Ok(Ok(json)) => match key_of {
            Some(own) => for_key(&json, own),
            None => text(StatusCode::OK, "application/json", json),
        },
        Ok(Err(refusal)) => answer(refusal),
        // It panicked; what it says may hold a value of a setting, so it is not passed on.
        Err(_) => refused(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

/// An answer for a key, without the names of others.
fn for_key(json: &str, own: i64) -> Response<Body> {
    let Ok(mut value) = serde_json::from_str(json) else {
        return refused(StatusCode::INTERNAL_SERVER_ERROR);
    };
    without_other_names(&mut value, own);
    text(StatusCode::OK, "application/json", value.to_string())
}

fn answer(refusal: Refusal) -> Response<Body> {
    let Refusal {
        status,
        message,
        retry_after,
    } = refusal;
    // What the page acts on is said as JSON; everything else is a sentence.
    let kind = if message.starts_with("{\"needs\":") {
        "application/json"
    } else {
        PLAIN
    };
    let mut response = text(status, kind, message);
    if let Some(seconds) = retry_after {
        response
            .headers_mut()
            .insert(RETRY_AFTER, HeaderValue::from(seconds));
    }
    response
}
