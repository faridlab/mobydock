import { describe, expect, it } from "vitest";
import { contract, goal, registerFixtureResources, team } from "@/test/fixtures";
import { buildTree, pathTo, treeParentOf } from "./tree";

registerFixtureResources();

const rows = [
  { id: "a", parent: null },
  { id: "b", parent: "a" },
  { id: "c", parent: "b" },
  { id: "d", parent: "a" },
  { id: "e", parent: "gone" },
];
const parentOf = (r: { parent: string | null }) => r.parent;

describe("tree", () => {
  it("lays rows out depth first under their parents, orphans as roots", () => {
    const t = buildTree(rows, parentOf);
    expect(t.map((n) => `${n.id}${n.depth}`)).toEqual(["a0", "b1", "c2", "d1", "e0"]);
    expect(t.find((n) => n.id === "a")?.children).toBe(2);
  });

  it("does not lose rows caught in a cycle", () => {
    const loop = [
      { id: "x", parent: "y" },
      { id: "y", parent: "x" },
    ];
    expect(
      buildTree(loop, parentOf)
        .map((n) => n.id)
        .sort(),
    ).toEqual(["x", "y"]);
  });

  it("walks from the root to a record", () => {
    expect(pathTo(rows, parentOf, "c")).toEqual(["a", "b", "c"]);
    expect(pathTo(rows, parentOf, "nope")).toEqual([]);
  });

  it("reads a tree from a parent reference into the resource itself, never a chain", () => {
    expect(treeParentOf(team)).toBe("parent_id");
    expect(treeParentOf(goal)).toBe("parent_goal_id");
    // A contract names its previous contract: a chain, not a tree.
    expect(treeParentOf(contract)).toBeUndefined();
  });
});
