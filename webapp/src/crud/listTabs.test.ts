import { describe, expect, it, vi } from "vitest";
import { res } from "@/test/fixtures";
import {
  countPlan,
  countTabs,
  firstTab,
  openingTab,
  readFilters,
  resolveTabs,
  sumTabs,
  tabFilters,
  tabStates,
  visibleTabs,
} from "./listTabs";
import type { ListTab } from "./types";
import { NO_ROWS, readsNoRows } from "./wire";

/** Seller-style tabs over a parcel's states: one plain state, a group of states, one on another field. */
const tabs: ListTab[] = [
  { id: "all", label: "list.tab.all" },
  { id: "waiting", label: "Waiting", where: [{ field: "status", op: "eq", value: "waiting" }] },
  {
    id: "to_send",
    label: "To send",
    where: [{ field: "status", op: "in", value: "packed,labelled" }],
    attention: true,
  },
  { id: "fragile", label: "Fragile", where: [{ field: "fragile", op: "eq", value: "true" }] },
];

describe("resolveTabs", () => {
  it("keeps a resource's own tabs, in their order", () => {
    expect(
      resolveTabs(res({ name: "parcel", tabs: { items: tabs } }), "status", []).map((t) => t.id),
    ).toEqual(["all", "waiting", "to_send", "fragile"]);
  });

  it("puts an 'all' tab first when the resource's tabs all narrow", () => {
    const narrowing = tabs.slice(1);
    expect(
      resolveTabs(res({ name: "parcel", tabs: { items: narrowing } }), "status", [])[0],
    ).toMatchObject({
      id: "all",
    });
  });

  it("derives one tab per status value when the resource names none", () => {
    const out = resolveTabs(res({ name: "parcel" }), "status", ["waiting", "sent"]);
    expect(out.map((t) => t.id)).toEqual(["all", "waiting", "sent"]);
    expect(tabFilters(out[2])).toEqual([{ field: "status", op: "eq", value: "sent" }]);
  });

  it("gives a list with no status only the one tab, which draws no row", () => {
    expect(resolveTabs(res({ name: "region" }), undefined, [])).toHaveLength(1);
  });
});

describe("counting tabs", () => {
  it("reads a tab of states as its set, and any other tab as needing its own count", () => {
    expect(tabStates(tabs[0], "status")).toEqual([]);
    expect(tabStates(tabs[1], "status")).toEqual(["waiting"]);
    expect(tabStates(tabs[2], "status")).toEqual(["packed", "labelled"]);
    expect(tabStates(tabs[3], "status")).toBeUndefined();
  });

  it("sums the grouped states per tab from one aggregate", () => {
    const plan = countPlan(tabs, "status", undefined);
    expect(plan.aggregate).toBe(true);
    expect(plan.counted.map((t) => t.id)).toEqual(["fragile"]);
    const counts = sumTabs(plan, {
      groups: [
        { key: "waiting", count: 3 },
        { key: "packed", count: 2 },
        { key: "labelled", count: 4 },
      ],
      total: { key: null, count: 120 },
      truncated: false,
    });
    // "All" is not counted: it shows no number.
    expect(counts).toEqual({ waiting: 3, to_send: 6 });
    expect(plan.summed).not.toHaveProperty("all");
  });

  it("leaves a tab the aggregate cannot answer uncounted when told to read only the aggregate", () => {
    expect(countPlan(tabs, "status", "aggregate").counted).toEqual([]);
  });

  it("counts within the search and the other filters, a tab of its own on top", async () => {
    const aggregate = vi.fn(async () => ({
      groups: [{ key: "waiting", count: 1 }],
      total: { key: null, count: 5 },
      truncated: false,
    }));
    const count = vi.fn(async () => 2);
    const d = res({
      name: "parcel",
      tabs: { items: tabs },
      service: (() => ({ aggregate })) as never,
      repository: (() => ({ count })) as never,
    });
    const filters = [{ field: "carrier", op: "eq", value: "post" }];
    const out = await countTabs(d, tabs, "status", filters, "anvil");
    expect(out).toEqual({ waiting: 1, to_send: 0, fragile: 2 });
    expect(aggregate).toHaveBeenCalledWith(
      { groupBy: "status" },
      { "carrier[eq]": "post", search: "anvil" },
    );
    expect(count).toHaveBeenCalledWith({
      "carrier[eq]": "post",
      "fragile[eq]": "true",
      search: "anvil",
    });
  });

  it("counts within the list's own slice, but a tab outside it within its own conditions only", async () => {
    const aggregate = vi.fn(async () => ({
      groups: [{ key: "waiting", count: 1 }],
      total: { key: null, count: 5 },
      truncated: false,
    }));
    const count = vi.fn(async () => 7);
    // A list of paid parcels, with a tab of the unpaid ones beside it.
    const unpaid: ListTab = {
      id: "unpaid",
      label: "Unpaid",
      where: [{ field: "paid", op: "eq", value: "false" }],
      outsideWhere: true,
    };
    // A tab of plain states outside the slice is counted on its own too: the aggregate reads within the slice.
    const returned: ListTab = {
      id: "returned",
      label: "Returned",
      where: [{ field: "status", op: "eq", value: "returned" }],
      outsideWhere: true,
    };
    const all = [...tabs.slice(0, 2), unpaid, returned];
    const d = res({
      name: "parcel",
      tabs: { items: all },
      where: [{ field: "paid", op: "eq", value: "true" }],
      service: (() => ({ aggregate })) as never,
      repository: (() => ({ count })) as never,
    });
    const filters = [{ field: "carrier", op: "eq", value: "post" }];
    const out = await countTabs(d, all, "status", filters, "");
    expect(out).toEqual({ waiting: 1, unpaid: 7, returned: 7 });
    expect(aggregate).toHaveBeenCalledWith(
      { groupBy: "status" },
      { "carrier[eq]": "post", "paid[eq]": "true" },
    );
    expect(count).toHaveBeenCalledWith({ "carrier[eq]": "post", "paid[eq]": "false" });
    expect(count).toHaveBeenCalledWith({ "carrier[eq]": "post", "status[eq]": "returned" });
  });

  it("hands the counting to the resource when it answers counts itself", async () => {
    const counts = vi.fn(async () => ({ all: 9 }));
    const d = res({ name: "parcel", tabs: { items: tabs, counts } });
    expect(await countTabs(d, tabs, "status", [], "")).toEqual({ all: 9 });
    expect(counts).toHaveBeenCalledWith(expect.objectContaining({ search: "", filters: [] }));
  });
});

describe("readFilters", () => {
  const d = res({ name: "parcel", where: [{ field: "paid", op: "eq", value: "true" }] });
  const screen = [{ field: "carrier", op: "eq", value: "post" }];

  it("reads the tab first, then what the screen sets, then the list's own slice", () => {
    expect(readFilters(d, tabs[1], screen)).toEqual([
      { field: "status", op: "eq", value: "waiting" },
      { field: "carrier", op: "eq", value: "post" },
      { field: "paid", op: "eq", value: "true" },
    ]);
    expect(readFilters(d, undefined, [])).toEqual([{ field: "paid", op: "eq", value: "true" }]);
  });

  it("reads a tab outside the slice without it", () => {
    const unpaid: ListTab = {
      id: "unpaid",
      label: "Unpaid",
      where: [{ field: "paid", op: "eq", value: "false" }],
      outsideWhere: true,
    };
    expect(readFilters(d, unpaid, screen)).toEqual([
      { field: "paid", op: "eq", value: "false" },
      { field: "carrier", op: "eq", value: "post" },
    ]);
  });
});

describe("the tab a list opens on", () => {
  it("is the first tab when the resource prefers none, or names a tab it does not have", () => {
    expect(firstTab(tabs)).toBe("all");
    expect(openingTab(tabs, undefined, undefined)).toEqual({ id: "all", settled: true });
    expect(openingTab(tabs, "gone", { gone: 4 })).toEqual({ id: "all", settled: true });
  });

  it("assumes the preferred tab until its count arrives", () => {
    expect(openingTab(tabs, "to_send", undefined)).toEqual({ id: "to_send", settled: false });
  });

  it("opens the preferred tab when it holds rows, else the first", () => {
    expect(openingTab(tabs, "to_send", { to_send: 2 })).toEqual({ id: "to_send", settled: true });
    expect(openingTab(tabs, "to_send", { to_send: 0 })).toEqual({ id: "all", settled: true });
    // A count that did not answer for the tab reads as nothing in it.
    expect(openingTab(tabs, "to_send", { waiting: 3 })).toEqual({ id: "all", settled: true });
  });

  it("falls back to the first tab when counting failed", () => {
    expect(openingTab(tabs, "to_send", undefined, true)).toEqual({ id: "all", settled: true });
  });
});

describe("counting without a count or an aggregate", () => {
  it("counts each tab through the total of its own one-row list page", async () => {
    const aggregate = vi.fn(async () => {
      throw new Error("no aggregate here");
    });
    const count = vi.fn(async () => {
      throw new Error("no count here");
    });
    const totals: Record<string, number> = {
      "status[eq]=waiting": 3,
      "status[in]=packed,labelled": 6,
      "fragile[eq]=true": 2,
    };
    const findAll = vi.fn(async (_query: unknown, wire: Record<string, string>) => {
      const key = Object.entries(wire)
        .filter(([k]) => k !== "carrier[eq]")
        .map(([k, v]) => `${k}=${v}`)
        .join("&");
      return { data: [], total: totals[key] ?? 0, page: 1, limit: 1, totalPages: 1 };
    });
    const d = res({
      name: "parcel",
      tabs: { items: tabs },
      service: (() => ({ aggregate })) as never,
      repository: (() => ({ count, findAll })) as never,
    });
    const filters = [{ field: "carrier", op: "eq", value: "post" }];
    const out = await countTabs(d, tabs, "status", filters, "anvil");
    expect(out).toEqual({ waiting: 3, to_send: 6, fragile: 2 });
    // One row is read, within the search and the filters in force, and "All" is not counted.
    expect(findAll).toHaveBeenCalledTimes(3);
    expect(findAll).toHaveBeenCalledWith(
      { page: 1, limit: 1, search: "anvil" },
      { "carrier[eq]": "post", "status[in]": "packed,labelled" },
    );
  });

  it("gives up rather than guess when the list does not count its rows either", async () => {
    const count = vi.fn(async () => {
      throw new Error("no count here");
    });
    const findAll = vi.fn(async () => ({ data: [], total: 0, countMode: "none" as const }));
    const d = res({
      name: "parcel",
      tabs: { items: tabs },
      repository: (() => ({ count, findAll })) as never,
    });
    await expect(countTabs(d, tabs, "status", [], "")).rejects.toThrow();
  });

  it("reads only the aggregate when told to, and leaves the numbers off when it fails", async () => {
    const aggregate = vi.fn(async () => {
      throw new Error("no aggregate here");
    });
    const findAll = vi.fn();
    const d = res({
      name: "parcel",
      tabs: { items: tabs, counts: "aggregate" },
      service: (() => ({ aggregate })) as never,
      repository: (() => ({ findAll })) as never,
    });
    await expect(countTabs(d, tabs, "status", [], "")).rejects.toThrow("no aggregate here");
    expect(findAll).not.toHaveBeenCalled();
  });
});

describe("visibleTabs", () => {
  const rule = ({ count }: { count: number | undefined }) => !count;
  const withRule: ListTab[] = [
    ...tabs,
    {
      id: "late",
      label: "Late",
      where: [{ field: "late", op: "eq", value: "1" }],
      hidden: rule,
    },
  ];
  const ids = (list: readonly ListTab[]) => list.map((t) => t.id);

  it("leaves a tab out while its rule answers true, and keeps tabs with no rule", () => {
    expect(ids(visibleTabs(withRule, { late: 0 }, "all"))).toEqual(ids(tabs));
    expect(ids(visibleTabs(withRule, undefined, "all"))).toEqual(ids(tabs));
    expect(ids(visibleTabs(withRule, { late: 3 }, "all"))).toEqual([...ids(tabs), "late"]);
  });

  it("hands the rule no count for a tab that narrows nothing", () => {
    const seen: (number | undefined)[] = [];
    const all: ListTab = {
      id: "all",
      label: "All",
      hidden: ({ count }) => {
        seen.push(count);
        return false;
      },
    };
    visibleTabs([all], { all: 9 }, "x");
    expect(seen).toEqual([undefined]);
  });

  it("always keeps the tab the list stands on", () => {
    expect(ids(visibleTabs(withRule, { late: 0 }, "late"))).toContain("late");
  });

  it("keeps a tab whose rule cannot be read", () => {
    const broken: ListTab = {
      id: "b",
      label: "B",
      hidden: () => {
        throw new Error("no");
      },
    };
    expect(ids(visibleTabs([broken], {}, "all"))).toEqual(["b"]);
  });
});

describe("a tab on the field the screen already filters", () => {
  const d = res({ name: "parcel" });
  const linked = [{ field: "status", op: "in", value: "packed,returned" }];

  it("reads only the states both hold, never the screen's alone", () => {
    expect(readFilters(d, tabs[2], linked)).toEqual([
      { field: "status", op: "eq", value: "packed" },
    ]);
    expect(
      readFilters(d, tabs[2], [{ field: "status", op: "in", value: "labelled, packed,sent" }]),
    ).toEqual([{ field: "status", op: "in", value: "packed,labelled" }]);
    expect(readFilters(d, tabs[0], linked)).toEqual(linked);
  });

  it("marks a tab that shares no state as holding no rows, keeping every other condition", () => {
    const carrier = { field: "carrier", op: "eq", value: "post" };
    expect(readFilters(d, tabs[1], [...linked, carrier])).toEqual([carrier, NO_ROWS]);
    expect(readsNoRows(readFilters(d, tabs[1], linked))).toBe(true);
    expect(readsNoRows(readFilters(d, tabs[2], linked))).toBe(false);
  });

  it("counts each tab as the rows it would show, without asking for a tab that shows none", async () => {
    const count = vi.fn(async (wire: Record<string, string>) =>
      wire["status[eq]"] === "packed" ? 4 : 99,
    );
    const counted = res({ name: "parcel", repository: () => ({ count }) as never });
    expect(await countTabs(counted, tabs.slice(0, 3), "status", linked, "")).toEqual({
      waiting: 0,
      to_send: 4,
    });
    expect(count).toHaveBeenCalledTimes(1);
  });
});
