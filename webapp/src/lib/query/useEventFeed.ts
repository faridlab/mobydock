import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";

/** One signal of a feed. Only `id` and `type` are promised; the rest is the service's own. */
export interface FeedEvent {
  id: string | number;
  type: string;
  [field: string]: unknown;
}

/** Where a feed stands: opaque, handed back as `since`. A number or a string. */
export type FeedCursor = string | number;

/** What a feed answers: the events since the cursor, and where to go on from. */
interface FeedAnswer {
  data?: FeedEvent[];
  meta?: { cursor?: FeedCursor | null; reset?: boolean; more?: boolean };
}

export interface EventFeedOptions {
  /** The feed's address, without its cursor. */
  url: string;
  /** Off, the feed asks nothing and reports not healthy. Default on. */
  enabled?: boolean;
  /** The wait between two asks while the feed is quiet. Default 2500 ms. The first screen to follow a feed sets it. */
  intervalMs?: number;
  /** The longest wait after failures. Default 30000 ms. The first screen to follow a feed sets it. */
  maxBackoffMs?: number;
  /** Events that arrived, oldest first. Not called for the first ask (the head) nor for a reset. */
  onEvents?: (events: FeedEvent[]) => void;
  /** The feed lost its place: read again everything shown. It carries on from the cursor it returned. */
  onReset?: () => void;
  /** Scopes the cursor (a tenant, a host): when it changes the cursor is dropped and the head is asked again. */
  key?: string;
}

export interface EventFeedState {
  /** The feed answered and has not failed twice in a row. False until the first answer. */
  healthy: boolean;
  /** Failed asks in a row; zero after any answer. */
  failures: number;
  /** Where the feed stands (a string or a number), held in memory only; null until the head is known. */
  cursor: FeedCursor | null;
  /**
   * The head is known, or asking for it failed, or the feed is off: what is shown may now be read, since an event
   * after this point reaches `onEvents`. A screen gates its first read on it so no change falls between the
   * read and the head.
   */
  settled: boolean;
}

/** After this many failures in a row the feed is no longer trusted to say what changed. */
const UNHEALTHY_AFTER = 2;
/** Answers followed at once while the feed says there is more, before yielding to the timer. */
const MAX_BURST = 50;

/** One screen following a feed: where the feed hands it its state and its events. */
interface Follower {
  callbacks: { current: EventFeedOptions };
  setState: (state: EventFeedState) => void;
}

/** One running feed, shared by every screen that follows the same address and key. */
interface SharedFeed {
  followers: Set<Follower>;
  state: EventFeedState;
  stop: () => void;
}

/** The running feeds by address and key: screens that follow the same one share a single timer and cursor. */
const running = new Map<string, SharedFeed>();

const startedState: EventFeedState = { healthy: false, failures: 0, cursor: null, settled: false };

/** Start asking a feed; what it learns goes to `feed.followers`. Returns what stops it. */
function startFeed(
  feed: Pick<SharedFeed, "followers" | "state">,
  url: string,
  intervalMs: number,
  maxBackoffMs: number,
): () => void {
  const abort = new AbortController();
  let stopped = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cursor: FeedCursor | null = null;
  let failures = 0;

  const publish = (settled: boolean) => {
    feed.state = {
      healthy: cursor !== null && failures < UNHEALTHY_AFTER,
      failures,
      cursor,
      settled,
    };
    for (const follower of [...feed.followers]) follower.setState(feed.state);
  };

  /** Tell every follower, each in its own try: one screen's fault must not end the feed or silence another. */
  const each = (call: (options: EventFeedOptions) => void) => {
    for (const follower of [...feed.followers]) {
      try {
        call(follower.callbacks.current);
      } catch {
        // A screen's own fault in handling a signal must not end the feed.
      }
    }
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void run(), delay);
  };

  /** One ask. Returns whether the feed says there is more to read now. */
  const ask = async (): Promise<boolean> => {
    const answer = (await api
      .get(url, {
        searchParams: cursor !== null ? { since: String(cursor) } : undefined,
        signal: abort.signal,
      })
      .json()) as FeedAnswer;
    if (stopped) return false;
    const next = answer?.meta?.cursor;
    if ((typeof next !== "string" && typeof next !== "number") || next === "")
      throw new Error("the feed answered without a cursor");
    const head = cursor === null;
    cursor = next;
    failures = 0;
    publish(true);
    if (head) return false;
    if (answer.meta?.reset) {
      each((o) => o.onReset?.());
      return false;
    }
    const events = Array.isArray(answer.data) ? answer.data : [];
    if (events.length > 0) each((o) => o.onEvents?.(events));
    return answer.meta?.more === true;
  };

  const run = async () => {
    if (stopped || busy) return;
    if (document.hidden) return; // resumed by the visibility listener
    busy = true;
    let delay = intervalMs;
    try {
      for (let burst = 0; burst < MAX_BURST; burst += 1) {
        if (!(await ask())) break;
        if (burst === MAX_BURST - 1) delay = 0;
        if (stopped) return;
      }
    } catch {
      if (stopped) return;
      failures += 1;
      publish(true);
      delay = Math.min(intervalMs * 2 ** failures, maxBackoffMs);
    } finally {
      busy = false;
    }
    if (stopped) return;
    if (document.hidden) return;
    schedule(delay);
  };

  const onVisibility = () => {
    if (stopped) return;
    if (document.hidden) {
      clearTimeout(timer);
    } else if (!busy) {
      void run();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  void run();

  return () => {
    stopped = true;
    abort.abort();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

/**
 * Follow a feed of changes: a cursor and the events after it.
 *
 * It asks the head first (the address with no cursor, answering where the feed stands and no events), then asks
 * for what came `since` the cursor every `intervalMs`. An answer that says there is more is followed at once; one
 * that says the feed was reset calls `onReset` and carries on from its cursor. Asking pauses while the page is
 * hidden and resumes, at once, when it shows again. Failures back off exponentially up to `maxBackoffMs`; two in
 * a row make the feed unhealthy, a screen's cue to poll on its own again. The cursor lives in memory, per `key`.
 *
 * Screens that follow the same `url` and `key` at once share one feed: a single timer and cursor, every
 * screen's `onEvents` and `onReset` called for each signal. A screen that starts while the feed is already known
 * is settled at once. The feed stops when the last screen leaves.
 *
 * Answer shape: `{ data: [{ id, type, … }], meta: { cursor, reset, more } }`.
 */
export function useEventFeed(options: EventFeedOptions): EventFeedState {
  const { url, enabled = true, intervalMs = 2500, maxBackoffMs = 30000, key = "" } = options;
  const [state, setState] = useState<EventFeedState>({ ...startedState, settled: !enabled });

  // The callbacks are read fresh on each event, so a screen may pass inline functions without restarting the feed.
  const callbacks = useRef(options);
  callbacks.current = options;

  useEffect(() => {
    if (!enabled) {
      setState({ healthy: false, failures: 0, cursor: null, settled: true });
      return;
    }
    const id = `${url}\u0000${key}`;
    let feed = running.get(id);
    if (!feed) {
      const created: SharedFeed = {
        followers: new Set(),
        state: startedState,
        stop: () => {},
      };
      running.set(id, created);
      feed = created;
    }
    const follower: Follower = { callbacks, setState };
    feed.followers.add(follower);
    setState(feed.state);
    if (feed.followers.size === 1) feed.stop = startFeed(feed, url, intervalMs, maxBackoffMs);

    return () => {
      const joined = running.get(id);
      if (!joined) return;
      joined.followers.delete(follower);
      if (joined.followers.size === 0) {
        joined.stop();
        running.delete(id);
      }
    };
  }, [url, enabled, intervalMs, maxBackoffMs, key]);

  return state;
}
