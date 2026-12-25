import type { Query, QueryCache } from "@tanstack/react-query";

/**
 * The errors a screen already says in place (a `LoadError` where its list would
 * be). The failed-reads banner leaves those alone, so one failure is said once.
 */
const shown = new Map<unknown, number>();
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version += 1;
  for (const l of listeners) l();
};

/** Mark an error as said on screen; returns the undo, for an effect's cleanup. */
export function markErrorShown(error: unknown): () => void {
  shown.set(error, (shown.get(error) ?? 0) + 1);
  changed();
  return () => {
    const n = (shown.get(error) ?? 1) - 1;
    if (n <= 0) shown.delete(error);
    else shown.set(error, n);
    changed();
  };
}

export const subscribeShownErrors = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/**
 * A read on screen right now that failed and nothing else is saying so:
 * errored, still watched by a mounted component, not being retried this
 * moment, and not already shown in place by a `LoadError`.
 */
export const isFailedRead = (q: Query): boolean =>
  q.state.status === "error" &&
  q.getObserversCount() > 0 &&
  q.state.fetchStatus !== "fetching" &&
  !shown.has(q.state.error);

/**
 * Those reads as one comparable value — their query hashes, joined — so a
 * subscriber can tell by value whether anything changed. Pure over the cache
 * and the shown set, so it is testable without React.
 */
export function failedReadsKey(cache: QueryCache): string {
  const key = cache
    .getAll()
    .filter(isFailedRead)
    .map((q) => q.queryHash)
    .sort()
    .join("\n");
  return key ? `${key}\n#${version}` : "";
}
