import { toApiError } from "@/lib/api/client";

/**
 * The `Idempotency-Key` of each move that asks for one (`RecordAction.idempotent`): one key per intended move. A
 * service that honours the header answers a repeat of the same key and body with the first answer, so a move whose
 * answer was lost can be sent again without being made twice; one that does not know the header ignores it.
 *
 * A key is held per call (method and path) and body, outside any dialog: closing one and sending the same figures
 * again is the same move. Another body takes a new key, as does the next move once this one is answered.
 */
const held = new Map<string, { body: string; key: string }>();

/** The key to send with this body to this call: the one already held for it, else a new one. */
export function idempotencyKey(call: string, body: unknown): string {
  const sent = JSON.stringify(body ?? null);
  const kept = held.get(call);
  if (kept?.body === sent) return kept.key;
  const key = crypto.randomUUID();
  held.set(call, { body: sent, key });
  return key;
}

/** The move is over: what is sent next is a new one. */
export function releaseIdempotencyKey(call: string): void {
  held.delete(call);
}

/**
 * Whether a failed call ends the key: a 4xx refusal does, since the service may keep it and would answer the next
 * try with it. No answer, a server fault, a timeout, a conflict (the first request may still be running) and a rate
 * limit leave the move unsettled, so its key stays.
 */
export function refusalEndsKey(err: unknown): boolean {
  // A hand-written call rejects with ky's own error; the refusal is read from it either way.
  const { status } = toApiError(err);
  return status >= 400 && status < 500 && ![408, 409, 429].includes(status);
}
