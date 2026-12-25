import { describe, expect, it } from "vitest";
import { moved, removed, replaced } from "./lists";

describe("moved", () => {
  it("swaps an item with its neighbour and leaves the original list alone", () => {
    const list = ["a", "b", "c"];

    expect(moved(list, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moved(list, 1, 1)).toEqual(["a", "c", "b"]);
    expect(list).toEqual(["a", "b", "c"]);
  });

  it("keeps the list when the item is already at that end or is not there", () => {
    const list = ["a", "b"];

    expect(moved(list, 0, -1)).toBe(list);
    expect(moved(list, 1, 1)).toBe(list);
    expect(moved(list, 5, -1)).toBe(list);
  });
});

describe("replaced and removed", () => {
  it("changes or drops one item", () => {
    expect(replaced([1, 2, 3], 1, 9)).toEqual([1, 9, 3]);
    expect(removed([1, 2, 3], 0)).toEqual([2, 3]);
  });
});
