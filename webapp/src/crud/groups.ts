import { allResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { t } from "@/lib/i18n/core";
import {
  type Matcher,
  MENU_GROUPS,
  type MenuGroup,
  type NameRule,
  OTHER_GROUP,
  type ScreenRule,
} from "./menuGroups.data";

/** A `names` entry is either a bare key or `{ key, label }`. */
const nameKey = (n: NameRule): string => (typeof n === "string" ? n : n.key);

/**
 * Menu-taxonomy logic over the curated groups in `menuGroups.data.ts`. A resource
 * matches a group when its name is in `names`, starts with one of `prefixes`, or
 * matches `test`; `groupOf` returns the first match (or OTHER as a safety net).
 *
 * To re-bucket a resource, edit `menuGroups.data.ts` — nothing here changes.
 */

export type { Matcher, MenuGroup, ScreenRule, SubGroup } from "./menuGroups.data";
// Re-export the taxonomy data + types so existing `@/crud/groups` imports keep working.
export { MENU_GROUPS, OTHER_GROUP } from "./menuGroups.data";

function matches(m: Matcher, name: string): boolean {
  if (m.names?.some((n) => nameKey(n) === name)) return true;
  if (m.prefixes?.some((p) => name.startsWith(p))) return true;
  return m.test?.test(name) ?? false;
}

/** resource name → its rename, gathered from every `{ key, label }` entry
 *  across all groups and subgroups (built once at module load). */
const NAV_LABELS: Record<string, { label: string; singular?: string }> = (() => {
  const out: Record<string, { label: string; singular?: string }> = {};
  const collect = (m?: Matcher) => {
    for (const n of m?.names ?? []) {
      if (typeof n !== "string") out[n.key] = { label: n.label, singular: n.singular };
    }
  };
  for (const g of MENU_GROUPS) {
    collect(g);
    for (const s of g.subgroups ?? []) collect(s);
  }
  return out;
})();

/** resource name → the condition its `{ key, label, when }` entry lists it under (built once at module load). */
const NAV_WHEN: Record<string, () => boolean> = (() => {
  const out: Record<string, () => boolean> = {};
  const collect = (m?: Matcher) => {
    for (const n of m?.names ?? []) {
      if (typeof n !== "string" && n.when) out[n.key] = n.when;
    }
  };
  for (const g of MENU_GROUPS) {
    collect(g);
    for (const s of g.subgroups ?? []) collect(s);
  }
  return out;
})();

/** The label to show in the sidebar (custom override, else the plural label). */
export function navLabel(d: AnyResourceDescriptor): string {
  return NAV_LABELS[d.name]?.label ?? d.label.plural;
}

/** The one-record form a `{ key, label, singular }` rename gives, if any. */
export function navSingular(d: AnyResourceDescriptor): string | undefined {
  return NAV_LABELS[d.name]?.singular;
}

/** The condition a `{ key, label, when }` entry lists the resource under, if any (`MenuItem.when`). */
export function navWhen(d: AnyResourceDescriptor): (() => boolean) | undefined {
  return NAV_WHEN[d.name];
}

/**
 * Comparator that honours a matcher's declared `names` order first, then falls
 * back to alphabetical. So `names: ["provider", ...]` puts "Providers" on top,
 * while anything matched by `prefixes`/`test` (not in `names`) sorts after, A→Z.
 */
function byDeclaredOrder(names?: NameRule[]) {
  const keys = names?.map(nameKey);
  const rank = (name: string) => {
    const i = keys?.indexOf(name) ?? -1;
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return (a: AnyResourceDescriptor, b: AnyResourceDescriptor) =>
    rank(a.name) - rank(b.name) || a.label.plural.localeCompare(b.label.plural);
}

/** Group a resource belongs to (first match, else OTHER). */
export function groupOf(name: string): MenuGroup {
  return MENU_GROUPS.find((g) => matches(g, name)) ?? OTHER_GROUP;
}

export function groupByKey(key?: string): MenuGroup | undefined {
  if (!key) return undefined;
  if (key === OTHER_GROUP.key) return OTHER_GROUP;
  return MENU_GROUPS.find((g) => g.key === key);
}

export interface GroupedResources {
  group: MenuGroup;
  items: AnyResourceDescriptor[];
}

/** All non-empty groups (in display order) with their nav resource descriptors. */
export function groupedResources(): GroupedResources[] {
  const navItems = allResources().filter((d) => d.nav !== false);
  const byKey = new Map<string, AnyResourceDescriptor[]>();
  for (const d of navItems) {
    const key = groupOf(d.name).key;
    const arr = byKey.get(key) ?? [];
    arr.push(d);
    byKey.set(key, arr);
  }
  return [...MENU_GROUPS, OTHER_GROUP]
    .filter((g) => byKey.has(g.key))
    .map((g) => ({
      group: g,
      items: (byKey.get(g.key) ?? []).sort((a, b) => a.label.plural.localeCompare(b.label.plural)),
    }));
}

/** Resources within a single group (in display order). */
export function resourcesOfGroup(key?: string): AnyResourceDescriptor[] {
  if (!key) return [];
  return groupedResources().find((g) => g.group.key === key)?.items ?? [];
}

export interface SubgroupedResources {
  label: string;
  icon?: MenuGroup["icon"];
  items: AnyResourceDescriptor[];
  /** The subgroup's own screens, listed with its resources (`SubGroup.screens`). */
  screens?: ScreenRule[];
  /** The keys its `names` declare, in order: a resource or a screen named here takes that place. */
  order?: string[];
}

/**
 * Partition a group's resources into its curated sub-groups (first match wins),
 * with a trailing "Other" bucket for anything unmatched. Returns only non-empty
 * buckets (a subgroup with screens of its own counts) in declared order ("Other" last). A group with no `subgroups` yields a
 * single bucket of all its items, so flat groups flow through the same API.
 *
 * Permission-agnostic (like `resourcesOfGroup`) — callers filter as needed.
 */
export function subgroupedResources(key?: string): SubgroupedResources[] {
  const items = resourcesOfGroup(key); // already sorted by label.plural
  const group = groupByKey(key);

  if (!group?.subgroups?.length) {
    // Flat group: order by the group's own declared `names`.
    return items.length
      ? [
          {
            label: group?.label ?? "",
            icon: group?.icon,
            items: [...items].sort(byDeclaredOrder(group?.names)),
            order: group?.names?.map(nameKey),
          },
        ]
      : [];
  }

  const subs = group.subgroups;
  const buckets = subs.map((s) => ({
    label: s.label,
    icon: s.icon,
    names: s.names,
    items: [] as AnyResourceDescriptor[],
    screens: s.screens,
    order: s.names?.map(nameKey),
  }));
  const fallback: AnyResourceDescriptor[] = [];

  for (const d of items) {
    const idx = subs.findIndex((s) => matches(s, d.name));
    if (idx === -1) fallback.push(d);
    else buckets[idx].items.push(d);
  }

  // Each bucket follows its subgroup's declared `names` order, then alphabetical.
  for (const b of buckets) b.items.sort(byDeclaredOrder(b.names));

  // A subgroup of screens alone is kept: it has something to open.
  const result: SubgroupedResources[] = buckets
    .filter((b) => b.items.length > 0 || (b.screens?.length ?? 0) > 0)
    .map(({ names: _names, ...b }) => b);
  if (fallback.length)
    result.push({ label: t("shell.menu.other"), icon: OTHER_GROUP.icon, items: fallback });
  return result;
}

/** Active group for a pathname: `/g/<key>` → that key; `/<resource>` → its group. */
export function activeGroupKey(pathname: string): string | undefined {
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] === "g") return segments[1];
  if (segments[0]) return groupOf(segments[0]).key;
  return undefined;
}
