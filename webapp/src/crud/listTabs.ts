import { resolveInstants } from "@/lib/where";
import type { AggregateResult } from "./aggregate";
import type { AnyResourceDescriptor, FilterSpec, ListTab, ListTabs } from "./types";
import { filtersToWire, NO_ROWS, readsNoRows } from "./wire";

/**
 * Status tabs over a list: pure logic, no React.
 *
 * A tab is a named filter. A resource names its own (`descriptor.tabs`), which may join several states
 * ("To ship": paid, processing, ready) or read another field; one that names none gets a tab per value of
 * its status field, as before, now counted. Counts come from one status aggregate where every tab is a
 * plain set of states, and from one count per tab otherwise.
 */

/** The tab that narrows nothing. */
export const ALL_TAB = "all";

/** The tabs a list shows, in order, with "all" first. */
export function resolveTabs(
  d: Pick<AnyResourceDescriptor, "tabs">,
  statusField: string | undefined,
  statusValues: readonly string[],
): ListTab[] {
  if (d.tabs?.items.length) {
    const items = [...d.tabs.items];
    return items.some((t) => !t.where?.length)
      ? items
      : [{ id: ALL_TAB, label: "list.tab.all" }, ...items];
  }
  const all: ListTab = { id: ALL_TAB, label: "list.tab.all" };
  if (!statusField) return [all];
  return [
    all,
    ...statusValues.map((v) => ({
      id: v,
      // A derived tab is labelled by the value's own words, worked out by the page.
      label: "",
      where: [{ field: statusField, op: "eq", value: v }],
    })),
  ];
}

/**
 * The tabs to draw: every tab whose `hidden` rule does not hide it, given the counts read so far. The tab the
 * list stands on (`chosen`) is always kept, and a rule that throws keeps its tab.
 */
export function visibleTabs(
  tabs: readonly ListTab[],
  counts: Readonly<Record<string, number>> | undefined,
  chosen: string,
): ListTab[] {
  return tabs.filter((tab) => {
    if (!tab.hidden || tab.id === chosen) return true;
    try {
      return !tab.hidden({ count: tab.where?.length ? counts?.[tab.id] : undefined });
    } catch {
      return true;
    }
  });
}

/** The tab a list falls back to: the one that narrows nothing ("All"), else the first. */
export function firstTab(tabs: readonly ListTab[]): string {
  return tabs.find((x) => !x.where?.length)?.id ?? tabs[0]?.id ?? ALL_TAB;
}

/**
 * The tab a list opens on when its address names none. A resource's `defaultTab` (its "needs you" tab) opens
 * when it holds rows; when it holds none, or its count cannot be read, the list opens on its first tab. While
 * the count is on its way the preferred tab is assumed, so the usual case (work waiting) draws once.
 * `settled` says whether the choice is final.
 */
export function openingTab(
  tabs: readonly ListTab[],
  preferred: string | undefined,
  counts: Readonly<Record<string, number>> | undefined,
  failed = false,
): { id: string; settled: boolean } {
  const first = firstTab(tabs);
  if (!preferred || !tabs.some((x) => x.id === preferred)) return { id: first, settled: true };
  if (failed) return { id: first, settled: true };
  if (!counts) return { id: preferred, settled: false };
  return { id: (counts[preferred] ?? 0) > 0 ? preferred : first, settled: true };
}

/**
 * The conditions a resource's list always carries (`descriptor.where`): the slice of the entity it lists. They go
 * last among a list's filters, so no filter on the same field and operator can widen the slice.
 */
export function scopeFilters(d: Pick<AnyResourceDescriptor, "where">): FilterSpec[] {
  return (d.where ?? []).map((c) => ({ field: c.field, op: c.op, value: c.value }));
}

/** The wire filters a tab adds to the list, an instant token (`@now`) read as the moment of asking. */
export function tabFilters(tab: ListTab | undefined): FilterSpec[] {
  return resolveInstants(
    (tab?.where ?? []).map((c) => ({ field: c.field, op: c.op, value: c.value })),
  );
}

/** Whether a condition names the values a field may hold. */
const names = (f: FilterSpec) => (f.op === "eq" || f.op === "in") && f.value !== "";

const namedValues = (f: FilterSpec) =>
  f.op === "eq" ? [f.value] : f.value.split(",").map((v) => v.trim());

/**
 * One condition for each field that several `eq` or `in` conditions name, holding the values they all allow. Sent
 * apart they do not narrow each other: two on one operator share a wire key and the last one wins, so a list opened
 * on a state would read that state under every tab. A field left with no value marks the list as holding no rows.
 */
function narrow(filters: readonly FilterSpec[]): FilterSpec[] {
  const allowed = new Map<string, { conditions: number; values: string[] }>();
  for (const f of filters.filter(names)) {
    const seen = allowed.get(f.field);
    const values = namedValues(f);
    allowed.set(f.field, {
      conditions: (seen?.conditions ?? 0) + 1,
      values: seen ? seen.values.filter((v) => values.includes(v)) : values,
    });
  }
  const written = new Set<string>();
  const out = filters.flatMap((f): FilterSpec[] => {
    const a = names(f) ? allowed.get(f.field) : undefined;
    if (!a || a.conditions < 2) return [f];
    if (written.has(f.field) || !a.values.length) return [];
    written.add(f.field);
    return [{ field: f.field, op: a.values.length > 1 ? "in" : "eq", value: a.values.join(",") }];
  });
  return [...allowed.values()].some((a) => !a.values.length) ? [...out, NO_ROWS] : out;
}

/**
 * Every filter a list reads with while `tab` is chosen: the tab's own conditions first, then `filters` (what the
 * screen sets), then the list's own slice last. Conditions on one field narrow each other (`narrow`), so nothing set
 * on screen widens the tab or the slice. A tab that lists rows outside the slice (`outsideWhere`) reads without it.
 */
export function readFilters(
  d: Pick<AnyResourceDescriptor, "where">,
  tab: ListTab | undefined,
  filters: readonly FilterSpec[],
): FilterSpec[] {
  return narrow([...tabFilters(tab), ...filters, ...(tab?.outsideWhere ? [] : scopeFilters(d))]);
}

/**
 * The states a tab stands for, when it is a plain set of states on `statusField` (`eq` or `in`, and nothing
 * else); undefined for any other tab, which needs a count of its own. "All" is the empty set.
 */
export function tabStates(tab: ListTab, statusField: string | undefined): string[] | undefined {
  const where = tab.where ?? [];
  if (!where.length) return [];
  if (!statusField || where.length !== 1) return undefined;
  const [c] = where;
  if (c.field !== statusField) return undefined;
  if (c.op === "eq") return [c.value];
  if (c.op === "in")
    return c.value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  return undefined;
}

/** How a list's tabs are counted: which come from the status aggregate and which need a count each. */
export interface CountPlan {
  /** True when the status aggregate is read at all. */
  aggregate: boolean;
  /** Tabs summed from the aggregate, by id, with their states. "All" is in neither list: it shows no count. */
  summed: Record<string, string[]>;
  /** Tabs counted on their own, one request each, in parallel. */
  counted: ListTab[];
}

export function countPlan(
  tabs: readonly ListTab[],
  statusField: string | undefined,
  mode: ListTabs["counts"],
): CountPlan {
  const summed: Record<string, string[]> = {};
  const counted: ListTab[] = [];
  for (const tab of tabs) {
    // A tab that narrows nothing ("All") shows no number: the footer already says how many rows there are.
    if (!tab.where?.length) continue;
    // A list with no status field has nothing to group by, so every tab is counted on its own. The aggregate is
    // read within the list's slice, so a tab outside it is counted on its own too.
    const states = statusField && !tab.outsideWhere ? tabStates(tab, statusField) : undefined;
    if (states) summed[tab.id] = states;
    // Told to read only the aggregate, a tab it cannot answer goes uncounted rather than asking again.
    else if (mode !== "aggregate") counted.push(tab);
  }
  return { aggregate: Object.keys(summed).length > 0, summed, counted };
}

/** Each summed tab's count from one status aggregate. */
export function sumTabs(plan: CountPlan, result: AggregateResult): Record<string, number> {
  const out: Record<string, number> = {};
  const byKey = new Map(result.groups.map((g) => [String(g.key), g.count]));
  for (const [id, states] of Object.entries(plan.summed)) {
    out[id] = states.reduce((n, s) => n + (byKey.get(s) ?? 0), 0);
  }
  return out;
}

/** The wire for a count: the filters, and the search when there is one. */
function countWire(filters: readonly FilterSpec[], search: string): Record<string, string> {
  const wire = filtersToWire([...filters]);
  return search ? { ...wire, search } : wire;
}

/**
 * One tab's count: the service's own count, else, for a backend that offers no count, the total of a one-row
 * page of the list itself. That page reads the same filters and search the list does (`readFilters`: the
 * list's own slice included, unless the tab lists rows outside it), so the number always says what opening the
 * tab shows. An overview tile counts its tab through here too. `filters` are the ones set on screen.
 */
export async function countTab(
  d: AnyResourceDescriptor,
  tab: ListTab,
  filters: readonly FilterSpec[],
  search: string,
): Promise<number> {
  const narrowed = readFilters(d, tab, filters);
  if (readsNoRows(narrowed)) return 0;
  const repository = d.repository();
  try {
    return await repository.count(countWire(narrowed, search));
  } catch {
    const page = await repository.findAll(
      { page: 1, limit: 1, ...(search ? { search } : {}) },
      filtersToWire(narrowed),
    );
    if (typeof page.total !== "number" || page.countMode === "none") {
      throw new Error(`The list of ${d.name} does not say how many rows it holds.`);
    }
    return page.total;
  }
}

/** Each of `tabs` counted on its own, all at once. */
async function countEach(
  d: AnyResourceDescriptor,
  tabs: readonly ListTab[],
  filters: readonly FilterSpec[],
  search: string,
): Promise<Record<string, number>> {
  const counted = await Promise.all(
    tabs.map((tab) => countTab(d, tab, filters, search).then((n) => [tab.id, n] as const)),
  );
  return Object.fromEntries(counted);
}

/**
 * Every tab's count, within the filters and search the list stands in (`filters` are the ones set on screen:
 * no tab's own condition and not the list's own slice, which is added here). One status aggregate answers every
 * plain tab; any other tab is counted on its own, all of them at once. A backend without an aggregate or a
 * count still gets numbers: each tab is then counted through the total of its own one-row list page. A
 * resource's own `counts` function answers instead when it has one, handed the filters with the slice among
 * them; `counts: "aggregate"` reads the aggregate and nothing else.
 */
export async function countTabs(
  d: AnyResourceDescriptor,
  tabs: readonly ListTab[],
  statusField: string | undefined,
  filters: readonly FilterSpec[],
  search: string,
): Promise<Record<string, number>> {
  const mode = d.tabs?.counts;
  const scoped = [...filters, ...scopeFilters(d)];
  if (typeof mode === "function") return mode({ descriptor: d, tabs, filters: scoped, search });
  const service = d.service?.();
  // Without a service there is no aggregate to read, so every tab is counted on its own.
  const plan = countPlan(tabs, service ? statusField : undefined, mode);
  const summedTabs = tabs.filter((tab) => tab.id in plan.summed);
  const [summed, counted] = await Promise.all([
    plan.aggregate && service
      ? service
          .aggregate({ groupBy: statusField }, countWire(scoped, search))
          .then((r) => sumTabs(plan, r))
          .catch((error: unknown) => {
            // Told to read only the aggregate, a failed one leaves the tabs without numbers.
            if (mode === "aggregate") throw error;
            return countEach(d, summedTabs, filters, search);
          })
      : Promise.resolve({} as Record<string, number>),
    countEach(d, plan.counted, filters, search),
  ]);
  return { ...summed, ...counted };
}
