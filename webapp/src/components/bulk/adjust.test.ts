import { describe, expect, it } from "vitest";
import {
  type AdjustField,
  type AdjustTarget,
  adjusted,
  adjustmentReady,
  BulkRefusedError,
  changesOf,
  planAdjust,
} from "./adjust";

const price: AdjustField = {
  key: "price",
  label: "Price",
  format: (n) => `$${n}`,
  bounds: { min: 0 },
};
const count: AdjustField = {
  key: "count",
  label: "Count",
  format: String,
  bounds: { min: 0, max: 1000 },
};

const targets: AdjustTarget[] = [
  { id: "a", title: "A", values: { price: 1000, count: 10 } },
  { id: "b", title: "B", values: { price: 250, count: 0 } },
  { id: "c", title: "C", values: { price: null, count: undefined } },
];

describe("adjustmentReady", () => {
  it("wants a number that is not negative", () => {
    expect(adjustmentReady({ mode: "set", value: 0 })).toBe(true);
    expect(adjustmentReady({ mode: "lower", value: 500 })).toBe(true);
    expect(adjustmentReady({ mode: "set", value: -500 })).toBe(false);
    expect(adjustmentReady({ mode: "raisePercent", value: Number.NaN })).toBe(false);
    expect(adjustmentReady({ mode: "set", value: null })).toBe(false);
    expect(adjustmentReady(undefined)).toBe(false);
  });
});

describe("adjusted", () => {
  it("sets a figure whatever it was, even where there was none", () => {
    expect(adjusted(null, { mode: "set", value: 5 })).toEqual({ after: 5, limited: false });
    expect(adjusted(900, { mode: "set", value: 0 })).toEqual({ after: 0, limited: false });
  });

  it("raises and lowers by an amount", () => {
    expect(adjusted(1000, { mode: "raise", value: 150 })?.after).toBe(1150);
    expect(adjusted(1000, { mode: "lower", value: 150 })?.after).toBe(850);
  });

  it("raises and lowers by a percent, rounded to the field's places", () => {
    expect(adjusted(1000, { mode: "raisePercent", value: 10 })?.after).toBe(1100);
    expect(adjusted(250, { mode: "lowerPercent", value: 10 })?.after).toBe(225);
    expect(adjusted(333, { mode: "raisePercent", value: 10 })?.after).toBe(366); // 366.3
    expect(adjusted(333, { mode: "raisePercent", value: 10 }, {}, 1)?.after).toBe(366.3);
  });

  it("has no result for a relative move without a figure to start from", () => {
    expect(adjusted(null, { mode: "raise", value: 5 })).toBeNull();
    expect(adjusted(undefined, { mode: "lowerPercent", value: 5 })).toBeNull();
  });

  it("has no result until a value is typed", () => {
    expect(adjusted(5, { mode: "set", value: null })).toBeNull();
    expect(adjusted(5, { mode: "set", value: Number.NaN })).toBeNull();
  });

  it("never lowers a figure below zero when the field sets no lower limit", () => {
    expect(adjusted(100, { mode: "lower", value: 500 })).toEqual({ after: 0, limited: true });
    expect(adjusted(100, { mode: "lowerPercent", value: 150 })).toEqual({
      after: 0,
      limited: true,
    });
    expect(adjusted(100, { mode: "lowerPercent", value: 100 })).toEqual({
      after: 0,
      limited: false,
    });
    expect(adjusted(100, { mode: "lower", value: 500 }, { min: -50 })).toEqual({
      after: -50,
      limited: true,
    });
  });

  it("holds the result within its limits and says it did", () => {
    expect(adjusted(100, { mode: "lower", value: 500 }, { min: 0 })).toEqual({
      after: 0,
      limited: true,
    });
    expect(adjusted(900, { mode: "raise", value: 500 }, { max: 1000 })).toEqual({
      after: 1000,
      limited: true,
    });
  });
});

describe("planAdjust", () => {
  it("lists each target's figure before and after, only for the fields adjusted", () => {
    const plan = planAdjust(targets, [price, count], {
      price: { mode: "raisePercent", value: 10 },
    });
    expect(plan.map((r) => r.cells.map((c) => [c.key, c.before, c.after, c.changed]))).toEqual([
      [["price", 1000, 1100, true]],
      [["price", 250, 275, true]],
      [["price", null, null, false]],
    ]);
  });

  it("leaves a field that is unavailable out whatever was chosen", () => {
    const plan = planAdjust(targets, [price, { ...count, unavailable: "No access" }], {
      price: { mode: "set", value: 1 },
      count: { mode: "set", value: 3 },
    });
    expect(plan[0]?.cells.map((c) => c.key)).toEqual(["price"]);
  });

  it("leaves a locked figure alone and says why", () => {
    const plan = planAdjust(
      [{ id: "a", title: "A", values: { count: 10 }, locked: { count: "In several places." } }],
      [count],
      { count: { mode: "set", value: 3 } },
    );
    expect(plan[0]?.cells[0]).toMatchObject({
      key: "count",
      changed: false,
      locked: "In several places.",
    });
    expect(changesOf(plan, new Set(["a"]))).toEqual([]);
  });

  it("does not count a target whose figure stays the same as changed", () => {
    const plan = planAdjust(targets, [count], { count: { mode: "set", value: 0 } });
    expect(plan.map((r) => r.changed)).toEqual([true, false, true]);
  });
});

describe("changesOf", () => {
  it("sends only the included targets that change, with only the cells that change", () => {
    const plan = planAdjust(targets, [price, count], {
      price: { mode: "set", value: 250 },
      count: { mode: "raise", value: 5 },
    });
    expect(changesOf(plan, new Set(["a", "b", "c"]))).toEqual([
      { id: "a", values: { price: 250, count: 15 } },
      { id: "b", values: { count: 5 } },
      { id: "c", values: { price: 250 } },
    ]);
    expect(changesOf(plan, new Set(["b"]))).toEqual([{ id: "b", values: { count: 5 } }]);
  });
});

describe("BulkRefusedError", () => {
  it("carries the refused rows and reads as their words", () => {
    const err = new BulkRefusedError([
      { id: "a", field: "price", said: "Too high" },
      { id: "b", said: "Gone" },
    ]);
    expect(err.rows).toHaveLength(2);
    expect(err.message).toBe("Too high; Gone");
  });
});
