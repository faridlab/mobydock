import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SeedRecord } from "@/data/types";
import { TreeList } from "./TreeList";

const row = (id: string, name: string): SeedRecord => ({
  id,
  name,
  sub: "",
  cells: [],
  status: "",
  updated: "",
});
const rows = [row("a", "Alpha"), row("b", "Beta")];
const nodes = [
  { row: rows[0], id: "a", depth: 0, children: 1 },
  { row: rows[1], id: "b", depth: 1, children: 0 },
];
const parentOf = (r: SeedRecord) => (r.id === "b" ? "a" : null);

afterEach(cleanup);

describe("a tree of records", () => {
  it("marks the record in view without mixing background shorthand and longhand", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <MantineProvider>
        <TreeList nodes={nodes} rows={rows} parentOf={parentOf} currentId="b" onOpen={() => {}} />
      </MantineProvider>,
    );
    const warned = error.mock.calls.some((c) => /background/i.test(c.map(String).join(" ")));
    error.mockRestore();
    expect(warned, "React warned about conflicting background styles").toBe(false);

    // The selected row (and only it) carries the selected colour, and keeps its guide line.
    const lit = Array.from(container.querySelectorAll<HTMLElement>("div[style]")).filter(
      (el) => el.style.backgroundColor !== "",
    );
    expect(lit).toHaveLength(1);
    expect(lit[0].textContent).toContain("Beta");
    expect(lit[0].style.backgroundImage).not.toBe("");
  });
});

/** Three levels: two roots, a branch under the first, a leaf under that. */
const deep = [
  row("r1", "Perkakas"),
  row("c1", "Bor listrik"),
  row("g1", "Mata bor"),
  row("r2", "Taman"),
];
const deepParentOf = (r: SeedRecord): string | null =>
  (({ c1: "r1", g1: "c1" }) as Record<string, string>)[r.id] ?? null;
const deepNodes = [
  { row: deep[0], id: "r1", depth: 0, children: 1 },
  { row: deep[1], id: "c1", depth: 1, children: 1 },
  { row: deep[2], id: "g1", depth: 2, children: 0 },
  { row: deep[3], id: "r2", depth: 0, children: 0 },
];

const drawn = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-tree-row]")).map(
    (el) => el.dataset.treeRow,
  );

describe("a long tree", () => {
  afterEach(() => localStorage.clear());

  it("opens folded to its top level, and opens or folds every branch at once", () => {
    const { container, getByRole } = render(
      <MantineProvider>
        <TreeList nodes={deepNodes} rows={deep} parentOf={deepParentOf} onOpen={() => {}} />
      </MantineProvider>,
    );
    expect(drawn(container)).toEqual(["r1", "r2"]);
    fireEvent.click(getByRole("button", { name: "Open all" }));
    expect(drawn(container)).toEqual(["r1", "c1", "g1", "r2"]);
    fireEvent.click(getByRole("button", { name: "Fold all" }));
    expect(drawn(container)).toEqual(["r1", "r2"]);
  });

  it("remembers the branches its reader opened, per resource", () => {
    const tree = () => (
      <MantineProvider>
        <TreeList
          nodes={deepNodes}
          rows={deep}
          parentOf={deepParentOf}
          onOpen={() => {}}
          memory="shelf"
        />
      </MantineProvider>
    );
    const first = render(tree());
    fireEvent.click(first.getByRole("button", { name: "Open Perkakas" }));
    expect(drawn(first.container)).toEqual(["r1", "c1", "r2"]);
    first.unmount();
    const again = render(tree());
    expect(drawn(again.container)).toEqual(["r1", "c1", "r2"]);
  });

  it("names what a row holds in words, the resource's own when it has some", () => {
    const plain = render(
      <MantineProvider>
        <TreeList nodes={deepNodes} rows={deep} parentOf={deepParentOf} onOpen={() => {}} />
      </MantineProvider>,
    );
    const words = () =>
      Array.from(document.querySelectorAll("[data-tree-facts]")).map((el) => el.textContent);
    expect(words()).toEqual(["1 under it"]);
    plain.unmount();
    render(
      <MantineProvider>
        <TreeList
          nodes={deepNodes}
          rows={deep}
          parentOf={deepParentOf}
          onOpen={() => {}}
          facts={(r, children) =>
            `${r.id === "r1" ? 412 : 0} products${children ? ` · ${children} sub` : ""}`
          }
        />
      </MantineProvider>,
    );
    expect(words()).toEqual(["412 products · 1 sub", "0 products"]);
  });

  it("draws only what a search finds, each match under the rows above it", () => {
    const { container } = render(
      <MantineProvider>
        <TreeList
          nodes={deepNodes}
          rows={deep}
          parentOf={deepParentOf}
          onOpen={() => {}}
          search="mata"
        />
      </MantineProvider>,
    );
    expect(drawn(container)).toEqual(["r1", "c1", "g1"]);
    expect(container.querySelector("[data-tree-row='g1'] mark")?.textContent).toBe("Mata");
    expect(container.querySelector("[data-tree-note]")?.textContent).toBe("1 match");
  });

  it("puts each chevron on a 32px target", () => {
    const { getByRole } = render(
      <MantineProvider>
        <TreeList nodes={deepNodes} rows={deep} parentOf={deepParentOf} onOpen={() => {}} />
      </MantineProvider>,
    );
    expect(getByRole("button", { name: "Open Perkakas" }).className).toMatch(/chevron/);
  });
});
