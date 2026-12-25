import { useCallback, useEffect, useRef, useState } from "react";
import { problemOf, Refused } from "./api";

export interface Look<T> {
  seen: { value: T; at: Date } | null;
  /** Why the last look gave nothing; what was seen before is old then. */
  problem: string | null;
  /** The status of the refusal; null when nobody answered. */
  status: number | null;
  looking: boolean;
  again: () => void;
}

/** How often in a row "too many at once" is only waited out, before the page says so. */
const QUIET = 3;

/**
 * Asks now and every `every` milliseconds while the page is in view. One question at a time; asking `again` during
 * a question asks once more after it, so what is shown is never from before that click.
 */
export function useLook<T>(ask: () => Promise<T>, every: number | null): Look<T> {
  const [look, setLook] = useState<Omit<Look<T>, "again">>({
    seen: null,
    problem: null,
    status: null,
    looking: true,
  });
  const latest = useRef(ask);
  latest.current = ask;
  const busy = useRef(false);
  const more = useRef(false);
  const gone = useRef(false);
  /** Until when the server asked not to be asked again. */
  const held = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  const crowded = useRef(0);

  const run = useCallback(async () => {
    if (busy.current) {
      more.current = true;
      return;
    }
    busy.current = true;
    setLook((was) => ({ ...was, looking: true }));
    do {
      more.current = false;
      try {
        const value = await latest.current();
        if (gone.current) return;
        // Asked for again meanwhile: this answer may be from before a change.
        if (more.current) continue;
        crowded.current = 0;
        setLook({ seen: { value, at: new Date() }, problem: null, status: null, looking: false });
      } catch (error) {
        if (gone.current) return;
        if (error instanceof Refused && error.retryAfter) {
          held.current = Date.now() + error.retryAfter * 1000;
          clearTimeout(later.current);
          // Asked again by itself when the time is over, when the page is in view.
          later.current = setTimeout(() => {
            if (!document.hidden) void run();
          }, error.retryAfter * 1000);
          more.current = false;
          if (error.status === 429 && ++crowded.current <= QUIET) {
            setLook((was) => ({ ...was, looking: false }));
            continue;
          }
        }
        setLook((was) => ({
          seen: was.seen,
          problem: problemOf(error),
          status: error instanceof Refused ? error.status : null,
          looking: false,
        }));
      }
    } while (more.current);
    busy.current = false;
  }, []);

  useEffect(() => {
    gone.current = false;
    busy.current = false;
    const inView = () => {
      if (!document.hidden && !busy.current && Date.now() >= held.current) void run();
    };
    void run();
    const timer = every === null ? undefined : setInterval(inView, every);
    document.addEventListener("visibilitychange", inView);
    return () => {
      gone.current = true;
      clearInterval(timer);
      clearTimeout(later.current);
      document.removeEventListener("visibilitychange", inView);
    };
  }, [run, every]);

  return { ...look, again: () => void run() };
}
