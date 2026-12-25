//! What happened, for `GET activity`: what the panel wrote down about itself, and the changes of
//! every stack from their histories and the files of their changes. Newest first, in pages.

use serde::Serialize;

use crate::asker::Asker;
use crate::history::{Ending, Kind};
use crate::machine::Machine;
use crate::panel::{Panel, StackChanges};
use crate::people::Moment;
use crate::store::{Activity, Number, What};
use crate::text::ProgramText;
use crate::version::Version;

/// How many entries one page has.
pub(super) const PAGE: usize = 50;

/// One page.
#[derive(Serialize)]
pub(super) struct Page {
    entries: Vec<Entry>,
    /// What to ask for the older ones with `before=`; nothing when there are none.
    next: Option<String>,
    /// The stacks whose history or changes cannot be read.
    unread: Vec<Number>,
}

#[derive(Serialize)]
struct Entry {
    at: u64,
    by: Option<Asker>,
    #[serde(flatten)]
    of: Of,
}

#[derive(Serialize)]
#[serde(tag = "source", rename_all = "snake_case")]
enum Of {
    /// Signing in, and changes to people, keys and the list.
    Panel {
        what: What,
        about: String,
        person: String,
    },
    /// A change of the version of a stack, from its history.
    Version {
        stack: Number,
        name: String,
        environment: String,
        change: Kind,
        from: Version,
        to: Version,
        finished: Option<u64>,
        ending: Option<Ending>,
        message: ProgramText,
        /// The number of the change of the page that did it.
        job: Option<u64>,
    },
    /// Something else that was ordered on the page, such as a restart.
    Job {
        stack: Number,
        name: String,
        environment: String,
        job: u64,
        title: String,
        finished: Option<u64>,
        running: bool,
        problem: Option<ProgramText>,
    },
}

/// Where an entry stands: newer is greater. It is also what a page is asked after.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct At {
    time: u64,
    source: u8,
    stack: i64,
    id: u64,
}

impl At {
    pub(super) fn parse(text: &str) -> Option<Self> {
        let mut parts = text.split('.');
        let at = Self {
            time: parts.next()?.parse().ok()?,
            source: parts.next()?.parse().ok()?,
            stack: parts.next()?.parse().ok()?,
            id: parts.next()?.parse().ok()?,
        };
        parts.next().is_none().then_some(at)
    }

    /// Where the older entries of the panel itself begin: before this moment and number. They
    /// stand below those of the stacks of the same moment.
    pub(super) fn in_panel(self) -> (Moment, i64) {
        let number = match self.source {
            0 => i64::try_from(self.id).unwrap_or(i64::MAX),
            _ => i64::MAX,
        };
        (Moment(self.time), number)
    }

    fn text(self) -> String {
        format!("{}.{}.{}.{}", self.time, self.source, self.stack, self.id)
    }
}

/// The page of entries older than `before`. `own` is what the panel wrote down, as far as the one who
/// asks may see it.
pub(super) fn page<M: Machine + Sync>(
    own: Vec<Activity>,
    panel: &Panel<M>,
    before: Option<At>,
) -> Page {
    let mut unread = Vec::new();
    let mut all: Vec<(At, Entry)> = own.into_iter().map(of_panel).collect();
    for stack in panel.changes() {
        match stack {
            Ok(changes) => of_stack(changes, &mut all),
            Err(number) => unread.push(number),
        }
    }
    all.retain(|(at, _)| before.is_none_or(|before| *at < before));
    all.sort_unstable_by(|(a, _), (b, _)| b.cmp(a));
    let next = all
        .get(PAGE.saturating_sub(1))
        .filter(|_| all.len() > PAGE)
        .map(|(at, _)| at.text());
    all.truncate(PAGE);
    Page {
        entries: all.into_iter().map(|(_, entry)| entry).collect(),
        next,
        unread,
    }
}

fn of_panel(entry: Activity) -> (At, Entry) {
    let at = At {
        time: entry.at.0,
        source: 0,
        stack: 0,
        id: u64::try_from(entry.number).unwrap_or(0),
    };
    let of = Of::Panel {
        what: entry.what,
        about: entry.about,
        person: entry.person,
    };
    let by = entry.by;
    (
        at,
        Entry {
            at: at.time,
            by,
            of,
        },
    )
}

fn of_stack(changes: StackChanges, all: &mut Vec<(At, Entry)>) {
    let StackChanges {
        number: stack,
        name,
        environment,
        history,
        mut jobs,
    } = changes;
    for (index, attempt) in (0..).zip(history.attempts) {
        // A change of the page is in both places. It is shown once, with the number of its job.
        let job = jobs
            .iter()
            .position(|job| {
                job.by == attempt.by
                    && job.started <= attempt.started
                    && job.finished.is_none_or(|end| end >= attempt.started)
            })
            .map(|found| jobs.remove(found).id);
        let at = At {
            time: attempt.started,
            source: 1,
            stack: stack.0,
            id: index,
        };
        let of = Of::Version {
            stack,
            name: name.clone(),
            environment: environment.clone(),
            change: attempt.kind,
            from: attempt.from,
            to: attempt.to,
            finished: attempt.finished,
            ending: attempt.ending,
            message: attempt.message,
            job,
        };
        let by = attempt.by;
        all.push((
            at,
            Entry {
                at: at.time,
                by,
                of,
            },
        ));
    }
    for job in jobs {
        let at = At {
            time: job.started,
            source: 2,
            stack: stack.0,
            id: job.id,
        };
        let of = Of::Job {
            stack,
            name: name.clone(),
            environment: environment.clone(),
            job: job.id,
            title: job.title,
            finished: job.finished,
            running: job.running,
            problem: job.problem,
        };
        let by = job.by;
        all.push((
            at,
            Entry {
                at: at.time,
                by,
                of,
            },
        ));
    }
}
