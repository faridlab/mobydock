import { describe, expect, it } from "vitest";
import {
  addChild,
  addGroup,
  addItem,
  canAddChild,
  canAddGroup,
  canAddItem,
  findItem,
  moveBy,
  moveTargets,
  moveTo,
  type OutlineNode,
  removeItem,
  reorderLevel,
  updateItem,
} from "./outline";

interface Entry extends OutlineNode<Entry> {
  id: string;
  text?: string;
}

const leaf = (id: string): Entry => ({ id, text: id });
const group = (id: string, ...kids: string[]): Entry => ({
  id,
  text: id,
  children: kids.map(leaf),
});
const ids = (list: readonly Entry[]) => list.map((i) => i.id);
const kids = (list: readonly Entry[], id: string) =>
  ids(list.find((i) => i.id === id)?.children ?? []);

/** Two columns and one loose link. */
const sample = (): Entry[] => [group("g1", "a", "b", "c"), group("g2", "d"), leaf("x")];

describe("limits", () => {
  it("refuses a top-level add at maxItems and returns the same list", () => {
    const list = sample();
    expect(canAddItem(list, { maxItems: 3 })).toBe(false);
    expect(addItem(list, leaf("n"), { maxItems: 3 })).toBe(list);
    expect(ids(addItem(list, leaf("n"), { maxItems: 4 }))).toEqual(["g1", "g2", "x", "n"]);
  });

  it("counts groups against maxGroups apart from loose items", () => {
    const list = sample();
    expect(canAddGroup(list, { maxGroups: 2 })).toBe(false);
    expect(addGroup(list, leaf("n"), { maxGroups: 2 })).toBe(list);
    expect(canAddItem(list, { maxGroups: 2 })).toBe(true);
    const next = addGroup(list, leaf("n"), { maxGroups: 3 });
    expect(next.at(-1)?.children).toEqual([]);
  });

  it("refuses a child add at maxChildren and into a plain item", () => {
    const list = sample();
    expect(canAddChild(list, "g1", { maxChildren: 3 })).toBe(false);
    expect(addChild(list, "g1", leaf("n"), { maxChildren: 3 })).toBe(list);
    expect(addChild(list, "x", leaf("n"))).toBe(list);
    expect(kids(addChild(list, "g2", leaf("n"), { maxChildren: 3 }), "g2")).toEqual(["d", "n"]);
  });

  it("makes no group and takes no child when children are not allowed", () => {
    const list = [leaf("a"), leaf("b")];
    expect(canAddGroup(list, { allowChildren: false })).toBe(false);
    expect(addGroup(list, leaf("n"), { allowChildren: false })).toBe(list);
    expect(moveTargets([group("g", "k"), leaf("z")], "z", { allowChildren: false })).toEqual([]);
  });

  it("never gives a new child a children list of its own", () => {
    const next = addChild(sample(), "g1", group("n", "deep"));
    expect(findItem(next, "n")?.item.children).toBeUndefined();
  });
});

describe("add, remove and update", () => {
  it("removes a child, and a group with its children", () => {
    expect(kids(removeItem(sample(), "b"), "g1")).toEqual(["a", "c"]);
    const gone = removeItem(sample(), "g1");
    expect(ids(gone)).toEqual(["g2", "x"]);
    expect(findItem(gone, "a")).toBeNull();
  });

  it("leaves the list alone for an id that is not there", () => {
    const list = sample();
    expect(removeItem(list, "nope")).toBe(list);
  });

  it("updates a top item and a child, keeping the rest", () => {
    const list = sample();
    const top = updateItem(list, "x", { text: "X!" });
    expect(top[2]?.text).toBe("X!");
    expect(top[0]).toBe(list[0]);
    const child = updateItem(list, "b", (c) => ({ ...c, text: "B!" }));
    expect(findItem(child, "b")?.item.text).toBe("B!");
    expect(child[1]).toBe(list[1]);
  });
});

describe("reordering inside a level", () => {
  it("moves a top item up and down, and stops at the ends", () => {
    const list = sample();
    expect(ids(moveBy(list, "x", -1))).toEqual(["g1", "x", "g2"]);
    expect(ids(moveBy(list, "g1", 1))).toEqual(["g2", "g1", "x"]);
    expect(moveBy(list, "g1", -1)).toBe(list);
    expect(moveBy(list, "x", 1)).toBe(list);
  });

  it("moves a child within its group only", () => {
    const list = sample();
    const next = moveBy(list, "c", -2);
    expect(kids(next, "g1")).toEqual(["c", "a", "b"]);
    expect(kids(next, "g2")).toEqual(["d"]);
    expect(moveBy(list, "a", -1)).toBe(list);
  });

  it("applies a full id order to one level and refuses a partial or repeated one", () => {
    const list = sample();
    expect(ids(reorderLevel(list, null, ["x", "g2", "g1"]))).toEqual(["x", "g2", "g1"]);
    expect(kids(reorderLevel(list, "g1", ["b", "c", "a"]), "g1")).toEqual(["b", "c", "a"]);
    expect(reorderLevel(list, null, ["x", "g2"])).toBe(list);
    expect(reorderLevel(list, null, ["x", "x", "g1"])).toBe(list);
    expect(reorderLevel(list, null, ["g1", "g2", "x"])).toBe(list);
    expect(reorderLevel(list, "g1", ["a", "b", "zzz"])).toBe(list);
  });
});

describe("moving between groups", () => {
  it("moves a child to another group, at the end or at a place", () => {
    const list = sample();
    expect(kids(moveTo(list, "b", { parentId: "g2" }), "g2")).toEqual(["d", "b"]);
    expect(kids(moveTo(list, "b", { parentId: "g2", index: 0 }), "g1")).toEqual(["a", "c"]);
    expect(kids(moveTo(list, "b", { parentId: "g2", index: 0 }), "g2")).toEqual(["b", "d"]);
  });

  it("moves a child out to the top level, and a loose item into a group", () => {
    const list = sample();
    expect(ids(moveTo(list, "a", { parentId: null }))).toEqual(["g1", "g2", "x", "a"]);
    const into = moveTo(list, "x", { parentId: "g2" });
    expect(ids(into)).toEqual(["g1", "g2"]);
    expect(kids(into, "g2")).toEqual(["d", "x"]);
  });

  it("refuses a move into a full group or a full top level", () => {
    const list = sample();
    expect(moveTo(list, "d", { parentId: "g1" }, { maxChildren: 3 })).toBe(list);
    expect(moveTo(list, "a", { parentId: null }, { maxItems: 3 })).toBe(list);
  });

  it("keeps two levels: a group that holds children cannot go into another group", () => {
    const list = sample();
    expect(moveTo(list, "g1", { parentId: "g2" })).toBe(list);
  });

  it("refuses a move to where the item already is, or into itself", () => {
    const list = sample();
    expect(moveTo(list, "a", { parentId: "g1" })).toBe(list);
    expect(moveTo(list, "x", { parentId: null })).toBe(list);
    expect(moveTo(list, "g2", { parentId: "g2" })).toBe(list);
  });

  it("lists the places a child may go, leaving out full ones", () => {
    const list = sample();
    expect(moveTargets(list, "a")).toEqual([{ parentId: null }, { parentId: "g2" }]);
    expect(moveTargets(list, "a", { maxChildren: 1 })).toEqual([{ parentId: null }]);
    expect(moveTargets(list, "g1")).toEqual([]);
  });
});
