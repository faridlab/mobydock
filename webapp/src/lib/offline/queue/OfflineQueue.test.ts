import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineQueue, type OfflineQueueOptions } from "./OfflineQueue";
import { memoryQueueStorage } from "./storage";
import type { QueuedRequest, SendFailure, SendRequest } from "./types";

/** A failure as `toApiError` makes it: status, the service's code and its sentence. */
const failure = (status: number, message = "no", code?: string): SendFailure => ({
  status,
  message,
  code,
});

interface Sent {
  path: string;
  key: string;
  json?: Record<string, unknown>;
}

function setup(options: Partial<OfflineQueueOptions> = {}) {
  const sent: Sent[] = [];
  /** What the service answers, per path: undefined takes the request. */
  const answers = new Map<string, SendFailure[]>();
  const send: SendRequest = async (request, { key }) => {
    const next = answers.get(request.path)?.shift();
    if (next) throw next;
    sent.push({ path: request.path, key, json: request.json });
  };
  let online = true;
  let tick = 0;
  let id = 0;
  const storage = options.storage ?? memoryQueueStorage();
  const queue = new OfflineQueue({
    storage,
    send,
    owner: () => "courier-1",
    isOnline: () => online,
    now: () => new Date(Date.UTC(2026, 11, 4, 9, 0, tick++)),
    newId: () => `move-${++id}`,
    retryDelaysMs: [1_000, 2_000],
    maxRetries: 3,
    // The clock above counts its own calls, so the age check is off here and tested with a clock of its own.
    retentionMs: null,
    ...options,
  });
  return {
    queue,
    sent,
    answers,
    storage,
    setOnline: (value: boolean) => {
      online = value;
    },
  };
}

const step = (path: string, extra: Partial<QueuedRequest> = {}) => ({
  kind: "courier.step",
  subject: path,
  build: ({ id, occurredAt }: { id: string; occurredAt: string }): QueuedRequest[] => [
    { method: "POST", path, json: { move_id: id, occurred_at: occurredAt }, ...extra },
  ],
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a move made with a signal", () => {
  it("is sent at once, with its id and the moment it was made, and leaves nothing behind", async () => {
    const { queue, sent, storage } = setup();

    const result = await queue.submit(step("a/picked-up"));

    expect(result).toEqual({ status: "sent" });
    expect(sent).toEqual([
      {
        path: "a/picked-up",
        key: "move-1",
        json: { move_id: "move-1", occurred_at: "2026-12-04T09:00:00.000Z" },
      },
    ]);
    expect(await storage.all()).toEqual([]);
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("is thrown back to the person when the service refuses it, and nothing is kept", async () => {
    const { queue, answers, storage } = setup();
    answers.set("a/delivered", [failure(422, "Needs proof", "proof_required")]);

    await expect(queue.submit(step("a/delivered"))).rejects.toMatchObject({
      status: 422,
      code: "proof_required",
    });

    expect(await storage.all()).toEqual([]);
  });

  it("is not reported as refused to the listeners when the person saw the refusal themself", async () => {
    const { queue, answers } = setup();
    const refused = vi.fn();
    queue.on("refused", refused);
    answers.set("a/delivered", [failure(409)]);

    await expect(queue.submit(step("a/delivered"))).rejects.toBeDefined();

    expect(refused).not.toHaveBeenCalled();
  });
});

describe("a move made without a signal", () => {
  it("is kept and counted, and nothing is sent while the device is offline", async () => {
    const { queue, sent, setOnline, storage } = setup();
    setOnline(false);

    const result = await queue.submit(step("a/picked-up"));

    expect(result.status).toBe("queued");
    expect(sent).toEqual([]);
    expect((await storage.all()).map((e) => e.id)).toEqual(["move-1"]);
    expect(queue.getSnapshot().entries.map((e) => e.state)).toEqual(["pending"]);
  });

  it("goes in the order it was made when the signal is back, each with the moment it was made", async () => {
    const { queue, sent, setOnline } = setup();
    setOnline(false);
    await queue.submit(step("a/picked-up"));
    await queue.submit(step("a/on-the-way"));
    await queue.submit(step("a/delivered"));

    setOnline(true);
    await queue.flush();

    expect(sent.map((s) => s.path)).toEqual(["a/picked-up", "a/on-the-way", "a/delivered"]);
    expect(sent.map((s) => s.json?.occurred_at)).toEqual([
      "2026-12-04T09:00:00.000Z",
      "2026-12-04T09:00:01.000Z",
      "2026-12-04T09:00:02.000Z",
    ]);
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("is kept when the request reaches no one, and goes again with the same id", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/picked-up", [failure(0, "unreachable")]);

    const result = await queue.submit(step("a/picked-up"));
    expect(result.status).toBe("queued");
    expect(sent).toEqual([]);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(sent.map((s) => s.key)).toEqual(["move-1"]);
    expect(sent[0]?.json?.move_id).toBe("move-1");
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("a move that arrives behind a waiting one waits its turn, even with a signal", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/picked-up", [failure(0), failure(0)]);
    await queue.submit(step("a/picked-up"));

    const second = await queue.submit(step("a/on-the-way"));

    expect(second.status).toBe("queued");
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent.map((s) => s.path)).toEqual(["a/picked-up", "a/on-the-way"]);
  });

  it("stops at the first move that cannot go, so a later one never overtakes it", async () => {
    const { queue, sent, answers, setOnline } = setup();
    setOnline(false);
    await queue.submit(step("a/picked-up"));
    await queue.submit(step("a/on-the-way"));
    setOnline(true);
    answers.set("a/picked-up", [failure(0)]);

    await queue.flush();

    expect(sent).toEqual([]);
    expect(queue.getSnapshot().entries).toHaveLength(2);
  });

  it("waits longer after each failure, and the last wait repeats", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/x", [failure(0), failure(0), failure(0)]);
    await queue.submit(step("a/x"));

    await vi.advanceTimersByTimeAsync(999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1); // 1 s: second failure
    await vi.advanceTimersByTimeAsync(1_999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1); // 2 s: third failure
    await vi.advanceTimersByTimeAsync(2_000); // the last wait repeats: taken now
    expect(sent.map((s) => s.path)).toEqual(["a/x"]);
  });

  it("keeps a photo that was sent when only the step after it failed, and sends only the step again", async () => {
    const { queue, sent, answers } = setup();
    const photo = new Blob(["jpeg"], { type: "image/jpeg" });
    answers.set("a/delivered", [failure(0)]);

    await queue.submit({
      kind: "courier.step",
      subject: "a",
      build: ({ id, occurredAt }) => [
        { method: "POST", path: "a/proof", form: { photo } },
        { method: "POST", path: "a/delivered", json: { move_id: id, occurred_at: occurredAt } },
      ],
    });
    expect(sent.map((s) => s.path)).toEqual(["a/proof"]);
    expect(queue.getSnapshot().entries[0]?.done).toBe(1);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(sent.map((s) => s.path)).toEqual(["a/proof", "a/delivered"]);
    expect(sent.map((s) => s.key)).toEqual(["move-1:0", "move-1:1"]);
  });
});

describe("a move the service says no to", () => {
  it("is kept as refused with the service's words, and the moves after it still go", async () => {
    const { queue, sent, answers, setOnline } = setup();
    setOnline(false);
    await queue.submit(step("a/picked-up"));
    await queue.submit(step("b/picked-up"));
    setOnline(true);
    answers.set("a/picked-up", [failure(409, "Not allowed in this state", "invalid_transition")]);
    const refused = vi.fn();
    queue.on("refused", refused);

    await queue.flush();

    const [first, second] = queue.getSnapshot().entries;
    expect(first).toMatchObject({
      id: "move-1",
      state: "refused",
      failure: { status: 409, code: "invalid_transition", message: "Not allowed in this state" },
    });
    expect(second).toBeUndefined();
    expect(sent.map((s) => s.path)).toEqual(["b/picked-up"]);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(refused.mock.calls[0]?.[0]).toMatchObject({ id: "move-1" });
  });

  it("is not sent again by a later send, until the person says to try again", async () => {
    const { queue, sent, answers, setOnline } = setup();
    setOnline(false);
    await queue.submit(step("a/picked-up"));
    setOnline(true);
    answers.set("a/picked-up", [failure(409, "no", "invalid_transition")]);
    await queue.flush();
    await queue.flush();
    expect(sent).toEqual([]);

    await queue.retry("move-1");
    await queue.flush();

    expect(sent.map((s) => s.path)).toEqual(["a/picked-up"]);
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("is dropped when the person has read it", async () => {
    const { queue, answers, setOnline, storage } = setup();
    setOnline(false);
    await queue.submit(step("a/picked-up"));
    setOnline(true);
    answers.set("a/picked-up", [failure(403, "Not yours", "not_assigned_to_you")]);
    await queue.flush();

    await queue.discard("move-1");

    expect(queue.getSnapshot().entries).toEqual([]);
    expect(await storage.all()).toEqual([]);
  });
});

describe("a service that is busy or broken", () => {
  it("is tried again, and the move is given up as refused after the allowed tries", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/x", [failure(503, "busy"), failure(503, "busy"), failure(502, "bad gateway")]);

    await queue.submit(step("a/x"));
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(sent).toEqual([]);
    expect(queue.getSnapshot().entries[0]).toMatchObject({
      state: "refused",
      failure: { status: 502 },
    });
  });

  it("does not hold the moves behind a poison move for ever", async () => {
    const { queue, sent, answers, setOnline } = setup();
    setOnline(false);
    await queue.submit(step("a/x"));
    await queue.submit(step("b/y"));
    setOnline(true);
    answers.set("a/x", [failure(500), failure(500), failure(500)]);

    await queue.flush();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(sent.map((s) => s.path)).toEqual(["b/y"]);
  });

  it("reads a rate limit as a wait, not a refusal", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/x", [failure(429, "slow down")]);

    await queue.submit(step("a/x"));
    expect(queue.getSnapshot().entries[0]?.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1_000);

    expect(sent.map((s) => s.path)).toEqual(["a/x"]);
  });
});

describe("a session that ended", () => {
  it("keeps the move and sends nothing more until the queue is run again", async () => {
    const { queue, sent, answers } = setup();
    answers.set("a/x", [failure(401, "Unauthenticated")]);

    const result = await queue.submit(step("a/x"));
    await vi.advanceTimersByTimeAsync(120_000);

    expect(result.status).toBe("queued");
    expect(sent).toEqual([]);
    expect(queue.getSnapshot().entries).toHaveLength(1);

    queue.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.path)).toEqual(["a/x"]);
  });
});

describe("whose moves they are", () => {
  it("never shows or sends another person's moves", async () => {
    const storage = memoryQueueStorage();
    let owner: string | null = "courier-1";
    const first = setup({ storage, owner: () => owner, isOnline: () => false });
    await first.queue.submit(step("a/x"));

    owner = "courier-2";
    const sent: string[] = [];
    const second = new OfflineQueue({
      storage,
      send: async (request) => {
        sent.push(request.path);
      },
      owner: () => owner,
      isOnline: () => true,
    });
    await second.load();
    await second.flush();

    expect(second.getSnapshot().entries).toEqual([]);
    expect(sent).toEqual([]);

    owner = "courier-1";
    second.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(["a/x"]);
  });

  it("shows nothing and sends nothing when no one is signed in", async () => {
    const storage = memoryQueueStorage();
    const { queue } = setup({ storage, isOnline: () => false });
    await queue.submit(step("a/x"));

    const out = new OfflineQueue({
      storage,
      send: vi.fn(),
      owner: () => null,
      isOnline: () => true,
    });
    await out.load();

    expect(out.getSnapshot().entries).toEqual([]);
    await expect(out.submit(step("a/y"))).rejects.toThrow();
  });
});

describe("after the app was closed", () => {
  it("reads the moves the device kept and sends them in their old order", async () => {
    const storage = memoryQueueStorage();
    const before = setup({ storage, isOnline: () => false });
    await before.queue.submit(step("a/picked-up"));
    await before.queue.submit(step("a/on-the-way"));

    const sent: string[] = [];
    const after = new OfflineQueue({
      storage,
      send: async (request) => {
        sent.push(request.path);
      },
      owner: () => "courier-1",
      isOnline: () => true,
    });
    await after.flush();

    expect(sent).toEqual(["a/picked-up", "a/on-the-way"]);
  });

  it("a move made after a restart goes behind the ones kept before it", async () => {
    const storage = memoryQueueStorage();
    const before = setup({ storage, isOnline: () => false });
    await before.queue.submit(step("a/picked-up"));

    const after = setup({ storage, isOnline: () => false, newId: () => "after-restart" });
    await after.queue.submit(step("a/on-the-way"));

    expect((await storage.all()).map((e) => [e.id, e.seq])).toEqual([
      ["move-1", 1],
      ["after-restart", 2],
    ]);
  });
});

describe("keeping a move", () => {
  it("refuses a move that cannot be kept on the device, so it never looks sent", async () => {
    const storage = {
      all: async () => [],
      put: async () => {
        throw new Error("quota");
      },
      remove: async () => {},
    };
    const { queue, sent } = setup({ storage });

    await expect(queue.submit(step("a/x"))).rejects.toThrow("quota");
    expect(sent).toEqual([]);
  });

  it("tells a screen when a move was taken", async () => {
    const { queue } = setup();
    const taken = vi.fn();
    queue.on("sent", taken);

    await queue.submit(step("a/x"));

    expect(taken).toHaveBeenCalledTimes(1);
    expect(taken.mock.calls[0]?.[0]).toMatchObject({ id: "move-1", kind: "courier.step" });
  });
});

describe("a send that starts while a move is being sent directly", () => {
  /** A send that stays open until `open()` is called, counting every request it was handed. */
  function gated() {
    const calls: string[] = [];
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const send: SendRequest = async (request, { key }) => {
      calls.push(`${request.path}#${key}`);
      await gate;
    };
    return { calls, send, open: () => open() };
  }

  it("does not send the same move a second time", async () => {
    const { calls, send, open } = gated();
    const { queue } = setup({ send });

    const pending = queue.submit(step("a/picked-up"));
    await vi.advanceTimersByTimeAsync(0);
    const flushed = queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    open();
    await flushed;

    await expect(pending).resolves.toEqual({ status: "sent" });
    expect(calls).toEqual(["a/picked-up#move-1"]);
  });

  it("does not keep a refused copy of a move the person was already told was refused", async () => {
    const calls: string[] = [];
    let refuse: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    const send: SendRequest = async (request) => {
      calls.push(request.path);
      await gate;
      throw failure(422, "not allowed", "rule");
    };
    const { queue } = setup({ send });

    const pending = queue.submit(step("a/picked-up"));
    const caught = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    const flushed = queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    refuse();
    await flushed;

    expect(await caught).toMatchObject({ status: 422 });
    expect(calls).toHaveLength(1);
    expect(queue.getSnapshot().entries).toEqual([]);
  });
});

describe("leaving nothing behind", () => {
  const DAY = 24 * 60 * 60 * 1000;

  it("discards every move one person has, and only theirs", async () => {
    const storage = memoryQueueStorage();
    let owner = "courier-1";
    const { queue } = setup({ storage, owner: () => owner, isOnline: () => false });
    await queue.submit(step("a/x"));
    await queue.submit(step("a/y"));
    owner = "courier-2";
    await queue.submit(step("b/x"));

    await queue.discardOwner("courier-1");

    expect((await storage.all()).map((e) => [e.owner, e.subject])).toEqual([["courier-2", "b/x"]]);
    owner = "courier-1";
    queue.refresh();
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("keeps a move gone when it is discarded while a flush is sending it", async () => {
    const storage = memoryQueueStorage();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const send: SendRequest = async (request) => {
      calls.push(request.path);
      await gate;
      throw failure(503, "busy");
    };
    const { queue, setOnline } = setup({ storage, send });
    setOnline(false);
    await queue.submit(step("a/x"));
    setOnline(true);

    const flushed = queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(["a/x"]);

    await queue.discardOwner("courier-1");
    release();
    await vi.advanceTimersByTimeAsync(0);
    await flushed;

    expect(await storage.all()).toEqual([]);
    expect(queue.getSnapshot().entries).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toEqual(["a/x"]);
  });

  it("sends nothing more of a move discarded between its requests, and writes nothing back", async () => {
    const storage = memoryQueueStorage();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const send: SendRequest = async (request) => {
      calls.push(request.path);
      if (request.path === "a/photo") await gate;
    };
    const { queue, setOnline } = setup({ storage, send });
    const events: string[] = [];
    queue.on("sent", () => events.push("sent"));
    queue.on("refused", () => events.push("refused"));
    setOnline(false);
    await queue.submit({
      kind: "courier.step",
      subject: "a/photo",
      build: (): QueuedRequest[] => [
        { method: "POST", path: "a/photo" },
        { method: "POST", path: "a/status" },
      ],
    });
    setOnline(true);

    const flushed = queue.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(["a/photo"]);

    await queue.discardOwner("courier-1");
    release();
    await vi.advanceTimersByTimeAsync(0);
    await flushed;

    expect(calls).toEqual(["a/photo"]);
    expect(events).toEqual([]);
    expect(await storage.all()).toEqual([]);
    expect(queue.getSnapshot().entries).toEqual([]);
  });

  it("discards a refused move too", async () => {
    const storage = memoryQueueStorage();
    const { queue, answers, setOnline } = setup({ storage });
    setOnline(false);
    await queue.submit(step("a/x"));
    await queue.submit(step("a/y"));
    answers.set("a/x", [failure(422, "no")]);
    setOnline(true);
    await queue.flush();
    expect((await storage.all()).map((e) => e.state).sort()).toEqual(["refused"]);

    await queue.discardOwner("courier-1");

    expect(await storage.all()).toEqual([]);
  });

  it("drops a move older than the retention when the device is read, whoever it belongs to", async () => {
    const storage = memoryQueueStorage();
    const start = Date.UTC(2026, 10, 1);
    let at = start;
    const make = (owner: string, retentionMs?: number | null) =>
      new OfflineQueue({
        storage,
        send: vi.fn(),
        owner: () => owner,
        isOnline: () => false,
        now: () => new Date(at),
        retentionMs,
      });
    await make("courier-1").submit(step("a/old"));
    at = start + 20 * DAY;
    await make("courier-2").submit(step("b/new"));

    at = start + 31 * DAY;
    const later = make("courier-2");
    await later.load();

    expect((await storage.all()).map((e) => e.subject)).toEqual(["b/new"]);
    expect(later.getSnapshot().entries.map((e) => e.subject)).toEqual(["b/new"]);
  });

  it("keeps a move for as long as it is told to, or for good with null", async () => {
    const storage = memoryQueueStorage();
    let at = Date.UTC(2026, 10, 1);
    const make = (retentionMs: number | null) =>
      new OfflineQueue({
        storage,
        send: vi.fn(),
        owner: () => "courier-1",
        isOnline: () => false,
        now: () => new Date(at),
        retentionMs,
      });
    await make(null).submit(step("a/x"));
    at += 400 * DAY;
    const forever = make(null);
    await forever.load();
    expect(await storage.all()).toHaveLength(1);

    await make(7 * DAY).load();
    expect(await storage.all()).toEqual([]);
  });
});
