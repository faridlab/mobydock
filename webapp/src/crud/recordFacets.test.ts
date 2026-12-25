import type { ColumnDef } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";
import { clearFacet, facetCandidates, facetValueOn, toggleFacetValue } from "./recordFacets";

describe("facet filter algebra", () => {
  it("toggles a value into a single in-spec with a comma list", () => {
    const one = toggleFacetValue([], "status", "active");
    expect(one).toEqual([{ field: "status", op: "in", value: "active" }]);
    const two = toggleFacetValue(one, "status", "pending");
    expect(two).toEqual([{ field: "status", op: "in", value: "active,pending" }]);
    expect(facetValueOn(two, "status", "pending")).toBe(true);
  });

  it("never leaves a second equality filter beside the in-spec", () => {
    // Two eq filters on one column are ANDed by the parser and match nothing —
    // a facet that empties the list on first click is the bug this pins out.
    const filters = toggleFacetValue(toggleFacetValue([], "status", "active"), "status", "pending");
    expect(filters.filter((f) => f.field === "status")).toHaveLength(1);
    expect(filters[0].op).toBe("in");
  });

  it("toggling off the last value removes the spec entirely", () => {
    const one = toggleFacetValue([], "status", "active");
    expect(toggleFacetValue(one, "status", "active")).toEqual([]);
  });

  it("keeps other facets' filters intact", () => {
    const a = toggleFacetValue([], "status", "active");
    const b = toggleFacetValue(a, "type", "sick");
    const c = toggleFacetValue(b, "status", "active");
    expect(c).toEqual([{ field: "type", op: "in", value: "sick" }]);
  });

  it("clears one facet without touching the rest", () => {
    const both = toggleFacetValue(toggleFacetValue([], "status", "a"), "type", "b");
    expect(clearFacet(both, "status")).toEqual([{ field: "type", op: "in", value: "b" }]);
  });
});

describe("facetCandidates", () => {
  type Col = ColumnDef<Record<string, unknown>, unknown>;
  const col = (id: string, field: string, enumValues?: string[]): Col =>
    ({ id, header: id, meta: { fieldMeta: { field, enumValues } } }) as unknown as Col;

  it("takes short enums and refuses long ones", () => {
    const out = facetCandidates([
      col("Status", "status", ["draft", "sent", "paid"]),
      col("Name", "name"),
      col(
        "Owner",
        "owner_id",
        Array.from({ length: 30 }, (_, i) => `u${i}`),
      ),
    ]);
    expect(out).toEqual([{ field: "status", label: "Status" }]);
  });

  it("stops at the ceiling", () => {
    const out = facetCandidates(
      [col("A", "a", ["x", "y"]), col("B", "b", ["x", "y"]), col("C", "c", ["x", "y"])],
      2,
    );
    expect(out).toHaveLength(2);
  });

  it("falls back to a humanized label when the header is a function", () => {
    const out = facetCandidates([
      {
        id: "kind",
        header: ({ table }) => table,
        meta: { fieldMeta: { field: "leave_kind", enumValues: ["a", "b"] } },
        // biome-ignore lint/suspicious/noExplicitAny: a column of any row shape
      } as ColumnDef<any, any>,
    ]);
    expect(out[0].label).toBe("Leave kind");
  });
});
