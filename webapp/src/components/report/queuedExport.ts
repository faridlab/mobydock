/**
 * A report's file made in the background: it is queued, the service says when it is done, and then it is saved.
 * Pure of any screen, so the waiting can be tested on its own; `ReportExport` draws the button.
 */

/** Where a queued file stands. */
export interface ExportState {
  state: "pending" | "done" | "failed";
  /** The service's reason when it failed. */
  error?: string | null;
}

export interface QueuedExport {
  /** Queues the file for one choice; answers the id to follow it by. */
  start: (key: string) => Promise<string>;
  /** Where the queued file stands. */
  status: (id: string) => Promise<ExportState>;
  /** Saves the finished file. */
  save: (id: string, key: string) => Promise<void>;
  /** Wait between two looks, in milliseconds. */
  pollMs?: number;
  /** How many looks before giving up on a file that never finishes. */
  maxPolls?: number;
  /** Replaces the wait (tests). */
  sleep?: (ms: number) => Promise<void>;
}

/** The file did not finish in time; it may still arrive, so this is not a failure of the service. */
export class ExportTimeout extends Error {}

/** The service said the file could not be made. */
export class ExportFailed extends Error {}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Queues the file, looks until it is done, saves it; throws `ExportFailed` or `ExportTimeout` otherwise. */
export async function runQueuedExport(key: string, spec: QueuedExport): Promise<void> {
  const { pollMs = 1500, maxPolls = 80, sleep = wait } = spec;
  const id = await spec.start(key);
  for (let look = 0; look < maxPolls; look++) {
    const now = await spec.status(id);
    if (now.state === "done") return spec.save(id, key);
    if (now.state === "failed") throw new ExportFailed(now.error ?? "");
    await sleep(pollMs);
  }
  throw new ExportTimeout();
}
