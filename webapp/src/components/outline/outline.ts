/**
 * The rules of a two-level ordered list, with no screen in them: items, each of which may hold a list of
 * children one level down. Every function takes the list and returns the new one; a change that is refused
 * (a limit reached, a move with nowhere to go) returns the same list it was given, so a caller can tell "nothing
 * happened" by comparing references.
 */

/** What the editor needs to know about an item: a stable id, and children when it is a group. */
export interface OutlineNode<T> {
  id: string;
  /** Present (even empty) on a group; absent on a plain item. Children never have children of their own. */
  children?: T[];
}

export type OutlineLevel = "top" | "child";

export interface OutlineLimits {
  /** The most top-level entries, groups included. */
  maxItems?: number;
  /** The most of those top-level entries that may be groups. */
  maxGroups?: number;
  /** The most children one group holds. */
  maxChildren?: number;
  /** Whether groups exist at all. `false` makes the list one flat level. Default true. */
  allowChildren?: boolean;
}

/** Where a moved item lands: the top level (`parentId` null) or inside a group, at `index` (the end if left out). */
export interface OutlineTarget {
  parentId: string | null;
  index?: number;
}

export interface OutlineFound<T> {
  item: T;
  level: OutlineLevel;
  /** Its place among its siblings, from 0. */
  index: number;
  /** The group it sits in, or null at the top level. */
  parentId: string | null;
}

const room = (count: number, max: number | undefined) => max === undefined || count < max;

/** Whether `item` is a group: it carries a children list, even an empty one. */
export const isGroup = <T extends OutlineNode<T>>(item: T): boolean => item.children !== undefined;

export function findItem<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
): OutlineFound<T> | null {
  for (const [index, item] of items.entries()) {
    if (item.id === id) return { item, level: "top", index, parentId: null };
    const at = item.children?.findIndex((c) => c.id === id) ?? -1;
    if (at >= 0)
      return {
        item: (item.children as T[])[at] as T,
        level: "child",
        index: at,
        parentId: item.id,
      };
  }
  return null;
}

/** How many of the top-level entries are groups. */
export const groupCount = <T extends OutlineNode<T>>(items: readonly T[]): number =>
  items.filter(isGroup).length;

export const canAddItem = <T extends OutlineNode<T>>(
  items: readonly T[],
  limits: OutlineLimits = {},
) => room(items.length, limits.maxItems);

export const canAddGroup = <T extends OutlineNode<T>>(
  items: readonly T[],
  limits: OutlineLimits = {},
) =>
  limits.allowChildren !== false &&
  room(items.length, limits.maxItems) &&
  room(groupCount(items), limits.maxGroups);

export function canAddChild<T extends OutlineNode<T>>(
  items: readonly T[],
  groupId: string,
  limits: OutlineLimits = {},
): boolean {
  if (limits.allowChildren === false) return false;
  const group = items.find((i) => i.id === groupId);
  return !!group?.children && room(group.children.length, limits.maxChildren);
}

/** The list with `item` added at the top level, or the same list when the top level is full. */
export function addItem<T extends OutlineNode<T>>(
  items: readonly T[],
  item: T,
  limits: OutlineLimits = {},
): T[] {
  if (!canAddItem(items, limits)) return items as T[];
  return [...items, item];
}

/** The list with `item` added as a group (given an empty children list when it has none), or the same list. */
export function addGroup<T extends OutlineNode<T>>(
  items: readonly T[],
  item: T,
  limits: OutlineLimits = {},
): T[] {
  if (!canAddGroup(items, limits)) return items as T[];
  return [...items, { ...item, children: item.children ?? [] }];
}

/** The list with `child` added at the end of a group, or the same list when the group is full or unknown. */
export function addChild<T extends OutlineNode<T>>(
  items: readonly T[],
  groupId: string,
  child: T,
  limits: OutlineLimits = {},
): T[] {
  if (!canAddChild(items, groupId, limits)) return items as T[];
  const { children: _none, ...leaf } = child;
  return items.map((i) =>
    i.id === groupId ? { ...i, children: [...(i.children ?? []), leaf as T] } : i,
  );
}

/** The list without the item (a group goes with its children), or the same list when there is no such item. */
export function removeItem<T extends OutlineNode<T>>(items: readonly T[], id: string): T[] {
  if (!findItem(items, id)) return items as T[];
  return items
    .filter((i) => i.id !== id)
    .map((i) =>
      i.children?.some((c) => c.id === id)
        ? { ...i, children: i.children.filter((c) => c.id !== id) }
        : i,
    );
}

/** The list with one item changed: its fields merged with `patch`, or replaced by what `patch` returns. */
export function updateItem<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
  patch: Partial<T> | ((item: T) => T),
): T[] {
  const apply = (item: T): T => (typeof patch === "function" ? patch(item) : { ...item, ...patch });
  const touch = (item: T): T => (item.id === id ? apply(item) : item);
  return items.map((i) => {
    const next = touch(i);
    if (next !== i || !i.children?.some((c) => c.id === id)) return next;
    return { ...i, children: i.children.map(touch) };
  });
}

const moved = <U>(list: readonly U[], from: number, to: number): U[] => {
  const next = [...list];
  const [one] = next.splice(from, 1);
  next.splice(to, 0, one as U);
  return next;
};

/**
 * The siblings of one level in the order of `ids` (the top level when `parentId` is null). `ids` must name the
 * level's items exactly once each; anything else leaves the list as it was.
 */
export function reorderLevel<T extends OutlineNode<T>>(
  items: readonly T[],
  parentId: string | null,
  ids: readonly string[],
): T[] {
  const level =
    parentId === null ? items : (items.find((i) => i.id === parentId)?.children ?? null);
  if (!level || ids.length !== level.length) return items as T[];
  const byId = new Map(level.map((i) => [i.id, i]));
  const ordered = ids.map((id) => byId.get(id));
  if (ordered.some((i) => !i) || new Set(ids).size !== ids.length) return items as T[];
  if (ordered.every((i, n) => i === level[n])) return items as T[];
  const next = ordered as T[];
  return parentId === null
    ? next
    : items.map((i) => (i.id === parentId ? { ...i, children: next } : i));
}

/** The item one place up (`delta` -1) or down (+1) among its siblings; the end of a level stays where it is. */
export function moveBy<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
  delta: number,
): T[] {
  const found = findItem(items, id);
  if (!found) return items as T[];
  const level =
    found.parentId === null ? items : (items.find((i) => i.id === found.parentId)?.children ?? []);
  const to = Math.min(Math.max(found.index + delta, 0), level.length - 1);
  if (to === found.index) return items as T[];
  return reorderLevel(
    items,
    found.parentId,
    moved(level, found.index, to).map((i) => i.id),
  );
}

/** Whether `id` may move to `target` under `limits`; it never moves into itself or into where it already is. */
export function canMoveTo<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
  target: OutlineTarget,
  limits: OutlineLimits = {},
): boolean {
  const found = findItem(items, id);
  if (!found || found.parentId === target.parentId) return false;
  if (target.parentId === null)
    return found.level === "child" && room(items.length, limits.maxItems);
  // Into a group: only a plain item (a group with children would make a third level), and only where it fits.
  if (found.item.children?.length) return false;
  if (found.item.id === target.parentId) return false;
  return canAddChild(items, target.parentId, limits);
}

/**
 * The item moved into another group, or out of its group to the top level (two levels only: an item that holds
 * children stays at the top). Refused with the same list when the target is full, unknown or where the item
 * already is; to reorder within a level use `moveBy` or `reorderLevel`.
 */
export function moveTo<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
  target: OutlineTarget,
  limits: OutlineLimits = {},
): T[] {
  if (!canMoveTo(items, id, target, limits)) return items as T[];
  const found = findItem(items, id) as OutlineFound<T>;
  const without = removeItem(items, id);
  const { children: _empty, ...leaf } = found.item;
  if (target.parentId === null) {
    const next = [...without];
    next.splice(target.index ?? next.length, 0, leaf as T);
    return next;
  }
  return without.map((i) => {
    if (i.id !== target.parentId) return i;
    const kids = [...(i.children ?? [])];
    kids.splice(target.index ?? kids.length, 0, leaf as T);
    return { ...i, children: kids };
  });
}

/** Every place `id` may move to, for a menu: the top level first, then each other group, in order. */
export function moveTargets<T extends OutlineNode<T>>(
  items: readonly T[],
  id: string,
  limits: OutlineLimits = {},
): OutlineTarget[] {
  const all: OutlineTarget[] = [
    { parentId: null },
    ...items.filter(isGroup).map((g) => ({ parentId: g.id })),
  ];
  return all.filter((target) => canMoveTo(items, id, target, limits));
}
