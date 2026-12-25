import { describe, expect, it } from "vitest";
import { byPlace, planReorder, slotsOf, undoOf, withPlaces } from "./reorder";

const rows = [
  { id: "a", position: 0 },
  { id: "b", position: 1 },
  { id: "c", position: 2 },
  { id: "d", position: 3 },
];

describe("putting records in order", () => {
  it("reads records lowest place first, the placeless last, ties as they came", () => {
    const mixed = [
      { id: "x", position: null },
      { id: "b", position: 2 },
      { id: "a", position: 1 },
      { id: "c", position: 2 },
    ];
    expect(byPlace(mixed, "position").map((r) => r.id)).toEqual(["a", "b", "c", "x"]);
  });

  it("reuses the records' own numbers when each is distinct, and numbers afresh when two share one", () => {
    expect(slotsOf([10, 30, 20])).toEqual([10, 20, 30]);
    expect(slotsOf([0, 0, 0])).toEqual([0, 1, 2]);
    expect(slotsOf([1, null, 2])).toEqual([0, 1, 2]);
  });

  it("writes only the records whose place changes", () => {
    // d moves up past c: a and b stay where they are.
    const changes = planReorder(rows, ["a", "b", "d", "c"], "position");
    expect(changes).toEqual([
      { id: "d", from: 3, to: 2 },
      { id: "c", from: 2, to: 3 },
    ]);
  });

  it("moves one to the front with one write per record it passes", () => {
    const changes = planReorder(rows, ["c", "a", "b", "d"], "position");
    expect(changes.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(changes.find((c) => c.id === "c")).toEqual({ id: "c", from: 2, to: 0 });
  });

  it("writes nothing for a drop that leaves the order as it was", () => {
    expect(planReorder(rows, ["a", "b", "c", "d"], "position")).toEqual([]);
  });

  it("keeps a list's own gaps: numbers 10, 20, 30 stay the numbers used", () => {
    const gapped = [
      { id: "a", position: 10 },
      { id: "b", position: 20 },
      { id: "c", position: 30 },
    ];
    expect(planReorder(gapped, ["b", "a", "c"], "position")).toEqual([
      { id: "b", from: 20, to: 10 },
      { id: "a", from: 10, to: 20 },
    ]);
  });

  it("numbers a list whose places all read 0 afresh, so its order becomes real", () => {
    const flat = [
      { id: "a", position: 0 },
      { id: "b", position: 0 },
      { id: "c", position: 0 },
    ];
    expect(planReorder(flat, ["c", "a", "b"], "position")).toEqual([
      { id: "a", from: 0, to: 1 },
      { id: "b", from: 0, to: 2 },
    ]);
  });

  it("applies the changes to the rows and undoes them", () => {
    const changes = planReorder(rows, ["b", "a", "c", "d"], "position");
    const after = withPlaces(rows, changes, "position");
    expect(byPlace(after, "position").map((r) => r.id)).toEqual(["b", "a", "c", "d"]);
    // Rows that did not move are the same objects.
    expect(after[2]).toBe(rows[2]);
    const back = withPlaces(after, undoOf(changes), "position");
    expect(back.map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });
});
