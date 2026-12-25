import { describe, expect, it } from "vitest";
import "@/resources";
import {
  activeGroupKey,
  groupedResources,
  groupOf,
  MENU_GROUPS,
  OTHER_GROUP,
  subgroupedResources,
} from "./groups";

// These tests target the taxonomy LOGIC against the skeleton's minimal example
// groups (see menuGroups.data.ts). `groupOf`/`activeGroupKey` are pure name
// matchers, so they assert without any registered resources. Resource-dependent
// assertions are guarded because the skeleton ships src/generated empty (run
// `pnpm schema:gen` to populate it).

describe("menu groups", () => {
  it("buckets resources into the expected groups by name", () => {
    expect(groupOf("user").key).toBe("access");
    expect(groupOf("role").key).toBe("access");
    expect(groupOf("permission").key).toBe("access");
    expect(groupOf("system-job").key).toBe("system");
    expect(groupOf("some-unmapped-entity").key).toBe(OTHER_GROUP.key);
  });

  it("derives the active group from a pathname", () => {
    expect(activeGroupKey("/g/system")).toBe("system");
    expect(activeGroupKey("/user/123")).toBe("access");
    expect(activeGroupKey("/")).toBeUndefined();
  });

  it("never leaves registered resources in 'Other'", () => {
    const other = groupedResources().find((g) => g.group.key === OTHER_GROUP.key);
    // Any resource that lands in Other signals a missing taxonomy rule.
    expect(other?.items ?? []).toEqual([]);
  });
});

describe("menu sub-groups", () => {
  it("declares the expected sub-group buckets for the access group", () => {
    const access = MENU_GROUPS.find((g) => g.key === "access");
    expect(access?.subgroups?.map((s) => s.label)).toEqual(["Users", "Roles", "Permissions"]);
  });

  it("never produces an 'Other' bucket for any sub-grouped group", () => {
    for (const g of MENU_GROUPS) {
      if (!g.subgroups?.length) continue;
      const others = subgroupedResources(g.key).filter((s) => s.label === "Other");
      expect(others, `group ${g.key} leaked into 'Other'`).toHaveLength(0);
    }
  });

  it("keeps a sub-group of screens alone, with its screens and the order its names declare", () => {
    const access = MENU_GROUPS.find((g) => g.key === "access");
    const roles = access?.subgroups?.find((s) => s.label === "Roles");
    if (!roles) throw new Error("the example's Roles sub-group is missing");
    const before = { screens: roles.screens, names: roles.names };
    roles.screens = [{ key: "role-matrix", label: "Matrix", to: "/access/matrix" }];
    roles.names = ["role-matrix"];
    try {
      const bucket = subgroupedResources("access").find((b) => b.label === "Roles");
      expect(bucket?.screens?.map((x) => x.key)).toEqual(["role-matrix"]);
      expect(bucket?.order).toEqual(["role-matrix"]);
    } finally {
      roles.screens = before.screens;
      roles.names = before.names;
    }
  });

  it("returns [] for an unknown / undefined key", () => {
    expect(subgroupedResources("nope")).toEqual([]);
    expect(subgroupedResources(undefined)).toEqual([]);
  });
});
