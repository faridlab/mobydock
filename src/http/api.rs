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

use super::entry::{refused, text, PLAIN};
use super::rules::Endpoint;
use super::server::Place;
use crate::accounts::{self, Accounts};
use crate::asker::Caller;
use crate::machine::Machine;
use crate::panel::{Ask, Panel, Refusal};

const BASE: &str = "/api/v1/";

/// How many requests to addresses for nobody are in work at a time. Such work goes on when its
/// connection is closed, so it holds none of the places of the server: a stranger who connects again
/// and again cannot take the places that are kept for who is signed in.
const FOR_NOBODY: usize = 8;

struct Served<M> {
    panel: Arc<Panel<M>>,
    accounts: Option<Arc<Accounts>>,
    nobody: Arc<Semaphore>,
}

/// The routes. Who asks is settled before a request gets here; see [`super::entry`].
pub(crate) fn router<M>(panel: Arc<Panel<M>>, accounts: Option<Arc<Accounts>>) -> Router
where
    M: Machine + Send + Sync + 'static,
{
    let served = Served {
        panel,
        accounts,
        nobody: Arc::new(Semaphore::new(FOR_NOBODY)),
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
    let caller = caller.map(|Extension(caller)| caller);
    // Held for as long as the work runs, also when the browser left.
    let held: Box<dyn Any + Send> = if caller.is_some() {
        Box::new(place)
    } else {
        match served.nobody.clone().try_acquire_owned() {
            Ok(permit) => Box::new(permit),
            Err(_) => return refused(StatusCode::SERVICE_UNAVAILABLE),
        }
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
        Ok(Ok(json)) => text(StatusCode::OK, "application/json", json),
        Ok(Err(refusal)) => answer(refusal),
        // It panicked; what it says may hold a value of a setting, so it is not passed on.
        Err(_) => refused(StatusCode::INTERNAL_SERVER_ERROR),
    }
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
