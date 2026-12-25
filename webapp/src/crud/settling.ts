import type { QueryClient, QueryKey } from "@tanstack/react-query";

type Row = Record<string, unknown>;
type RowsPayload = { data: Row[] } & Record<string, unknown>;

/**
 * When to read the list again after a command the server finishes asynchronously
 * (a queued listener updates the row after the call answered): soon, then with
 * growing gaps, because how long the listener takes depends on the queue; a busy
 * worker can take a minute. The gaps add up to about a minute.
 */
export const SETTLE_DELAYS_MS: readonly number[] = [1500, 3000, 5000, 8000, 15_000, 30_000];

/** The first of them: when the list is read once more at the earliest. */
export const SETTLE_DELAY_MS = SETTLE_DELAYS_MS[0];

/** The list payload with one row's fields replaced; anything else is returned as it was. */
export function patchRow<P>(payload: P, id: unknown, patch: Row): P {
  const rows = (payload as Partial<RowsPayload> | undefined)?.data;
  if (!Array.isArray(rows) || !rows.some((row) => row.id === id)) return payload;

  return {
    ...(payload as RowsPayload),
    data: rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
  } as P;
}

/** Whether a row already has what the patch says: its `status` when the patch names one, else every field. */
export function landed(row: Row, patch: Row): boolean {
  return "status" in patch
    ? row.status === patch.status
    : Object.entries(patch).every(([key, value]) => row[key] === value);
}

/** Every cached copy of the row under the key (the same row can sit in several pages or filters). */
function copiesOf(client: QueryClient, key: QueryKey, id: unknown): Row[] {
  return client
    .getQueriesData<Partial<RowsPayload>>({ queryKey: key })
    .flatMap(([, payload]) => payload?.data ?? [])
    .filter((row) => row.id === id);
}

/**
 * Show what a command implies at once, then read the list again until the server
 * agrees, so the screen converges to the server's truth. Reading straight away
 * would bring back the old state: the server answered the command before it
 * updated the row. While the server has not caught up the implied state stays
 * on the screen (a row showing its old buttons again invites the same command a
 * second time); once the last read is in, whatever the server says stands.
 *
 * Returns a function that cancels the reads still pending.
 */
export function settleRow(
  client: QueryClient,
  key: QueryKey,
  id: unknown,
  patch: Row,
  delays: readonly number[] = SETTLE_DELAYS_MS,
): () => void {
  const show = () =>
    client.setQueriesData<unknown>({ queryKey: key }, (payload: unknown) =>
      patchRow(payload, id, patch),
    );
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  function read(attempt: number): void {
    if (attempt >= delays.length) return;

    timer = setTimeout(() => {
      void client.invalidateQueries({ queryKey: key }).then(() => {
        if (cancelled) return;
        const behind = copiesOf(client, key, id).some((row) => !landed(row, patch));
        if (!behind) return;
        // Not caught up: keep what the command implies, unless this was the last read.
        if (attempt + 1 < delays.length) show();
        read(attempt + 1);
      });
    }, delays[attempt]);
  }

  show();
  read(0);

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
