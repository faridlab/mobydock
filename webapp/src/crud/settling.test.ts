import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { landed, patchRow, SETTLE_DELAY_MS, SETTLE_DELAYS_MS, settleRow } from "./settling";

const KEY = ["resource", "widgets"] as const;

const page = () => ({
  data: [
    { id: "w1", status: "processing", number: "W-1" },
    { id: "w2", status: "processing", number: "W-2" },
  ],
  meta: { current_page: 1, last_page: 1, total: 2 },
});

describe("patching a row of a list payload", () => {
  it("changes only the named row's fields and leaves the rest of the payload", () => {
    const patched = patchRow(page(), "w1", { status: "paid" });

    expect(patched.data[0]).toEqual({ id: "w1", status: "paid", number: "W-1" });
    expect(patched.data[1].status).toBe("processing");
    expect(patched.meta).toEqual({ current_page: 1, last_page: 1, total: 2 });
  });

  it("returns what it was given when the row is not there or the payload is not a list", () => {
    const original = page();

    expect(patchRow(original, "missing", { status: "paid" })).toBe(original);
    expect(patchRow(undefined, "w1", { status: "paid" })).toBeUndefined();
    expect(patchRow({ other: 1 }, "w1", { status: "paid" })).toEqual({ other: 1 });
  });
});

describe("settling a row the server finishes later", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const PAGE_KEY = [...KEY, "page[number]=1"];

  /** A client whose reads answer from `server()`, the way a refetch replaces the cached list. */
  function cached(server: () => ReturnType<typeof page>) {
    const client = new QueryClient();
    client.setQueryData(PAGE_KEY, page());
    client.setQueryData(["other"], page());
    const invalidate = vi.spyOn(client, "invalidateQueries").mockImplementation(async () => {
      client.setQueryData(PAGE_KEY, server());
    });
    return { client, invalidate };
  }

  const rows = (client: QueryClient, key: readonly unknown[]) =>
    (client.getQueryData(key) as ReturnType<typeof page>).data;

  /** A server that still says `processing` until `after` reads have been made. */
  function lagging(after: number, paid = { status: "paid", paid_at: "2026-11-12T03:00:00Z" }) {
    let reads = 0;
    return () => {
      reads += 1;
      const list = page();
      if (reads > after) list.data[0] = { ...list.data[0], ...paid };
      return list;
    };
  }

  it("shows the implied state at once, in every cached page of that resource only", () => {
    const { client } = cached(page);

    settleRow(client, KEY, "w1", { status: "paid" });

    expect(rows(client, PAGE_KEY)[0].status).toBe("paid");
    expect(rows(client, PAGE_KEY)[1].status).toBe("processing");
    expect(rows(client, ["other"])[0].status).toBe("processing");
  });

  it("does not read the list straight away, which would bring back the old state", () => {
    const { client, invalidate } = cached(page);

    settleRow(client, KEY, "w1", { status: "paid" });
    vi.advanceTimersByTime(SETTLE_DELAY_MS - 1);

    expect(invalidate).not.toHaveBeenCalled();
  });

  it("reads the list again after the delay, and stops once the server agrees", async () => {
    const { client, invalidate } = cached(lagging(0));

    settleRow(client, KEY, "w1", { status: "paid" });
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: KEY });
    expect(rows(client, PAGE_KEY)[0].status).toBe("paid");
  });

  it("keeps the implied state while the server is still behind, and reads again until it catches up", async () => {
    // The listener lands only after the third read: a slow queue.
    const { client, invalidate } = cached(lagging(2));

    settleRow(client, KEY, "w1", { status: "paid", paid_at: "now" });

    await vi.advanceTimersByTimeAsync(SETTLE_DELAYS_MS[0]);
    expect(invalidate).toHaveBeenCalledTimes(1);
    // The read brought back `processing`; the screen still shows what the command implies.
    expect(rows(client, PAGE_KEY)[0].status).toBe("paid");

    await vi.advanceTimersByTimeAsync(SETTLE_DELAYS_MS[1]);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(rows(client, PAGE_KEY)[0].status).toBe("paid");

    await vi.advanceTimersByTimeAsync(SETTLE_DELAYS_MS[2]);
    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(rows(client, PAGE_KEY)[0]).toHaveProperty("paid_at", "2026-11-12T03:00:00Z");

    await vi.advanceTimersByTimeAsync(60_000);
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it("gives up after its last read and lets the server's state stand", async () => {
    // The server never agrees (the payout really did not settle).
    const { client, invalidate } = cached(page);

    settleRow(client, KEY, "w1", { status: "paid" });
    await vi.advanceTimersByTimeAsync(SETTLE_DELAYS_MS.reduce((a, b) => a + b, 0));

    expect(invalidate).toHaveBeenCalledTimes(SETTLE_DELAYS_MS.length);
    expect(rows(client, PAGE_KEY)[0].status).toBe("processing");
  });

  it("can be cancelled before a read is made", async () => {
    const { client, invalidate } = cached(lagging(5));

    const cancel = settleRow(client, KEY, "w1", { status: "paid" }, [500, 500]);
    cancel();
    await vi.advanceTimersByTimeAsync(5000);

    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("whether a row has what a command implied", () => {
  it("compares the state when the patch names one, else every field", () => {
    expect(landed({ status: "paid", paid_at: "x" }, { status: "paid", paid_at: "y" })).toBe(true);
    expect(landed({ status: "processing" }, { status: "paid" })).toBe(false);
    expect(landed({ a: 1, b: 2 }, { a: 1 })).toBe(true);
    expect(landed({ a: 1 }, { a: 2 })).toBe(false);
  });
});
