import { describe, expect, it } from "vitest";
import {
  defaultColumnPriority,
  estimateColumnWidth,
  type FitColumn,
  fitColumns,
  MIN_COLUMN_WIDTH,
  priorityOf,
} from "./columnFit";

/** A list's columns as the table hands them to the fit: the tick box, the name, five data columns, the pinned pair. */
const COLUMNS: FitColumn[] = [
  { id: "__select", width: 40, priority: 3, keep: true },
  { id: "name", width: 210, priority: 1, keep: true },
  { id: "price", width: 128, priority: 1 },
  { id: "stock", width: 96, priority: 1 },
  { id: "sold", width: 96, priority: 2 },
  { id: "status", width: 112, priority: 1 },
  { id: "updated", width: 116, priority: 3 },
  { id: "__next", width: 170, priority: 3, keep: true },
  { id: "__actions", width: 52, priority: 3, keep: true },
];
const shownWidth = (hidden: string[]) =>
  COLUMNS.filter((c) => !hidden.includes(c.id)).reduce((sum, c) => sum + c.width, 0);

describe("fitting the columns to the room", () => {
  it("hides nothing when everything fits, or before the room is measured", () => {
    expect(fitColumns(COLUMNS, 2000)).toEqual([]);
    expect(fitColumns(COLUMNS, 0)).toEqual([]);
  });

  it("hides the lowest priority first, and among equals the rightmost", () => {
    // 1020 in all: the date (3) goes, then sales (2), then status before stock before price (all 1).
    expect(fitColumns(COLUMNS, 1000)).toEqual(["updated"]);
    expect(fitColumns(COLUMNS, 850)).toEqual(["updated", "sold"]);
    expect(fitColumns(COLUMNS, 650)).toEqual(["updated", "sold", "status", "stock"]);
  });

  it("never hides a kept column, so what is left of a very narrow list is the name and the actions", () => {
    const hidden = fitColumns(COLUMNS, 200);
    expect(hidden).not.toContain("name");
    expect(hidden).not.toContain("__next");
    expect(hidden).not.toContain("__actions");
    expect(hidden).toHaveLength(5);
  });

  it("leaves the shown columns within the room at every width, so none slides under the pinned ones", () => {
    const kept = shownWidth(COLUMNS.filter((c) => !c.keep).map((c) => c.id));
    for (let width = 300; width <= 1400; width += 7) {
      const hidden = fitColumns(COLUMNS, width);
      // Within the room, or down to the kept columns alone.
      expect(shownWidth(hidden) <= width || shownWidth(hidden) === kept).toBe(true);
    }
  });

  it("hides one more for each time the table measured itself still too wide", () => {
    expect(fitColumns(COLUMNS, 1000, 1)).toEqual(["updated", "sold"]);
    expect(fitColumns(COLUMNS, 1000, 2)).toEqual(["updated", "sold", "status"]);
  });
});

describe("a column's priority and width", () => {
  it("keeps the status and money longest and lets dates, long text and raw keys go first", () => {
    expect(defaultColumnPriority({ status: true })).toBe(1);
    expect(defaultColumnPriority({ money: true, kind: "number" })).toBe(1);
    expect(defaultColumnPriority({ kind: "enum" })).toBe(2);
    expect(defaultColumnPriority({ reference: true, field: "maker_id" })).toBe(2);
    expect(defaultColumnPriority({ kind: "date" })).toBe(3);
    expect(defaultColumnPriority({ kind: "text" })).toBe(3);
    expect(defaultColumnPriority({ kind: "string", field: "batch_id" })).toBe(3);
  });

  it("is never narrower than 96px, and as wide as its header on two lines needs", () => {
    expect(estimateColumnWidth({ kind: "boolean", header: "On" })).toBe(MIN_COLUMN_WIDTH);
    const long = estimateColumnWidth({
      kind: "number",
      header: "Sold in the last thirty days of trading",
    });
    expect(long).toBeGreaterThan(MIN_COLUMN_WIDTH);
  });

  it("reads a resource's priority by column id, and a nested column by its bare id too", () => {
    expect(priorityOf({ status: 1 }, "status")).toBe(1);
    expect(priorityOf({ price: 1 }, "nested:price")).toBe(1);
    expect(priorityOf({ "nested:price": 2 }, "nested:price")).toBe(2);
    expect(priorityOf(undefined, "status")).toBeUndefined();
  });
});
