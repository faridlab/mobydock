import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor, BulkAction } from "./types";
import { useBulkRun } from "./useBulkRun";

const send = vi.hoisted(() => vi.fn());
vi.mock("./verbCall", async (original) => ({
  ...(await original<typeof import("./verbCall")>()),
  sendVerb: send,
}));
vi.mock("@/lib/offline/OfflineError", () => ({ assertOnline: () => {} }));

const d = { name: "parcel", idField: "id" } as unknown as AnyResourceDescriptor;
const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
const input = { reason: "late", values: { note: "n" } };

beforeEach(() => {
  send.mockReset().mockResolvedValue(null);
});

describe("running a bulk move", () => {
  it("calls the verb once for each row in turn, keeps a refusal and carries on", async () => {
    send.mockImplementation(async (call: { path: string }) => {
      if (call.path === "p/b") throw new Error("Not now");
      return null;
    });
    const move: BulkAction = {
      id: "m",
      label: "M",
      each: { path: (r) => `p/${r.id}`, body: (r, i) => ({ id: r.id, why: i.reason }) },
    };
    const seen: [number, number][] = [];
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.mutateAsync({
        action: move,
        rows,
        skipped: 1,
        input,
        onProgress: (n, of) => seen.push([n, of]),
      });
    });
    expect(outcome).toEqual({ done: 2, skipped: 1, failed: [{ id: "b", said: "Not now" }] });
    expect(send.mock.calls.map((c) => c[0])).toEqual([
      { path: "p/a", method: "post", body: { id: "a", why: "late" } },
      { path: "p/b", method: "post", body: { id: "b", why: "late" } },
      { path: "p/c", method: "post", body: { id: "c", why: "late" } },
    ]);
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("makes one call for a batch move, and rejects with the service's words when it refuses", async () => {
    const move: BulkAction = { id: "m", label: "M", batch: { path: "api/v1/parcels/hold" } };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    await act(async () => {
      await result.current.mutateAsync({ action: move, rows, skipped: 0, input });
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      path: "api/v1/parcels/hold",
      body: { ids: ["a", "b", "c"], reason: "late" },
    });

    send.mockRejectedValueOnce(new Error("Closed for the day"));
    await act(async () => {
      await expect(
        result.current.mutateAsync({ action: move, rows, skipped: 0, input }),
      ).rejects.toThrow("Closed for the day");
    });
  });

  it("runs a move's own function for each row when it has no verb", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const move: BulkAction = { id: "m", label: "M", run };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    await act(async () => {
      await result.current.mutateAsync({ action: move, rows, skipped: 0, input });
    });
    expect(run).toHaveBeenCalledTimes(3);
    expect(send).not.toHaveBeenCalled();
  });

  it("hands the dialog's values and reason to the move's own function with each row", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const move: BulkAction = { id: "m", label: "M", run };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    await act(async () => {
      await result.current.mutateAsync({ action: move, rows, skipped: 0, input });
    });
    expect(run.mock.calls).toEqual(rows.map((row) => [row, input]));
  });

  it("still runs a function that takes only the row", async () => {
    const seen: string[] = [];
    const move: BulkAction = {
      id: "m",
      label: "M",
      run: async (row) => {
        seen.push(String(row.id));
      },
    };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    await act(async () => {
      await result.current.mutateAsync({ action: move, rows, skipped: 0, input });
    });
    expect(seen).toEqual(["a", "b", "c"]);
  });

  it("runs an `all` move once with every row and what was filled in, and makes no call of its own", async () => {
    const all = vi.fn().mockResolvedValue(undefined);
    const move: BulkAction = { id: "print", label: "Print", all };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.mutateAsync({ action: move, rows, skipped: 0, input });
    });
    expect(all).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledWith(rows, input);
    expect(send).not.toHaveBeenCalled();
    expect(outcome).toEqual({ done: 3, skipped: 0, failed: [] });
  });

  it("counts an `all` move's refused rows apart, each with its reason, and the rest as done", async () => {
    const all = vi.fn().mockResolvedValue({ failed: [{ id: "b", said: "Not ready" }] });
    const move: BulkAction = { id: "book", label: "Book", all };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.mutateAsync({ action: move, rows, skipped: 1, input });
    });
    expect(outcome).toEqual({ done: 2, skipped: 1, failed: [{ id: "b", said: "Not ready" }] });
  });

  it("lets an `all` move fail as one, in its own words", async () => {
    const move: BulkAction = {
      id: "print",
      label: "Print",
      all: async () => Promise.reject(new Error("Pop-up blocked")),
    };
    const { result } = renderHook(() => useBulkRun(d), { wrapper: wrap });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ action: move, rows, skipped: 0, input }),
      ).rejects.toThrow("Pop-up blocked");
    });
  });
});
