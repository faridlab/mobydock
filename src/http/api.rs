//! `/api/v1/`: what the page asks and orders. The [`Panel`] knows the addresses below it.

use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{Extension, State};
use axum::http::{Method, Response, StatusCode, Uri};
use axum::routing::any;
use axum::Router;

use super::entry::{refused, text, PLAIN};
use super::server::Place;
use crate::machine::Machine;
use crate::panel::{Ask, Panel, Refusal};

const BASE: &str = "/api/v1/";

/// The routes. Who asks is settled before a request gets here; see [`super::entry`].
pub(crate) fn router<M>(panel: Arc<Panel<M>>) -> Router
where
    M: Machine + Send + Sync + 'static,
{
    Router::new()
        .route(&format!("{BASE}{{*path}}"), any(ask::<M>))
        .fallback(async || refused(StatusCode::NOT_FOUND))
        .with_state(panel)
}

async fn ask<M>(
    State(panel): State<Arc<Panel<M>>>,
    Extension(place): Extension<Place>,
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
    // It runs Docker and waits for it: on a thread of its own, so other requests go on.
    let work = tokio::task::spawn_blocking(move || {
        let _place = place;
        panel.answer(Ask {
            method: method.as_str(),
            path: uri.path().strip_prefix(BASE).unwrap_or_default(),
            query: uri.query().unwrap_or_default(),
            body: &body,
        })
    });
    match work.await {
        Ok(Ok(json)) => text(StatusCode::OK, "application/json", json),
        Ok(Err(Refusal { status, message })) => text(status, PLAIN, message),
        // It panicked; what it says may hold a value of a setting, so it is not passed on.
        Err(_) => refused(StatusCode::INTERNAL_SERVER_ERROR),
    }
}
