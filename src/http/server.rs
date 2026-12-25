//! Taking connections: one request on each, no more than [`MOST`] at a time, and no more than
//! [`STRANGERS`] of them for callers we do not know.

use std::collections::VecDeque;
use std::io;
use std::net::TcpListener;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Router;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use tokio::net::TcpStream;
use tokio::sync::{Notify, OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinHandle;

use super::entry::Entry;
use super::socket::{Socket, Spoken};
use super::{Identity, Until, MOST, PATIENCE, STRANGERS};

/// The place of one request among the [`MOST`]. It is free again when the last holder lets go: work that
/// goes on after its browser left still counts.
pub(crate) type Place = Arc<OwnedSemaphorePermit>;

/// What the server knows of one connection while its request is not answered.
#[derive(Default)]
pub(crate) struct Marks {
    /// Its bearer is being looked up.
    pub(crate) asked: AtomicBool,
    /// It is somebody we know.
    pub(crate) let_in: AtomicBool,
}

/// How long requests that are being answered may take when the server is told to stop.
const LAST: Duration = Duration::from_secs(5);
/// How long a new connection is not dropped to make room. A browser has sent its request by then.
const GRACE: Duration = Duration::from_millis(20);

/// Serves `router` behind the entry on a socket that already listens.
pub(crate) fn run(
    listener: TcpListener,
    identity: Arc<dyn Identity>,
    router: Router,
    until: Until,
) -> io::Result<()> {
    let port = listener.local_addr()?.port();
    let entry = Arc::new(Entry::new(identity, port, router));
    listener.set_nonblocking(true)?;
    // One thread is enough: whatever can block runs on threads of its own.
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_io()
        .enable_time()
        .build()?;
    let result = runtime.block_on(async {
        let listener = tokio::net::TcpListener::from_std(listener)?;
        // Asked for before the first connection is taken, so no signal is missed.
        let stop = until.signals()?;
        let places = Arc::new(Semaphore::new(MOST));
        // The connections of callers we do not know (yet), the one that waited longest first.
        let mut strangers: VecDeque<(JoinHandle<()>, Arc<Marks>, Instant)> = VecDeque::new();
        // Told when a connection was looked up, or ended.
        let moved = Arc::new(Notify::new());
        let accept = async {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    // Out of file handles, for example: give the open connections time to end.
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    continue;
                };
                // Who comes now may be the one with the key, and we cannot know before we read. So a new
                // connection is not turned away: the stranger that waited longest makes room. There
                // are never more than [`STRANGERS`] of them, so the rest stays free for the others.
                loop {
                    strangers.retain(|(task, marks, _)| {
                        !task.is_finished() && !marks.let_in.load(Ordering::Relaxed)
                    });
                    if strangers.len() < STRANGERS && places.available_permits() > 0 {
                        break;
                    }
                    // One that is being looked up is left alone: it may be somebody we know, and
                    // the answer is a moment away.
                    let waiting = strangers
                        .iter()
                        .position(|(_, marks, _)| !marks.asked.load(Ordering::Relaxed));
                    // One that only just came is given the time to be read: else, while all the
                    // others are being looked up, each would be dropped by the one after it.
                    let young = waiting
                        .and_then(|at| strangers.get(at))
                        .and_then(|(_, _, came)| GRACE.checked_sub(came.elapsed()));
                    if let Some(left) = young {
                        tokio::select! {
                            () = moved.notified() => {}
                            () = tokio::time::sleep(left) => {}
                        }
                    } else if let Some((oldest, ..)) = waiting.and_then(|at| strangers.remove(at)) {
                        oldest.abort();
                        // Its file handle and place are free when it has ended.
                        drop(oldest.await);
                    } else if strangers.is_empty() {
                        break;
                    } else {
                        moved.notified().await;
                    }
                }
                // Every place is taken by somebody we know: the connection is closed at once.
                let Ok(place) = places.clone().try_acquire_owned() else {
                    continue;
                };
                let marks = Arc::new(Marks::default());
                // A panic in a task ends that task, and with it that connection only.
                let task = tokio::spawn(connection(
                    stream,
                    entry.clone(),
                    Arc::new(place),
                    marks.clone(),
                    Told(moved.clone()),
                ));
                strangers.push_back((task, marks, Instant::now()));
            }
        };
        tokio::select! {
            () = accept => {}
            () = stop.wait() => {}
        }
        Ok(())
    });
    // Without a limit, a request that runs a slow program would hold up the end.
    runtime.shutdown_timeout(LAST);
    result
}

/// Tells the server that a connection ended, however it did.
struct Told(Arc<Notify>);

impl Drop for Told {
    fn drop(&mut self) {
        self.0.notify_one();
    }
}

/// Reads one request, answers it and closes.
async fn connection(
    stream: TcpStream,
    entry: Arc<Entry>,
    place: Place,
    marks: Arc<Marks>,
    moved: Told,
) {
    let spoken = Spoken::default();
    let looked_up = moved.0.clone();
    let whole = Arc::new(Notify::new());
    let service = {
        let (spoken, whole) = (spoken.clone(), whole.clone());
        service_fn(move |request| {
            spoken.allow();
            let (entry, place, whole) = (entry.clone(), place.clone(), whole.clone());
            let (marks, moved) = (marks.clone(), looked_up.clone());
            async move { entry.answer(request, place, &whole, &marks, &moved).await }
        })
    };
    let mut connection = pin!(hyper::server::conn::http1::Builder::new()
        // A second request would need limits of its own, and the page does not need it.
        .keep_alive(false)
        // A client may say it has no more to send, and still wants its answer.
        .half_close(true)
        .serve_connection(TokioIo::new(Socket::new(stream, spoken)), service));
    // Five seconds in total for the headers and the body. What follows is our own work, which has its
    // own limits, and writing the answer, which the socket limits.
    tokio::select! {
        _ = &mut connection => return,
        () = whole.notified() => {}
        () = tokio::time::sleep(PATIENCE) => return,
    }
    // A browser that went away does not need its answer.
    drop(connection.await);
}
