//! Taking connections: one request on each, no more than [`MOST`] at a time, and no more than
//! [`STRANGERS`] of them for callers we do not know.

use std::collections::VecDeque;
use std::io;
use std::net::TcpListener;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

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
        let mut strangers: VecDeque<(JoinHandle<()>, Arc<Marks>)> = VecDeque::new();
        let accept = async {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    // Out of file handles, for example: give the open connections time to end.
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    continue;
                };
                strangers.retain(|(task, marks)| {
                    !task.is_finished() && !marks.let_in.load(Ordering::Relaxed)
                });
                // Who comes now may be the one with the key, and we cannot know before we read. So a new
                // connection is not turned away: the stranger that waited longest makes room.
                // One whose bearer is being looked up is left alone: it may be somebody we know, and the
                // answer is a moment away.
                if strangers.len() >= STRANGERS || places.available_permits() == 0 {
                    let waiting = strangers
                        .iter()
                        .position(|(_, marks)| !marks.asked.load(Ordering::Relaxed));
                    if let Some((oldest, _)) = waiting.and_then(|at| strangers.remove(at)) {
                        oldest.abort();
                        // Its file handle and place are free when it has ended.
                        drop(oldest.await);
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
                ));
                strangers.push_back((task, marks));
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

/// Reads one request, answers it and closes.
async fn connection(stream: TcpStream, entry: Arc<Entry>, place: Place, marks: Arc<Marks>) {
    let spoken = Spoken::default();
    let whole = Arc::new(Notify::new());
    let service = {
        let (spoken, whole) = (spoken.clone(), whole.clone());
        service_fn(move |request| {
            spoken.allow();
            let (entry, place, whole) = (entry.clone(), place.clone(), whole.clone());
            let marks = marks.clone();
            async move { entry.answer(request, place, &whole, &marks).await }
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
