import { describe, expect, it } from "vitest";
import { buildDescendants } from "./CrudForm";

/** `child → parent` dependency map, as derived from FieldGroups `dependsOn`. */
const deps = (pairs: [string, string][]) => new Map(pairs);

describe("buildDescendants (cascade clearing)", () => {
  it("clears the whole subtree below a changed ancestor", () => {
    // city dependsOn province dependsOn country
    const d = buildDescendants(
      deps([
        ["province_id", "country_id"],
        ["city_id", "province_id"],
      ]),
    );
    // Changing country clears province AND city.
    expect(new Set(d.get("country_id"))).toEqual(new Set(["province_id", "city_id"]));
    // Changing province clears only city.
    expect(d.get("province_id")).toEqual(["city_id"]);
    // City is a leaf — nothing to clear.
    expect(d.get("city_id")).toBeUndefined();
  });

  it("handles a parent with multiple direct children", () => {
    const d = buildDescendants(
      deps([
        ["province_id", "country_id"],
        ["region_id", "country_id"],
      ]),
    );
    expect(new Set(d.get("country_id"))).toEqual(new Set(["province_id", "region_id"]));
  });

  it("ignores self-references and terminates on cycles (no infinite loop)", () => {
    const d = buildDescendants(
      deps([
        ["a", "a"], // self — ignored, never a descendant of itself
        ["b", "c"],
        ["c", "b"], // cycle b↔c — must still terminate
      ]),
    );
    expect(d.get("a")).toBeUndefined();
    expect(d.get("b")).toContain("c");
    expect(d.get("c")).toContain("b");
  });

  it("returns an empty map when there are no dependencies", () => {
    expect(buildDescendants(new Map()).size).toBe(0);
  });
});
