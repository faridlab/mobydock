//! Taking connections: one request on each. A connection that was only opened costs little, and many
//! may wait to be read; what a request holds once it goes to work is limited by the entry.

use std::any::Any;
use std::collections::VecDeque;
use std::io;
use std::net::TcpListener;
use std::pin::pin;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use axum::Router;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use rustix::process::{getrlimit, setrlimit, Resource, Rlimit};
use tokio::net::TcpStream;
use tokio::sync::Notify;
use tokio::task::JoinHandle;

use super::entry::Entry;
use super::socket::{Socket, Spoken};
use super::{Identity, Until, FILES, MOST_WAITING, PATIENCE};

/// What a request holds while it is in work, such as a place; free again when the last holder lets go.
pub(crate) type Held = Arc<dyn Any + Send + Sync>;

/// What one connection holds. It keeps it until its answer is written or given up, so an answer that
/// is not read still counts.
#[derive(Clone, Default)]
pub(crate) struct Slot(Arc<OnceLock<Held>>);

impl Slot {
    pub(crate) fn hold(&self, held: Held) {
        // A connection has one request, so nothing is there yet.
        drop(self.0.set(held));
    }

    fn holds(&self) -> bool {
        self.0.get().is_some()
    }
}

/// How long requests that are being answered may take when the server is told to stop.
const LAST: Duration = Duration::from_secs(5);

/// The connections that hold nothing, the oldest first: still sending, being looked up, or refused.
type Waiting = VecDeque<(JoinHandle<()>, Slot)>;

/// How many connections may wait: a quarter of the files that the program may have open, so that the
/// rest is there for the database, for Docker and for changes. The limit is raised first; a Mac gives
/// a program 256.
fn waiting_room() -> usize {
    let limit = getrlimit(Resource::Nofile);
    let wanted = limit.maximum.map_or(FILES, |maximum| maximum.min(FILES));
    let mut files = limit.current.unwrap_or(FILES);
    if files < wanted {
        let raised = Rlimit {
            current: Some(wanted),
            maximum: limit.maximum,
        };
        if setrlimit(Resource::Nofile, raised).is_ok() {
            files = wanted;
        }
    }
    usize::try_from(files / 4).map_or(MOST_WAITING, |room| room.clamp(16, MOST_WAITING))
}

/// Ends the connection that waited longest; whether there was one.
async fn drop_oldest(waiting: &mut Waiting) -> bool {
    let Some((oldest, _)) = waiting.pop_front() else {
        return false;
    };
    oldest.abort();
    // Its file handle is free when it has ended.
    drop(oldest.await);
    true
}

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
        let room = waiting_room();
        let mut waiting = Waiting::new();
        let accept = async {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    // Out of file handles, for example.
                    if !drop_oldest(&mut waiting).await {
                        tokio::time::sleep(Duration::from_millis(100)).await;
                    }
                    continue;
                };
                // Who comes now may be the one with the key, and we cannot know before we read. So a
                // new connection is not turned away: the one that waited longest makes room.
                waiting.retain(|(task, slot)| !task.is_finished() && !slot.holds());
                while waiting.len() >= room {
                    drop_oldest(&mut waiting).await;
                }
                let slot = Slot::default();
                // A panic in a task ends that task, and with it that connection only.
                let task = tokio::spawn(connection(stream, entry.clone(), slot.clone()));
                waiting.push_back((task, slot));
                // What came is read before the next one is taken.
                tokio::task::yield_now().await;
            }
        };
        tokio::select! {
            () = accept => {}
            stopping = stop.wait() => {
                // While the port is still ours.
                stopping();
            }
        }
        Ok(())
    });
    // Without a limit, a request that runs a slow program would hold up the end.
    runtime.shutdown_timeout(LAST);
    result
}

/// Reads one request, answers it and closes.
async fn connection(stream: TcpStream, entry: Arc<Entry>, slot: Slot) {
    let spoken = Spoken::default();
    let whole = Arc::new(Notify::new());
    let service = {
        let (spoken, whole, slot) = (spoken.clone(), whole.clone(), slot.clone());
        service_fn(move |request| {
            spoken.allow();
            let (entry, whole, slot) = (entry.clone(), whole.clone(), slot.clone());
            async move { entry.answer(request, slot, &whole).await }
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
