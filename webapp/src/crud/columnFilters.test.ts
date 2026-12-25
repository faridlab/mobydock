import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { res } from "@/test/fixtures";
import { columnFilterable, columnSortable, setColumnFilters } from "./columnFilters";
import type { AnyResourceDescriptor } from "./types";

const entity = z.object({ id: z.string(), name: z.string(), qty: z.number() });

const descriptor = (columns?: AnyResourceDescriptor["columns"]): AnyResourceDescriptor =>
  res({ name: "thing", schema: { create: entity, update: entity, entity }, columns });

afterEach(() => setColumnFilters("all"));

describe("columnFilterable", () => {
  it("offers a filter on every column a service can filter, by default", () => {
    expect(columnFilterable(descriptor(), "qty", "number")).toBe(true);
    expect(columnFilterable(descriptor(), "name", "string")).toBe(true);
  });

  it("never offers one on a structured value", () => {
    expect(columnFilterable(descriptor(), "spec", "json")).toBe(false);
  });

  it("lets a resource take a column's filter back out", () => {
    const d = descriptor([{ field: "qty", filterable: false }]);
    expect(columnFilterable(d, "qty", "number")).toBe(false);
    expect(columnFilterable(d, "name", "string")).toBe(true);
  });

  it("offers none under named filters unless the resource asks for it", () => {
    setColumnFilters("named");
    const d = descriptor([{ field: "name", filterable: true }]);
    expect(columnFilterable(d, "qty", "number")).toBe(false);
    expect(columnFilterable(d, "name", "string")).toBe(true);
  });
});

describe("columnSortable", () => {
  it("sorts any kind but a structured value", () => {
    expect(columnSortable(descriptor(), "qty", "number")).toBe(true);
    expect(columnSortable(descriptor(), "spec", "json")).toBe(false);
  });

  it("follows the resource's own override, whatever the filter switch says", () => {
    setColumnFilters("named");
    const d = descriptor([{ field: "qty", sortable: false }]);
    expect(columnSortable(d, "qty", "number")).toBe(false);
    expect(columnSortable(d, "name", "string")).toBe(true);
  });
});
