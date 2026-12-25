import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FeedEvent, useEventFeed } from "./useEventFeed";

/**
 * The feed is followed through the shared api client; the client is replaced by a script of answers, one per
 * ask, so each test reads the asks the hook made (their cursor) and what it did with the answers.
 */
type Answer =
  | { data?: FeedEvent[]; meta?: { cursor?: string | number; reset?: boolean; more?: boolean } }
  | Error;
const script = vi.hoisted(() => ({
  answers: [] as unknown[],
  asks: [] as Array<string | undefined>,
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    get: (_url: string, options?: { searchParams?: { since?: string } }) => {
      script.asks.push(options?.searchParams?.since);
      const next = script.answers.shift() as Answer | undefined;
      const call = next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
      return { json: () => call };
    },
  },
}));

const head = (cursor: string | number): Answer => ({
  data: [],
  meta: { cursor, reset: false, more: false },
});
const event = (id: string | number): FeedEvent => ({ id, type: "changed" });
const page = (cursor: string | number, events: FeedEvent[], more = false): Answer => ({
  data: events,
  meta: { cursor, reset: false, more },
});
const reset = (cursor: string | number): Answer => ({
  data: [],
  meta: { cursor, reset: true, more: false },
});

/** Let the pending promise chains run, then move the clock. */
async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  script.answers = [];
  script.asks = [];
  setHidden(false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("following an event feed", () => {
  it("asks the head first, with no cursor, and delivers no events for it", async () => {
    const onEvents = vi.fn();
    script.answers = [{ data: [event("stray")], meta: { cursor: "c1" } }];
    const { result } = renderHook(() => useEventFeed({ url: "feed", onEvents }));
    expect(result.current.settled).toBe(false);
    await tick(0);
    expect(script.asks).toEqual([undefined]);
    expect(onEvents).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      cursor: "c1",
      healthy: true,
      failures: 0,
      settled: true,
    });
  });

  it("takes a numeric cursor, zero included, and sends it back as text", async () => {
    script.answers = [head(0), page(7, [event(7)]), page(7, [])];
    const { result } = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000 }));
    await tick(0);
    expect(result.current).toMatchObject({ cursor: 0, healthy: true });
    await tick(1000);
    expect(script.asks).toEqual([undefined, "0"]);
    expect(result.current.cursor).toBe(7);
    await tick(1000);
    expect(script.asks).toEqual([undefined, "0", "7"]);
  });

  it("asks since the cursor every interval and advances it with each answer", async () => {
    const onEvents = vi.fn();
    script.answers = [head("c1"), page("c2", [event("a")]), page("c3", [])];
    const { result } = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onEvents }));
    await tick(0);
    expect(script.asks).toEqual([undefined]);
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1"]);
    expect(onEvents).toHaveBeenCalledWith([event("a")]);
    expect(result.current.cursor).toBe("c2");
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1", "c2"]);
    expect(onEvents).toHaveBeenCalledTimes(1);
    expect(result.current.cursor).toBe("c3");
  });

  it("asks again at once while the feed says there is more", async () => {
    const onEvents = vi.fn();
    script.answers = [
      head("c1"),
      page("c2", [event("a")], true),
      page("c3", [event("b")], true),
      page("c4", []),
    ];
    renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onEvents }));
    await tick(0);
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1", "c2", "c3"]);
    expect(onEvents).toHaveBeenNthCalledWith(1, [event("a")]);
    expect(onEvents).toHaveBeenNthCalledWith(2, [event("b")]);
  });

  it("calls onReset on a reset, not onEvents, and goes on from the cursor it returned", async () => {
    const onEvents = vi.fn();
    const onReset = vi.fn();
    script.answers = [head("c1"), reset("c9"), page("c10", [])];
    const { result } = renderHook(() =>
      useEventFeed({ url: "feed", intervalMs: 1000, onEvents, onReset }),
    );
    await tick(0);
    await tick(1000);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onEvents).not.toHaveBeenCalled();
    expect(result.current.cursor).toBe("c9");
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1", "c9"]);
  });

  it("keeps following when a handler throws", async () => {
    const onEvents = vi.fn(() => {
      throw new Error("handler fault");
    });
    script.answers = [head("c1"), page("c2", [event("a")]), page("c3", [])];
    const { result } = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onEvents }));
    await tick(0);
    await tick(1000);
    await tick(1000);
    expect(result.current).toMatchObject({ cursor: "c3", healthy: true });
  });

  it("pauses while the page is hidden and asks at once when it shows again", async () => {
    script.answers = [head("c1"), page("c2", []), page("c3", [])];
    renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000 }));
    await tick(0);
    setHidden(true);
    await tick(10000);
    expect(script.asks).toEqual([undefined]);
    setHidden(false);
    await tick(0);
    expect(script.asks).toEqual([undefined, "c1"]);
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1", "c2"]);
  });

  it("does not start asking on a page that is hidden until it shows", async () => {
    setHidden(true);
    script.answers = [head("c1")];
    renderHook(() => useEventFeed({ url: "feed" }));
    await tick(10000);
    expect(script.asks).toEqual([]);
    setHidden(false);
    await tick(0);
    expect(script.asks).toEqual([undefined]);
  });

  it("backs off after failures, turns unhealthy after two in a row, and recovers on an answer", async () => {
    script.answers = [
      head("c1"),
      new Error("down"),
      new Error("down"),
      new Error("down"),
      page("c2", [event("a")]),
    ];
    const onEvents = vi.fn();
    const { result } = renderHook(() =>
      useEventFeed({ url: "feed", intervalMs: 1000, maxBackoffMs: 5000, onEvents }),
    );
    await tick(0);
    expect(result.current.healthy).toBe(true);

    await tick(1000); // first failure: next ask after 2 s
    expect(result.current).toMatchObject({ failures: 1, healthy: true });
    await tick(1999);
    expect(script.asks).toHaveLength(2);
    await tick(1); // second failure: next ask after 4 s
    expect(script.asks).toHaveLength(3);
    expect(result.current).toMatchObject({ failures: 2, healthy: false });
    await tick(3999);
    expect(script.asks).toHaveLength(3);
    await tick(1); // third failure: 8 s, capped at 5 s
    expect(script.asks).toHaveLength(4);
    expect(result.current.failures).toBe(3);
    await tick(4999);
    expect(script.asks).toHaveLength(4);
    await tick(1);
    expect(script.asks).toHaveLength(5);
    expect(onEvents).toHaveBeenCalledWith([event("a")]);
    expect(result.current).toMatchObject({ failures: 0, healthy: true, cursor: "c2" });
  });

  it("is settled but not healthy when the head cannot be read, and keeps asking for the head", async () => {
    script.answers = [new Error("not found"), new Error("not found"), head("c1")];
    const { result } = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000 }));
    await tick(0);
    expect(result.current).toMatchObject({
      settled: true,
      healthy: false,
      cursor: null,
      failures: 1,
    });
    await tick(2000);
    expect(result.current).toMatchObject({ healthy: false, failures: 2 });
    await tick(4000);
    expect(script.asks).toEqual([undefined, undefined, undefined]);
    expect(result.current).toMatchObject({ healthy: true, cursor: "c1" });
  });

  it("counts an answer without a cursor as a failure", async () => {
    script.answers = [{ data: [] }];
    const { result } = renderHook(() => useEventFeed({ url: "feed" }));
    await tick(0);
    expect(result.current).toMatchObject({ healthy: false, failures: 1, cursor: null });
  });

  it("drops the cursor when the key changes and asks the head again", async () => {
    script.answers = [head("c1"), page("c2", []), head("d1")];
    const { result, rerender } = renderHook(
      ({ scope }) => useEventFeed({ url: "feed", intervalMs: 1000, key: scope }),
      { initialProps: { scope: "one.example" } },
    );
    await tick(0);
    await tick(1000);
    expect(result.current.cursor).toBe("c2");

    rerender({ scope: "two.example" });
    expect(result.current).toMatchObject({ cursor: null, healthy: false, settled: false });
    await tick(0);
    expect(script.asks).toEqual([undefined, "c1", undefined]);
    expect(result.current.cursor).toBe("d1");
  });

  it("asks nothing while disabled, and reports settled so a screen is not held back", async () => {
    script.answers = [head("c1")];
    const { result, rerender } = renderHook(
      ({ on }) => useEventFeed({ url: "feed", enabled: on }),
      {
        initialProps: { on: false },
      },
    );
    await tick(10000);
    expect(script.asks).toEqual([]);
    expect(result.current).toMatchObject({ healthy: false, settled: true });
    rerender({ on: true });
    await tick(0);
    expect(script.asks).toEqual([undefined]);
    expect(result.current.healthy).toBe(true);
  });

  it("stops asking when it unmounts", async () => {
    script.answers = [head("c1"), page("c2", []), page("c3", [])];
    const { unmount } = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000 }));
    await tick(0);
    unmount();
    await tick(10000);
    expect(script.asks).toEqual([undefined]);
  });

  it("shares one feed between screens that follow the same address and key", async () => {
    const first = vi.fn();
    const second = vi.fn();
    script.answers = [head("c1"), page("c2", [event("a")]), page("c3", [])];
    renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onEvents: first }));
    await tick(0);
    const late = renderHook(() =>
      useEventFeed({ url: "feed", intervalMs: 1000, onEvents: second }),
    );
    // A screen that joins a known feed is settled at once and adds no ask of its own.
    expect(late.result.current).toMatchObject({ settled: true, healthy: true, cursor: "c1" });
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1"]);
    expect(first).toHaveBeenCalledWith([event("a")]);
    expect(second).toHaveBeenCalledWith([event("a")]);
  });

  it("calls every screen's onReset, and keeps asking while one screen is left", async () => {
    const first = vi.fn();
    const second = vi.fn();
    script.answers = [head("c1"), reset("c9"), page("c10", []), page("c11", [])];
    const one = renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onReset: first }));
    renderHook(() => useEventFeed({ url: "feed", intervalMs: 1000, onReset: second }));
    await tick(0);
    await tick(1000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    one.unmount();
    await tick(1000);
    expect(script.asks).toEqual([undefined, "c1", "c9"]);
  });

  it("keeps a feed apart per key and per address", async () => {
    script.answers = [head("a1"), head("b1"), head("c1")];
    renderHook(() => useEventFeed({ url: "feed", key: "one" }));
    renderHook(() => useEventFeed({ url: "feed", key: "two" }));
    renderHook(() => useEventFeed({ url: "other", key: "one" }));
    await tick(0);
    expect(script.asks).toEqual([undefined, undefined, undefined]);
  });

  it("starts again from the head when the last screen left and a new one arrives", async () => {
    script.answers = [head("c1"), head("c2")];
    renderHook(() => useEventFeed({ url: "feed" })).unmount();
    await tick(0);
    renderHook(() => useEventFeed({ url: "feed" }));
    await tick(0);
    expect(script.asks).toEqual([undefined, undefined]);
  });
});
