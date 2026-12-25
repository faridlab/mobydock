import { describe, expect, it } from "vitest";
import { floorTo100, type Thing, thingColumns, thingGroups } from "@/test/bulkFixture";
import {
  applyChanges,
  type BulkRow,
  bulkCellKey,
  changedColumns,
  changesFor,
  countChangedCells,
  countChangedRows,
  flattenRows,
  isEditable,
  percentShown,
  planQuickFill,
  shownValue,
} from "./bulkEdit";

const rows = () => flattenRows(thingGroups());
const byId = (id: string): BulkRow<Thing> => rows().find((r) => r.id === id) as BulkRow<Thing>;
const col = (key: string) =>
  thingColumns.find((c) => c.key === key) as (typeof thingColumns)[number];

describe("bulkEdit rules", () => {
  it("keys a cell as <row id>.<column key>", () => {
    expect(bulkCellKey("Beta 2", "target")).toBe("Beta 2.target");
  });

  it("lays changes into the right rows and leaves untouched rows and groups as they were", () => {
    const before = thingGroups();
    const after = applyChanges(before, [{ rowId: "Beta 2", column: "qty", value: 7 }]);
    expect(flattenRows(after).find((r) => r.id === "Beta 2")?.values.qty).toBe(7);
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
    expect(after[1]?.rows[0]).toBe(before[1]?.rows[0]);
  });

  it("shows a percent view column as the percent its partner works out to, and nothing without a reference", () => {
    // 450000 → 399000 is 11.33% off, rounded to a whole percent by the caller's rule.
    expect(percentShown(col("off"), thingColumns, byId("Alpha"))).toBe(11);
    expect(percentShown(col("off"), thingColumns, byId("Beta 2"))).toBeNull(); // no value yet
    expect(percentShown(col("off"), thingColumns, byId("Gamma"))).toBeNull(); // no reference
    expect(shownValue(col("qty"), thingColumns, byId("Alpha"))).toBe(20);
  });

  it("turns a typed percent into a value of the partner column through the caller's rounding", () => {
    // 15% off 1,299,950 is 1,104,957.5, rounded down to a hundred by the fixture's rule.
    const changes = changesFor(col("off"), thingColumns, byId("Beta 1"), 15);
    expect(changes).toEqual([{ rowId: "Beta 1", column: "target", value: 1104900 }]);
    expect(floorTo100(1104957.5)).toBe(1104900);
  });

  it("clears the partner when the percent is cleared, and changes nothing for a row with no reference", () => {
    expect(changesFor(col("off"), thingColumns, byId("Alpha"), null)).toEqual([
      { rowId: "Alpha", column: "target", value: null },
    ]);
    expect(changesFor(col("off"), thingColumns, byId("Gamma"), 10)).toEqual([]);
  });

  it("counts a cell that differs from what was saved, never a view column, and never a row with no baseline", () => {
    const groups = applyChanges(thingGroups(), [
      { rowId: "Alpha", column: "target", value: 350000 },
      { rowId: "Alpha", column: "qty", value: 5 },
      { rowId: "Beta 1", column: "note", value: "hi" },
    ]);
    expect(countChangedCells(groups, thingColumns)).toBe(3);
    expect(countChangedRows(groups, thingColumns)).toBe(2);
    expect(changedColumns(flattenRows(groups)[0] as BulkRow<Thing>, thingColumns)).toEqual([
      "target",
      "qty",
    ]);
    const noBaseline = flattenRows(groups).map((r) => ({ ...r, saved: undefined }));
    expect(noBaseline.every((r) => changedColumns(r, thingColumns).length === 0)).toBe(true);
  });

  it("does not count a cleared cell as a change when it was empty before", () => {
    const groups = applyChanges(thingGroups(), [{ rowId: "Gamma", column: "qty", value: null }]);
    expect(countChangedCells(groups, thingColumns)).toBe(0);
  });

  it("knows which cells a person may type into", () => {
    expect(isEditable(col("label"), byId("Alpha"))).toBe(false); // no kind: read-only
    expect(isEditable(col("qty"), byId("Alpha"))).toBe(true);
    expect(isEditable(col("qty"), { ...byId("Alpha"), readOnly: true })).toBe(false);
    expect(isEditable(col("qty"), { ...byId("Alpha"), readOnly: ["qty"] })).toBe(false);
    expect(isEditable(col("target"), { ...byId("Alpha"), readOnly: ["qty"] })).toBe(true);
    expect(isEditable({ ...col("qty"), readOnly: () => true }, byId("Alpha"))).toBe(false);
  });
});

describe("planQuickFill", () => {
  it("puts a plain value into every target row", () => {
    const plan = planQuickFill(thingColumns, rows(), { qty: 9 });
    expect(plan.changes).toHaveLength(4);
    expect(plan.rows).toBe(4);
    expect(plan.skipped).toBe(0);
  });

  it("fills a percent through the rule's rounding, and skips (and counts) a row with no reference", () => {
    const plan = planQuickFill(thingColumns, rows(), { off: 20 });
    const value = (id: string) => plan.changes.find((c) => c.rowId === id)?.value;
    expect(value("Alpha")).toBe(360000);
    // 20% off 1,299,950 is 1,039,960: rounded down to a hundred.
    expect(value("Beta 1")).toBe(1039900);
    expect(value("Beta 2")).toBe(1300000);
    expect(value("Gamma")).toBeUndefined();
    expect(plan.rows).toBe(3);
    expect(plan.skipped).toBe(1);
  });

  it("leaves a cell the row cannot edit alone", () => {
    const locked = rows().map((r) => (r.id === "Alpha" ? { ...r, readOnly: ["qty"] } : r));
    const plan = planQuickFill(thingColumns, locked, { qty: 3 });
    expect(plan.changes.map((c) => c.rowId)).not.toContain("Alpha");
  });

  it("lets a later column win over an earlier one that writes the same cell", () => {
    const plan = planQuickFill(thingColumns, [byId("Alpha")], { target: 100000, off: 10 });
    const last = plan.changes.filter((c) => c.column === "target").at(-1);
    expect(last?.value).toBe(405000);
  });

  it("ignores empty fields", () => {
    expect(planQuickFill(thingColumns, rows(), { qty: null, note: "" }).changes).toEqual([]);
  });
});
