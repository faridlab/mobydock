import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { compareValues, sortRows, useLocalTable } from "./localTable";

interface Row {
  name: string;
  revenue: number | null;
  sold?: string;
}

const rows: Row[] = [
  { name: "Bor", revenue: 300 },
  { name: "gerinda", revenue: null },
  { name: "Amplas", revenue: 1200 },
  { name: "Obeng", revenue: 300 },
];

describe("comparing a column's values", () => {
  it("orders numbers by size, numeric texts as numbers, and other texts alphabetically ignoring case", () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues("2", "10")).toBeLessThan(0);
    expect(compareValues("bor", "Amplas")).toBeGreaterThan(0);
    expect(compareValues("2026-11-02", "2026-11-10")).toBeLessThan(0);
  });

  it("puts a missing value last, whichever way the column is sorted", () => {
    expect(compareValues(null, 5)).toBeGreaterThan(0);
    expect(compareValues(null, 5, true)).toBeGreaterThan(0);
    expect(compareValues("", "a")).toBeGreaterThan(0);
  });
});

describe("sorting rows", () => {
  it("sorts by a column, keeping ties in the order they came", () => {
    expect(sortRows(rows, [{ id: "revenue", desc: true }]).map((r) => r.name)).toEqual([
      "Amplas",
      "Bor",
      "Obeng",
      "gerinda",
    ]);
    expect(sortRows(rows, [{ id: "name", desc: false }]).map((r) => r.name)).toEqual([
      "Amplas",
      "Bor",
      "gerinda",
      "Obeng",
    ]);
  });

  it("reads a value worked out per row when told how", () => {
    const sorted = sortRows(rows, [{ id: "share", desc: false }], (r) => (r.revenue ?? 0) / 100);
    expect(sorted.map((r) => r.name)).toEqual(["gerinda", "Bor", "Obeng", "Amplas"]);
  });

  it("leaves the order alone with no sort", () => {
    expect(sortRows(rows, []).map((r) => r.name)).toEqual(["Bor", "gerinda", "Amplas", "Obeng"]);
  });
});

describe("a list shown whole through the table", () => {
  it("pages over every row, sorted, and starts again on page one after a new sort", () => {
    const { result } = renderHook(() =>
      useLocalTable(rows, { pageSize: 2, sort: [{ id: "revenue", desc: true }] }),
    );
    expect(result.current.totalRows).toBe(4);
    expect(result.current.data.map((r) => r.name)).toEqual(["Amplas", "Bor"]);
    act(() => result.current.onPaginationChange({ pageIndex: 1, pageSize: 2 }));
    expect(result.current.data.map((r) => r.name)).toEqual(["Obeng", "gerinda"]);
    act(() => result.current.onSortingChange([{ id: "name", desc: false }]));
    expect(result.current.pagination.pageIndex).toBe(0);
    expect(result.current.data.map((r) => r.name)).toEqual(["Amplas", "Bor"]);
  });

  it("starts a new list on its first page, and brings a page past the end back to the last", () => {
    const { result, rerender } = renderHook(({ list }) => useLocalTable(list, { pageSize: 2 }), {
      initialProps: { list: rows },
    });
    act(() => result.current.onPaginationChange({ pageIndex: 1, pageSize: 2 }));
    expect(result.current.pagination.pageIndex).toBe(1);
    rerender({ list: rows.slice(0, 3) });
    expect(result.current.pagination.pageIndex).toBe(0);
    act(() => result.current.onPaginationChange({ pageIndex: 5, pageSize: 2 }));
    expect(result.current.pagination.pageIndex).toBe(1);
    expect(result.current.data.map((r) => r.name)).toEqual(["Amplas"]);
  });

  it("is an empty table while the rows are on their way", () => {
    const { result } = renderHook(() => useLocalTable<Row>(undefined));
    expect(result.current.data).toEqual([]);
    expect(result.current.totalRows).toBe(0);
  });
});
