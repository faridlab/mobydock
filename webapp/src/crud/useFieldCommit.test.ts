import { describe, expect, it } from "vitest";
import { fieldErrorsByField, patchCachedRecord } from "./useFieldCommit";

describe("patchCachedRecord", () => {
  it("patches the record in a page of a list and leaves the rest as they were", () => {
    const other = { id: "b", name: "B" };
    const page = { data: [{ id: "a", name: "A" }, other], meta: { total: 2 } };
    const next = patchCachedRecord(page, "a", { name: "A2" });
    expect(next.data[0]).toEqual({ id: "a", name: "A2" });
    expect(next.data[1]).toBe(other);
    expect(next.meta).toBe(page.meta);
    expect(page.data[0].name, "the cached data was mutated").toBe("A");
  });

  it("patches a record read on its own", () => {
    expect(patchCachedRecord({ id: "a", price: 1 }, "a", { price: 2 })).toEqual({
      id: "a",
      price: 2,
    });
  });

  it("returns data without the record unchanged", () => {
    const page = { data: [{ id: "b" }] };
    expect(patchCachedRecord(page, "a", { x: 1 })).toBe(page);
    expect(patchCachedRecord(undefined, "a", { x: 1 })).toBeUndefined();
  });
});

describe("fieldErrorsByField", () => {
  it("keys the service's words by the field names the screens use", () => {
    expect(fieldErrorsByField({ priceAmount: "Too low", name: "Taken" })).toEqual({
      price_amount: "Too low",
      name: "Taken",
    });
  });
});
