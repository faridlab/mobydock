//! The one way in. Every request passes [`Entry::answer`], and every answer leaves through it.
//!
//! The router gets a request only after we know who is asking, and that [`rules`] lets them. So a route
//! that is added to it cannot be reached without both. The files of the page are public and are not in
//! the router. All of that is decided from the headers; the body of who is not let in is never read.

use std::io;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use axum::body::Body;
use axum::http::header::{self, HeaderMap, HeaderName, HeaderValue};
use axum::http::request::Parts;
use axum::http::{Method, Request, Response, StatusCode, Uri};
use axum::Router;
use http_body_util::{BodyExt as _, Limited};
use hyper::body::{Body as _, Incoming};
use tokio::sync::Notify;
use tower::ServiceExt as _;

use super::rules::{self, Access, Denied, Endpoint};
use super::server::{Marks, Place};
use super::{assets, Identity, LARGEST};
use crate::asker::Caller;

/// Everything under this path is about the stacks, and needs to know who asks.
const PRIVATE: &str = "/api/";
/// What follows it, before the addresses of the table.
const VERSION: &str = "v1/";

/// A text answer.
pub(crate) fn text(
    status: StatusCode,
    kind: &'static str,
    body: impl Into<Body>,
) -> Response<Body> {
    let mut response = Response::new(body.into());
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    response
}

/// The content type of a message.
pub(crate) const PLAIN: &str = "text/plain; charset=utf-8";

/// An answer that says no more than its status line.
pub(crate) fn refused(status: StatusCode) -> Response<Body> {
    text(status, PLAIN, status.to_string())
}

pub(crate) struct Entry {
    identity: Arc<dyn Identity>,
    port: u16,
    router: Router,
}

impl Entry {
    pub(crate) fn new(identity: Arc<dyn Identity>, port: u16, router: Router) -> Self {
        Self {
            identity,
            port,
            router,
        }
    }

    /// Answers a request. `whole` is told when there is nothing more to wait for from the client, and
    /// `marks` says whether it is somebody we know.
    ///
    /// An error closes the connection without an answer: the request was too large, broke off, or is
    /// not one at all.
    pub(crate) async fn answer(
        &self,
        request: Request<Incoming>,
        place: Place,
        whole: &Notify,
        marks: &Marks,
    ) -> io::Result<Response<Body>> {
        // Said to be too large: there is nothing to wait for.
        if request.body().size_hint().lower() > LARGEST as u64 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        if request.body().is_end_stream() {
            whole.notify_one();
        }
        let (mut parts, body) = request.into_parts();
        let (endpoint, caller) = match self.admit(&parts, marks).await {
            Ok(admitted) => admitted,
            Err(refusal) => return Ok(protected(refusal)),
        };
        let body = Limited::new(body, LARGEST)
            .collect()
            .await
            .map_err(|_| io::Error::from(io::ErrorKind::InvalidData))?
            .to_bytes();
        whole.notify_one();
        if let Some(caller) = caller {
            parts.extensions.insert(caller);
        }
        parts.extensions.insert(endpoint);
        parts.extensions.insert(place);
        let request = Request::from_parts(parts, Body::from(body));
        let response = match self.router.clone().oneshot(request).await {
            Ok(response) => response,
            Err(never) => match never {},
        };
        Ok(protected(response))
    }

    /// What may go on to the router, and who asks for it: nobody, at an address for nobody. Everybody
    /// else gets their whole answer here: a file of the page, or why not.
    async fn admit(
        &self,
        request: &Parts,
        marks: &Marks,
    ) -> Result<(Endpoint, Option<Caller>), Response<Body>> {
        let Parts {
            method,
            uri,
            headers,
            ..
        } = request;
        // Another site can point a name of its own at this machine, and would then read the answer.
        let Some(host) = this_machine(uri, headers) else {
            let text_of_it = format!(
                "Use this address: http://127.0.0.1:{} (or the port of your tunnel)",
                self.port
            );
            return Err(text(StatusCode::FORBIDDEN, PLAIN, text_of_it));
        };
        let Some(address) = uri.path().strip_prefix(PRIVATE) else {
            return Err(assets::answer(method, uri.path()));
        };
        // What may change something comes from our own page, or from a program: another website can
        // send neither this content type nor our origin without asking first, and gets no yes.
        if ![Method::GET, Method::HEAD, Method::OPTIONS].contains(method) {
            if !is_our_origin(headers, host) {
                return Err(refused(StatusCode::FORBIDDEN));
            }
            if !is_json(headers) {
                return Err(refused(StatusCode::UNSUPPORTED_MEDIA_TYPE));
            }
        }
        let found = address
            .strip_prefix(VERSION)
            .and_then(|address| rules::of(method, address));
        if let Some((Access::Nobody, endpoint)) = found {
            return Ok((endpoint, None));
        }
        marks.asked.store(true, Ordering::Relaxed);
        let caller = self.who(headers).await;
        marks.asked.store(false, Ordering::Relaxed);
        if caller.is_some() {
            marks.let_in.store(true, Ordering::Relaxed);
        }
        let Some(caller) = caller else {
            return Err(refused(StatusCode::UNAUTHORIZED));
        };
        let Some((Access::Known(rule), endpoint)) = found else {
            return Err(text(StatusCode::NOT_FOUND, PLAIN, "there is nothing here"));
        };
        match rule.check(&caller) {
            Ok(()) => Ok((endpoint, Some(caller))),
            Err(Denied::NotAllowed) => Err(refused(StatusCode::FORBIDDEN)),
            Err(Denied::SetUpFirst) => Err(text(
                StatusCode::FORBIDDEN,
                "application/json",
                r#"{"needs":"authenticator"}"#,
            )),
        }
    }

    /// The key comes in a header, not a cookie: a browser never adds it to a request of another
    /// site, and programs on other ports never see it.
    async fn who(&self, headers: &HeaderMap) -> Option<Caller> {
        let given = only(headers, &header::AUTHORIZATION)?
            .strip_prefix("Bearer ")?
            .to_owned();
        let identity = self.identity.clone();
        // Looking somebody up may wait for a database, so it does not run on the server's thread.
        // One that panics knows nobody.
        tokio::task::spawn_blocking(move || identity.who(&given))
            .await
            .ok()
            .flatten()
    }
}

/// The `Host`, when there is exactly one, it is this machine, and the address that was asked for names
/// no other.
fn this_machine<'a>(target: &Uri, headers: &'a HeaderMap) -> Option<&'a str> {
    let host = only(headers, &header::HOST)?;
    let ours = is_this_machine(host)
        && target
            .authority()
            .is_none_or(|authority| is_this_machine(authority.as_str()));
    ours.then_some(host)
}

/// The value of a header that is there exactly once, and is text.
fn only<'a>(headers: &'a HeaderMap, name: &HeaderName) -> Option<&'a str> {
    let mut values = headers.get_all(name).iter();
    match (values.next(), values.next()) {
        (Some(value), None) => value.to_str().ok(),
        _ => None,
    }
}

/// A browser says where a change comes from; a program need not.
fn is_our_origin(headers: &HeaderMap, host: &str) -> bool {
    !headers.contains_key(header::ORIGIN)
        || only(headers, &header::ORIGIN).and_then(|origin| origin.strip_prefix("http://"))
            == Some(host)
}

fn is_json(headers: &HeaderMap) -> bool {
    only(headers, &header::CONTENT_TYPE).is_some_and(|kind| {
        let kind = kind.split_once(';').map_or(kind, |(kind, _)| kind);
        kind.trim().eq_ignore_ascii_case("application/json")
    })
}

/// Any port is good: an SSH tunnel may use another one on the laptop.
fn is_this_machine(host: &str) -> bool {
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|byte| byte.is_ascii_digit()) => name,
        _ => host,
    };
    // Not `localhost`; see `Key::link`.
    name == "127.0.0.1"
}

/// The headers that every answer carries.
fn protected(mut response: Response<Body>) -> Response<Body> {
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CACHE_CONTROL, "no-store"),
        (
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; \
             img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        ),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CONNECTION, "close"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}
