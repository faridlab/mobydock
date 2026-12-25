//! The one way in. Every request passes [`Entry::answer`], and every answer leaves through it.
//!
//! The router gets a request only after we know who is asking, and that [`rules`] lets them. So a route
//! that is added to it cannot be reached without both. The files of the page are public and are not in
//! the router. All of that is decided from the headers; the body of who is not let in is never read.

use std::collections::HashMap;
use std::io;
use std::sync::{Arc, Mutex, PoisonError};

use axum::body::Body;
use axum::http::header::{self, HeaderMap, HeaderName, HeaderValue};
use axum::http::request::Parts;
use axum::http::{Method, Request, Response, StatusCode, Uri};
use axum::Router;
use http_body_util::{BodyExt as _, Limited};
use hyper::body::{Body as _, Incoming};
use tokio::sync::{Notify, OwnedSemaphorePermit, Semaphore};
use tower::ServiceExt as _;

use super::rules::{self, Access, Denied, Endpoint};
use super::server::Slot;
use super::{
    assets, ForNobody, Identity, Unknown, Vouched, LARGEST, LOOKUPS, MOST, OF_ONE_PERSON,
    OF_ONE_PERSONS_KEYS,
};
use crate::asker::{Asker, Caller};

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

/// How many places each person holds now: all of them, and those of their keys among them.
#[derive(Clone, Default)]
struct Shares(Arc<Mutex<HashMap<i64, (usize, usize)>>>);

/// One place of one person, free again when dropped.
struct Share {
    shares: Shares,
    person: i64,
    key: bool,
}

impl Shares {
    /// One more for this person; nothing when they, or their keys, hold as many as they may.
    fn take(&self, person: i64, key: bool) -> Option<Share> {
        let mut held = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (all, keys) = held.entry(person).or_default();
        if *all >= OF_ONE_PERSON || (key && *keys >= OF_ONE_PERSONS_KEYS) {
            return None;
        }
        *all += 1;
        *keys += usize::from(key);
        Some(Share {
            shares: self.clone(),
            person,
            key,
        })
    }
}

impl Drop for Share {
    fn drop(&mut self) {
        let mut held = self.shares.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((all, keys)) = held.get_mut(&self.person) {
            *all -= 1;
            *keys -= usize::from(self.key);
            if *all == 0 {
                held.remove(&self.person);
            }
        }
    }
}

/// That a request is somebody's we know: its place among the [`MOST`], and its person's share.
pub(crate) struct Known {
    _share: Option<Share>,
    _place: OwnedSemaphorePermit,
}

/// What may go on to the router.
struct Admitted {
    endpoint: Endpoint,
    /// Nobody, at an address for nobody.
    caller: Option<Caller>,
}

pub(crate) struct Entry {
    identity: Arc<dyn Identity>,
    port: u16,
    router: Router,
    shares: Shares,
    places: Arc<Semaphore>,
    lookups: Arc<Semaphore>,
}

impl Entry {
    pub(crate) fn new(identity: Arc<dyn Identity>, port: u16, router: Router) -> Self {
        Self {
            identity,
            port,
            router,
            shares: Shares::default(),
            places: Arc::new(Semaphore::new(MOST)),
            lookups: Arc::new(Semaphore::new(LOOKUPS)),
        }
    }

    /// Answers a request. `whole` is told when there is nothing more to wait for from the client,
    /// and `slot` gets what the request holds once it goes to work.
    ///
    /// An error closes the connection without an answer: the request was too large, broke off, or is
    /// not one at all.
    pub(crate) async fn answer(
        &self,
        request: Request<Incoming>,
        slot: Slot,
        whole: &Notify,
    ) -> io::Result<Response<Body>> {
        // Said to be too large: there is nothing to wait for.
        if request.body().size_hint().lower() > LARGEST as u64 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        if request.body().is_end_stream() {
            whole.notify_one();
        }
        let (mut parts, body) = request.into_parts();
        let Admitted { endpoint, caller } = match self.admit(&parts).await {
            Ok(admitted) => admitted,
            Err(refusal) => return Ok(protected(refusal)),
        };
        let body = Limited::new(body, LARGEST)
            .collect()
            .await
            .map_err(|_| io::Error::from(io::ErrorKind::InvalidData))?
            .to_bytes();
        whole.notify_one();
        // Only now, with the whole request here, is anything taken for it.
        let known = match &caller {
            Some(caller) => {
                let key = matches!(caller.asker, Asker::Key { .. });
                self.place(caller.asker.person(), key).map(Some)
            }
            None => self.vouched(endpoint, &body).await,
        };
        let known = match known {
            Ok(known) => known,
            Err(refusal) => return Ok(protected(refusal)),
        };
        if let Some(caller) = caller {
            parts.extensions.insert(caller);
        }
        if let Some(known) = known {
            parts.extensions.insert(Arc::new(known));
        }
        parts.extensions.insert(endpoint);
        parts.extensions.insert(slot);
        let request = Request::from_parts(parts, Body::from(body));
        let response = match self.router.clone().oneshot(request).await {
            Ok(response) => response,
            Err(never) => match never {},
        };
        Ok(protected(response))
    }

    /// A place for work, for this person when it is somebody's; or why there is none now.
    fn place(&self, person: Option<i64>, key: bool) -> Result<Known, Response<Body>> {
        let share = match person {
            Some(person) => Some(self.shares.take(person, key).ok_or_else(too_many)?),
            None => None,
        };
        let place = self
            .places
            .clone()
            .try_acquire_owned()
            .map_err(|_| busy("too many requests are in work at this moment; try again"))?;
        Ok(Known {
            _share: share,
            _place: place,
        })
    }

    /// Asks the identity on a thread where it may wait for the database, a few at a time. Nothing
    /// when that broke off.
    async fn look_up<T: Send + 'static>(
        &self,
        ask: impl FnOnce(&dyn Identity) -> T + Send + 'static,
    ) -> Option<T> {
        let turn = self.lookups.clone().acquire_owned().await.ok()?;
        let identity = self.identity.clone();
        tokio::task::spawn_blocking(move || {
            // Held until the lookup is over, also when its connection is gone.
            let _turn = turn;
            ask(identity.as_ref())
        })
        .await
        .ok()
    }

    /// Whether an address for nobody is asked with something that shows it is not a stranger's. It
    /// is then kept like a request of somebody who signed in.
    async fn vouched(
        &self,
        endpoint: Endpoint,
        body: &[u8],
    ) -> Result<Option<Known>, Response<Body>> {
        let asked = match endpoint {
            Endpoint::SignIn => ForNobody::SignIn,
            Endpoint::Setup => ForNobody::Setup,
            Endpoint::LookAtLink => ForNobody::LookAtLink,
            Endpoint::UseLink => ForNobody::UseLink,
            _ => return Ok(None),
        };
        let Ok(body) = std::str::from_utf8(body) else {
            return Ok(None);
        };
        let body = body.to_owned();
        match self
            .look_up(move |identity| identity.vouches(asked, &body))
            .await
            .flatten()
        {
            Some(Vouched { person }) => self.place(person, false).map(Some),
            None => Ok(None),
        }
    }

    /// What may go on to the router, and who asks for it: nobody, at an address for nobody. Everybody
    /// else gets their whole answer here: a file of the page, or why not.
    async fn admit(&self, request: &Parts) -> Result<Admitted, Response<Body>> {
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
            return Ok(Admitted {
                endpoint,
                caller: None,
            });
        }
        let caller = match self.who(headers).await {
            Ok(Some(caller)) => caller,
            Ok(None) => return Err(refused(StatusCode::UNAUTHORIZED)),
            // Not 401: a page would throw away a session that is good.
            Err(Unknown) => return Err(busy("who asks cannot be told now; try again")),
        };
        let Some((Access::Known(rule), endpoint)) = found else {
            return Err(text(StatusCode::NOT_FOUND, PLAIN, "there is nothing here"));
        };
        match rule.check(&caller) {
            Ok(()) => Ok(Admitted {
                endpoint,
                caller: Some(caller),
            }),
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
    async fn who(&self, headers: &HeaderMap) -> Result<Option<Caller>, Unknown> {
        let Some(given) = only(headers, &header::AUTHORIZATION)
            .and_then(|value| value.strip_prefix("Bearer "))
            .filter(|given| self.identity.may_be(given))
        else {
            return Ok(None);
        };
        let given = given.to_owned();
        self.look_up(move |identity| identity.who(&given))
            .await
            .unwrap_or(Err(Unknown))
    }
}

/// An answer that says to try again in a moment.
pub(crate) fn busy(message: &'static str) -> Response<Body> {
    again(StatusCode::SERVICE_UNAVAILABLE, message)
}

fn too_many() -> Response<Body> {
    again(
        StatusCode::TOO_MANY_REQUESTS,
        "too many of your requests are in work at this moment; try again",
    )
}

fn again(status: StatusCode, message: &'static str) -> Response<Body> {
    let mut response = text(status, PLAIN, message);
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("1"));
    response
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
