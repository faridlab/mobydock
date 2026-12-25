import { useEffect, useSyncExternalStore } from "react";
import type { OfflineQueue, QueueSnapshot } from "./OfflineQueue";
import type { QueuedEntry } from "./types";

export interface OfflineQueueView<Meta> extends QueueSnapshot<Meta> {
  /** Moves still to go, in order. */
  pending: readonly QueuedEntry<Meta>[];
  /** Moves the service said no to, kept for the person to read. */
  refused: readonly QueuedEntry<Meta>[];
  retry: (id: string) => Promise<void>;
  discard: (id: string) => Promise<void>;
}

/**
 * Reads a queue and keeps it running while the screen is mounted: it sends on its own when the signal is back and when
 * the page is shown again. `owner` is who is signed in: when it changes the queue shows and sends that person's moves.
 */
export function useOfflineQueue<Meta>(
  queue: OfflineQueue<Meta>,
  owner: string | null,
): OfflineQueueView<Meta> {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);

  useEffect(() => queue.start(), [queue]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of person is the reason to read the queue again
  useEffect(() => queue.refresh(), [queue, owner]);

  return {
    ...snapshot,
    pending: snapshot.entries.filter((entry) => entry.state === "pending"),
    refused: snapshot.entries.filter((entry) => entry.state === "refused"),
    retry: (id) => queue.retry(id),
    discard: (id) => queue.discard(id),
  };
}
