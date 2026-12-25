/**
 * The offline write queue: a person on a phone with a weak signal makes a move; when it cannot be sent it is kept on the
 * device and sent, in order, when the signal is back. The skeleton's posture stays read-only (docs/plan/offline-capability);
 * this is an opt-in seam for a screen whose work is done in the field (a courier, an inspector), never a default of the
 * CRUD engine.
 */

/** One request of a move: a JSON body, or a multipart form whose parts may be files. */
export interface QueuedRequest {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  /** Relative to the API base, as `api` takes it (`api/v1/things/1/finish`). */
  path: string;
  json?: Record<string, unknown>;
  /** A multipart body. Files are kept as they are in IndexedDB. */
  form?: Record<string, string | Blob>;
}

/** Why the service did not take a move. `status` 0 never appears here: no answer is a wait, not a refusal. */
export interface QueueFailure {
  status: number;
  /** The service's stable name for the refusal (`invalid_transition`), when it sends one. */
  code?: string;
  /** The service's own sentence, in the interface's language. */
  message: string;
  /** When the refusal was read, ISO 8601. */
  at: string;
}

export type QueueState = "pending" | "refused";

/** One move waiting to be sent. */
export interface QueuedEntry<Meta = unknown> {
  /** The id the phone made for the move; every request of the entry carries it as its idempotency key, so a resend is safe. */
  id: string;
  /** The order moves were made in; they are sent in this order. */
  seq: number;
  /** Who made the move. Another person on the same device neither sees nor sends it. */
  owner: string;
  /** When the move was made on the device, ISO 8601. */
  createdAt: string;
  /** The product's own label for the kind of move. */
  kind: string;
  /** What the move is about (an id), so a screen can show a delivery as already moved. */
  subject?: string;
  /** The product's own words for the screen; plain data (kept as JSON-like in IndexedDB). */
  meta?: Meta;
  requests: QueuedRequest[];
  /** How many requests were sent already: a resend of a photo is not made when only the step after it failed. */
  done: number;
  /** Sends that ended in a retry (the service was down or unreachable). */
  attempts: number;
  state: QueueState;
  failure?: QueueFailure;
}

/** Where entries are kept: IndexedDB in the app, memory in tests. */
export interface QueueStorage {
  all(): Promise<QueuedEntry[]>;
  put(entry: QueuedEntry): Promise<void>;
  remove(id: string): Promise<void>;
}

/** What a sender throws: an `ApiError` (status, code, message), which is what `toApiError` makes of any failure. */
export interface SendFailure {
  status: number;
  code?: string;
  message: string;
}

/** Sends one request. Resolves when the service took it; throws a {@link SendFailure} otherwise. */
export type SendRequest = (
  request: QueuedRequest,
  context: { entryId: string; index: number; key: string },
) => Promise<void>;

/** How a failed send is read: wait and try again, wait for a sign-in, or the service said no. */
export type FailureKind = "wait" | "retry" | "signin" | "refused";
