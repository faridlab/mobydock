import type { Query } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import {
  CACHE_MAX_AGE,
  isPersistable,
  PERSIST_DENYLIST,
  setPersistAllowlist,
  shouldDehydrateQuery,
} from "@/lib/query/persister";
import { queryClient } from "@/lib/query/queryClient";

/** Minimal Query stand-in: shouldDehydrateQuery reads status + queryKey only. */
function fakeQuery(
  status: "success" | "error" | "pending",
  key: readonly unknown[],
  meta?: Record<string, unknown>,
): Query {
  return { state: { status }, queryKey: key, meta } as unknown as Query;
}

describe("shouldDehydrateQuery", () => {
  it("persists settled-successful queries", () => {
    expect(shouldDehydrateQuery(fakeQuery("success", ["order", "list", {}]))).toBe(true);
  });

  it("never persists errored or pending queries", () => {
    expect(shouldDehydrateQuery(fakeQuery("error", ["order", "list", {}]))).toBe(false);
    expect(shouldDehydrateQuery(fakeQuery("pending", ["order", "list", {}]))).toBe(false);
  });

  it("keeps a query out of the device that says it is for memory only", () => {
    expect(
      shouldDehydrateQuery(fakeQuery("success", ["people", "members"], { persist: false })),
    ).toBe(false);
    expect(
      shouldDehydrateQuery(fakeQuery("success", ["people", "members"], { persist: true })),
    ).toBe(true);
    expect(shouldDehydrateQuery(fakeQuery("success", ["people", "members"], {}))).toBe(true);
  });

  it("handles an empty query key without throwing", () => {
    expect(shouldDehydrateQuery(fakeQuery("success", []))).toBe(true);
  });
});

describe("persistence invariants", () => {
  it("gcTime ≥ maxAge — otherwise restored entries are GC'd immediately", () => {
    const gcTime = queryClient.getDefaultOptions().queries?.gcTime;
    expect(typeof gcTime).toBe("number");
    expect(gcTime as number).toBeGreaterThanOrEqual(CACHE_MAX_AGE);
  });

  it("mutations never pause offline (networkMode 'always' lets the guard throw)", () => {
    expect(queryClient.getDefaultOptions().mutations?.networkMode).toBe("always");
  });
});

describe("what may stay on the device", () => {
  afterEach(() => {
    setPersistAllowlist(null);
    PERSIST_DENYLIST.clear();
  });

  it("keeps every root by default", () => {
    expect(isPersistable("order")).toBe(true);
    expect(isPersistable("anything-added-later")).toBe(true);
  });

  it("keeps out the denylisted roots", () => {
    PERSIST_DENYLIST.add("payment");
    expect(isPersistable("payment")).toBe(false);
    expect(isPersistable("order")).toBe(true);
    expect(shouldDehydrateQuery(fakeQuery("success", ["payment", "list", {}]))).toBe(false);
  });

  it("keeps only the allowlisted roots once the product names them, so a new resource keeps nothing", () => {
    setPersistAllowlist(["product", "category"]);
    expect(isPersistable("product")).toBe(true);
    expect(isPersistable("order")).toBe(false);
    expect(isPersistable("anything-added-later")).toBe(false);
    expect(shouldDehydrateQuery(fakeQuery("success", ["product", "list", {}]))).toBe(true);
    expect(shouldDehydrateQuery(fakeQuery("success", ["order", "list", {}]))).toBe(false);
    expect(shouldDehydrateQuery(fakeQuery("success", []))).toBe(false);
  });

  it("lets the denylist win over the allowlist, and null lifts the limit", () => {
    setPersistAllowlist(["product"]);
    PERSIST_DENYLIST.add("product");
    expect(isPersistable("product")).toBe(false);

    PERSIST_DENYLIST.clear();
    setPersistAllowlist(null);
    expect(isPersistable("order")).toBe(true);
  });
});
