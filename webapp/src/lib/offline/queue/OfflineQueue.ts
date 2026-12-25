import { onlineManager } from "@tanstack/react-query";
import { classify } from "./classify";
import type {
  QueuedEntry,
  QueuedRequest,
  QueueFailure,
  QueueStorage,
  SendFailure,
  SendRequest,
} from "./types";

/** A move to make: what it is, and the requests that make it, built once the move has its id and its moment. */
export interface MoveInput<Meta = unknown> {
  kind: string;
  subject?: string;
  meta?: Meta;
  /** Called once with the id the phone made for the move and the moment it was made; put them in the bodies the service expects. */
  build: (move: { id: string; occurredAt: string }) => QueuedRequest[];
}

export type SubmitResult<Meta = unknown> =
  | { status: "sent" }
  | { status: "queued"; entry: QueuedEntry<Meta> };

export interface QueueSnapshot<Meta = unknown> {
  /** This person's moves, in the order they were made. */
  entries: readonly QueuedEntry<Meta>[];
  /** Whether a send is running now. */
  flushing: boolean;
}

export type QueueEvent = "sent" | "refused";

export interface OfflineQueueOptions {
  storage: QueueStorage;
  send: SendRequest;
  /** Who is signed in; null means nobody, and nothing is shown or sent. */
  owner: () => string | null;
  /** Defaults to TanStack's `onlineManager`, the skeleton's one source of truth for connectivity. */
  isOnline?: () => boolean;
  now?: () => Date;
  newId?: () => string;
  /** The waits between sends while the service stays unreachable; the last one repeats. */
  retryDelaysMs?: readonly number[];
  /** Sends that met a busy or broken service before a move is given up as refused. */
  maxRetries?: number;
  /**
   * How long a move may stay on the device, counted from the moment it was made, whoever it belongs to: an older one,
   * waiting or refused, is dropped the next time the queue loads or sends. A person who never signs in on this device
   * again would otherwise leave their moves (and the photos in them) on it for good. 30 days by default; `null` keeps
   * moves until they are sent or discarded.
   */
  retentionMs?: number | null;
}

const DEFAULT_DELAYS_MS = [5_000, 15_000, 30_000, 60_000] as const;
const DEFAULT_MAX_RETRIES = 6;
const DEFAULT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const EMPTY: QueueSnapshot = { entries: [], flushing: false };

const toFailure = (error: unknown): SendFailure => {
  const e = error as Partial<SendFailure> | null;
  const status = typeof e?.status === "number" ? e.status : 0;
  return {
    status,
    code: typeof e?.code === "string" ? e.code : undefined,
    message: typeof e?.message === "string" ? e.message : "",
  };
};

/**
 * A queue of moves made on a device that may have no signal. A move is kept first, then sent; it leaves the queue when
 * the service took it. Moves are sent in the order they were made, one request at a time, and every request of a move
 * carries the move's id as its idempotency key, so a move whose answer was lost goes again without being made twice.
 *
 * - No answer (no signal, a timeout): the queue waits; nothing is held against the move.
 * - A busy or broken service: the move goes again after a wait, and is given up after `maxRetries` so one bad move
 *   never holds the rest.
 * - The service says no (a rule, a state that changed): the move is kept as `refused` with the service's own words
 *   for the person to read, and the moves after it still go; the service judges each against the state it has now.
 * - A signed-out session: the move waits for the next sign-in, as the same person.
 *
 * Plain TypeScript with no React in it; `useOfflineQueue` reads it.
 */
export class OfflineQueue<Meta = unknown> {
  private readonly storage: QueueStorage;
  private readonly sender: SendRequest;
  private readonly ownerOf: () => string | null;
  private readonly isOnline: () => boolean;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly delays: readonly number[];
  private readonly maxRetries: number;
  private readonly retentionMs: number | null;

  private all = new Map<string, QueuedEntry<Meta>>();
  private loaded: Promise<void> | null = null;
  private snapshot: QueueSnapshot<Meta> = EMPTY as QueueSnapshot<Meta>;
  private listeners = new Set<() => void>();
  private handlers: Record<QueueEvent, Set<(entry: QueuedEntry<Meta>) => void>> = {
    sent: new Set(),
    refused: new Set(),
  };
  private running: Promise<void> | null = null;
  /** Moves a person is sending right now (`submit`), outside the flush: a flush leaves them alone. */
  private direct = new Set<string>();
  /** Moves with a request in flight, from a flush or a direct send. */
  private sending = new Set<string>();
  /** Moves discarded while in flight: nothing is written back for them, so a discard stays done. */
  private discarded = new Set<string>();
  private again = false;
  private flushing = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;

  constructor(options: OfflineQueueOptions) {
    this.storage = options.storage;
    this.sender = options.send;
    this.ownerOf = options.owner;
    this.isOnline = options.isOnline ?? (() => onlineManager.isOnline());
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.delays = options.retryDelaysMs?.length ? options.retryDelaysMs : DEFAULT_DELAYS_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retentionMs =
      options.retentionMs === undefined ? DEFAULT_RETENTION_MS : options.retentionMs;
  }

  // ── Reading ──────────────────────────────────────────────────────────

  /** For `useSyncExternalStore`: the same object until something changes. */
  getSnapshot = (): QueueSnapshot<Meta> => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    void this.load();
    return () => this.listeners.delete(listener);
  };

  /** Called when a move was taken by the service (`sent`) or said no to (`refused`). */
  on(event: QueueEvent, handler: (entry: QueuedEntry<Meta>) => void): () => void {
    this.handlers[event].add(handler);
    return () => this.handlers[event].delete(handler);
  }

  /** Reads what the device kept. Safe to call again; it reads once. */
  load(): Promise<void> {
    this.loaded ??= this.storage.all().then(
      async (rows) => {
        for (const row of rows) this.all.set(row.id, row as QueuedEntry<Meta>);
        await this.dropExpired();
        this.publish();
      },
      () => {
        // Storage that cannot be read holds nothing the person could be shown; submit() will refuse what it cannot keep.
        this.publish();
      },
    );
    return this.loaded;
  }

  // ── Making a move ────────────────────────────────────────────────────

  /**
   * Makes a move. It is kept first, so a closed app loses nothing, then sent now when nothing is waiting before it and
   * the device is online; otherwise it waits its turn.
   *
   * - `sent`: the service took it.
   * - `queued`: it is kept and will go in order when it can.
   * - A throw: the service refused it (the thrown value is its {@link SendFailure}), and nothing is kept: the screen
   *   shows the refusal where the person can fix it. A throw too when the move cannot be kept on the device.
   */
  async submit(input: MoveInput<Meta>): Promise<SubmitResult<Meta>> {
    await this.load();
    const owner = this.ownerOf();
    if (owner === null) throw new Error("No one is signed in.");

    const id = this.newId();
    const createdAt = this.now().toISOString();
    const entry: QueuedEntry<Meta> = {
      id,
      seq: this.nextSeq(),
      owner,
      createdAt,
      kind: input.kind,
      subject: input.subject,
      meta: input.meta,
      requests: input.build({ id, occurredAt: createdAt }),
      done: 0,
      attempts: 0,
      state: "pending",
    };

    const earlier = this.waiting(owner).length > 0;
    // Claimed before it is kept, so a flush that starts in between never picks it up as one it should send.
    this.direct.add(id);
    let outcome: Awaited<ReturnType<OfflineQueue<Meta>["process"]>>;
    try {
      await this.keep(entry);

      if (earlier || !this.isOnline()) {
        this.direct.delete(id);
        void this.flush();
        return { status: "queued", entry };
      }

      outcome = await this.process(entry, true);
    } finally {
      this.direct.delete(id);
    }
    if (outcome.kind === "sent") return { status: "sent" };
    if (outcome.kind === "refused") {
      await this.drop(entry.id);
      throw outcome.failure;
    }
    if (outcome.kind === "wait") this.afterWait();
    return { status: "queued", entry: this.all.get(id) ?? entry };
  }

  // ── Sending ──────────────────────────────────────────────────────────

  /** Sends what waits, in order, until something has to wait. Runs one at a time; a second call joins the first. */
  flush(): Promise<void> {
    if (this.running) {
      // A call that comes while a send is finishing may find it already past what it would have sent: go once more.
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.run();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async run(): Promise<void> {
    await this.load();
    this.clearTimer();
    // Awaited only when something is dropped: a send that finds nothing to drop must not give up its turn.
    if (this.expired().length) await this.dropExpired();
    const owner = this.ownerOf();
    if (owner === null || !this.isOnline()) return;

    this.setFlushing(true);
    try {
      for (const listed of this.waiting(owner)) {
        // Read again: what was listed may have been sent, refused or taken up by a direct send since.
        const entry = this.all.get(listed.id);
        if (entry?.state !== "pending" || this.direct.has(entry.id)) continue;
        const outcome = await this.process(entry);
        if (outcome.kind === "wait") {
          this.afterWait();
          return;
        }
        if (outcome.kind === "signin") return;
      }
      this.failures = 0;
    } finally {
      this.setFlushing(false);
    }
  }

  /** Sends the requests of a move that are not sent yet, and records how it went. */
  private async process(
    entry: QueuedEntry<Meta>,
    direct = false,
  ): Promise<
    | { kind: "sent" }
    | { kind: "gone" }
    | { kind: "wait" }
    | { kind: "signin" }
    | { kind: "refused"; failure: QueueFailure }
  > {
    this.sending.add(entry.id);
    try {
      return await this.send(entry, direct);
    } finally {
      this.sending.delete(entry.id);
      this.discarded.delete(entry.id);
    }
  }

  private async send(
    entry: QueuedEntry<Meta>,
    direct: boolean,
  ): Promise<
    | { kind: "sent" }
    | { kind: "gone" }
    | { kind: "wait" }
    | { kind: "signin" }
    | { kind: "refused"; failure: QueueFailure }
  > {
    let current = entry;
    while (current.done < current.requests.length) {
      // A move discarded while an earlier request was in flight sends nothing more and is not written back.
      if (!this.all.has(current.id)) return { kind: "gone" };
      const index = current.done;
      const request = current.requests[index] as QueuedRequest;
      try {
        await this.sender(request, {
          entryId: current.id,
          index,
          key: current.requests.length === 1 ? current.id : `${current.id}:${index}`,
        });
      } catch (error) {
        if (!this.all.has(current.id)) return { kind: "gone" };
        return this.failed(current, toFailure(error), direct);
      }
      if (!this.all.has(current.id)) return { kind: "gone" };
      current = { ...current, done: current.done + 1 };
      await this.keep(current);
    }

    await this.drop(current.id);
    this.failures = 0;
    this.emit("sent", current);
    return { kind: "sent" };
  }

  /** `direct`: the person is making the move right now and sees the answer, so a refusal is thrown to them, not kept. */
  private async failed(entry: QueuedEntry<Meta>, failure: SendFailure, direct: boolean) {
    const kind = classify(failure);

    if (kind === "wait") return { kind: "wait" as const };
    if (kind === "signin") return { kind: "signin" as const };

    if (kind === "retry") {
      const attempts = entry.attempts + 1;
      if (attempts < this.maxRetries) {
        await this.keep({ ...entry, attempts });
        return { kind: "wait" as const };
      }
    }

    const refusal: QueueFailure = {
      status: failure.status,
      code: failure.code,
      message: failure.message,
      at: this.now().toISOString(),
    };
    if (!direct) {
      const refused: QueuedEntry<Meta> = { ...entry, state: "refused", failure: refusal };
      await this.keep(refused);
      if (!this.discarded.has(entry.id)) this.emit("refused", refused);
    }
    return { kind: "refused" as const, failure: refusal };
  }

  // ── A person's decisions ─────────────────────────────────────────────

  /** Sends a refused move once more, as a new try. */
  async retry(id: string): Promise<void> {
    await this.load();
    const entry = this.all.get(id);
    if (entry?.state !== "refused") return;
    await this.keep({ ...entry, state: "pending", attempts: 0, failure: undefined });
    void this.flush();
  }

  /** The person has read the refusal: the move is dropped. */
  async discard(id: string): Promise<void> {
    await this.load();
    await this.drop(id);
  }

  /**
   * Drops every move `owner` has on this device, waiting or refused. A product calls it when that person should leave
   * nothing behind (an account removed from the device); a plain sign-out does not, because the moves wait for the
   * next sign-in as the same person. Moves of other people are left alone.
   */
  async discardOwner(owner: string): Promise<void> {
    await this.load();
    for (const entry of this.owned(owner)) {
      // A move with a request in flight cannot be called back, but nothing is written for it afterwards.
      if (this.sending.has(entry.id)) this.discarded.add(entry.id);
      await this.drop(entry.id);
    }
  }

  /** Reads who is signed in again (after a sign-in or a sign-out) and sends what that person has waiting. */
  refresh(): void {
    this.publish();
    void this.flush();
  }

  // ── Running by itself ────────────────────────────────────────────────

  /**
   * Sends on its own: now, whenever the device comes back online and whenever the page is shown again. Returns what
   * undoes it. A screen that keeps moves mounts this once (`useOfflineQueue` does).
   */
  start(): () => void {
    const kick = () => void this.flush();
    const offOnline = onlineManager.subscribe((online) => {
      if (online) kick();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") kick();
    };
    document.addEventListener("visibilitychange", onVisible);
    kick();
    return () => {
      offOnline();
      document.removeEventListener("visibilitychange", onVisible);
      this.clearTimer();
    };
  }

  // ── Inside ───────────────────────────────────────────────────────────

  private waiting(owner: string): QueuedEntry<Meta>[] {
    return this.owned(owner).filter((entry) => entry.state === "pending");
  }

  private owned(owner: string): QueuedEntry<Meta>[] {
    return [...this.all.values()]
      .filter((entry) => entry.owner === owner)
      .sort((a, b) => a.seq - b.seq);
  }

  /** The moves older than the retention, whoever they belong to, apart from one being sent right now. */
  private expired(): QueuedEntry<Meta>[] {
    if (this.retentionMs === null) return [];
    const oldest = this.now().getTime() - this.retentionMs;
    return [...this.all.values()].filter((entry) => {
      const made = Date.parse(entry.createdAt);
      return Number.isFinite(made) && made < oldest && !this.sending.has(entry.id);
    });
  }

  private async dropExpired(): Promise<void> {
    for (const entry of this.expired()) {
      await this.drop(entry.id).catch(() => {
        /* kept on the device until the next try */
      });
    }
  }

  private nextSeq(): number {
    let max = 0;
    for (const entry of this.all.values()) max = Math.max(max, entry.seq);
    return max + 1;
  }

  private async keep(entry: QueuedEntry<Meta>): Promise<void> {
    if (this.discarded.has(entry.id)) return;
    await this.storage.put(entry);
    this.all.set(entry.id, entry);
    this.publish();
  }

  private async drop(id: string): Promise<void> {
    await this.storage.remove(id);
    this.all.delete(id);
    this.publish();
  }

  private afterWait(): void {
    this.failures += 1;
    if (!this.isOnline()) return;
    this.clearTimer();
    const delay = this.delays[Math.min(this.failures - 1, this.delays.length - 1)] as number;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private setFlushing(value: boolean): void {
    this.flushing = value;
    this.publish();
  }

  private emit(event: QueueEvent, entry: QueuedEntry<Meta>): void {
    for (const handler of this.handlers[event]) {
      try {
        handler(entry);
      } catch {
        /* a screen's reaction must not stop the queue */
      }
    }
  }

  private publish(): void {
    const owner = this.ownerOf();
    this.snapshot = {
      entries: owner === null ? [] : this.owned(owner),
      flushing: this.flushing,
    };
    for (const listener of this.listeners) listener();
  }
}
