import { describe, expect, it } from "vitest";
import { currentSort, defaultSortFor, openingSortFor, sortOptions } from "./defaultSort";

describe("defaultSortFor", () => {
  it("opens a list newest first on the date the thing happened", () => {
    expect(defaultSortFor(["id", "expense_date", "created_at"])).toEqual([
      { id: "expense_date", desc: true },
    ]);
    expect(defaultSortFor(["id", "check_in", "check_out"])).toEqual([
      { id: "check_in", desc: true },
    ]);
  });

  it("falls back to when the row was written", () => {
    expect(defaultSortFor(["id", "name", "created_at"])).toEqual([
      { id: "created_at", desc: true },
    ]);
  });

  it("leaves a list with no date of its own in the server's order", () => {
    expect(defaultSortFor(["id", "name", "code"])).toEqual([]);
  });
});

describe("the order a resource names", () => {
  it("opens in the backend's own order when the resource names none (`false`), whatever date it has", () => {
    expect(defaultSortFor(["name", "created_at"], false)).toEqual([]);
    expect(openingSortFor(["name", "created_at"], false)).toEqual([]);
    expect(
      sortOptions({ defaultSort: false }, ["name", "created_at"], "name").map((o) => o.id),
    ).not.toContain("default");
  });

  it("opens in the resource's own default order", () => {
    expect(defaultSortFor(["id", "created_at"], { field: "placed_at", dir: "asc" })).toEqual([
      { id: "placed_at", desc: false },
    ]);
  });

  it("knows when an order was placed or asked for", () => {
    expect(defaultSortFor(["id", "placed_at", "created_at"])).toEqual([
      { id: "placed_at", desc: true },
    ]);
  });
});

describe("openingSortFor", () => {
  it("opens a tab in the order it names: a queue oldest first", () => {
    expect(
      openingSortFor(["id", "created_at"], undefined, {
        sort: { field: "created_at", dir: "asc" },
      }),
    ).toEqual([{ id: "created_at", desc: false }]);
  });

  it("falls back to the list's own opening order for a tab that names none", () => {
    expect(openingSortFor(["id", "created_at"], undefined, {})).toEqual([
      { id: "created_at", desc: true },
    ]);
    expect(
      openingSortFor(["id", "created_at"], { field: "placed_at", dir: "desc" }, undefined),
    ).toEqual([{ id: "placed_at", desc: true }]);
  });
});

describe("sortOptions", () => {
  it("offers the resource's named orders as they are", () => {
    const sorts = [{ id: "cheap", label: "Cheapest", field: "price", dir: "asc" as const }];
    expect(sortOptions({ sorts }, ["price"], "name")).toEqual(sorts);
  });

  it("derives newest, oldest and A–Z when the resource names none", () => {
    const out = sortOptions({}, ["id", "name", "created_at"], "name");
    expect(out.map((o) => [o.id, o.field, o.dir])).toEqual([
      ["newest", "created_at", "desc"],
      ["oldest", "created_at", "asc"],
      ["az", "name", "asc"],
      ["za", "name", "desc"],
    ]);
  });

  it("puts an authored default order that no derived one matches first", () => {
    const out = sortOptions(
      { defaultSort: { field: "weight", dir: "desc" } },
      ["weight"],
      undefined,
    );
    expect(out[0]).toMatchObject({ id: "default", field: "weight", dir: "desc" });
  });

  it("names the order in force, and none for one set from a column header", () => {
    const out = sortOptions({}, ["name", "created_at"], "name");
    expect(currentSort(out, [{ id: "created_at", desc: true }])?.id).toBe("newest");
    expect(currentSort(out, [{ id: "code", desc: true }])).toBeUndefined();
  });
});
