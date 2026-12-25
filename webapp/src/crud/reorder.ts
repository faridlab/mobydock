/**
 * PUTTING A RESOURCE'S RECORDS IN ORDER BY DRAGGING THEM.
 *
 * A resource whose records carry their place in a number field (a menu's entries, a store's banners) declares
 * `reorder` (`ReorderSpec`), and its list offers an ordering mode instead of a number to type: the records are
 * dragged into place, and each one whose place changed gets its new number. This module is the pure part: which
 * numbers the records end up with, and which writes that takes.
 */

/** How a resource keeps its order, and how a record's new place is written. */
export interface ReorderSpec {
  /** The number field that holds a record's place; lower comes first. */
  field: string;
  /**
   * The verb a new place is written with: `patch` (the default) sends only the field; `put` sends the update the
   * service takes when it has no partial update.
   */
  method?: "patch" | "put";
  /**
   * The body one record's new place is written with, for a service that wants more than the field (one whose
   * update replaces the whole record). Absent: `{ [field]: value }`.
   */
  body?: (row: Record<string, unknown>, value: number) => Record<string, unknown>;
  /**
   * Writes a whole level's order in one call, for a service with an endpoint that takes the records' ids in their
   * new order: `ids` are the records of one level (the siblings under `parent`, null at the top, always null for a
   * flat list), first to last. One call lands or is refused as a whole, so nothing is written back after a refusal,
   * and the service renumbers the level, so the list reads again afterwards. Absent: each changed record is
   * written on its own (`method`, `body`).
   */
  writeLevel?: (ids: readonly string[], level: { parent: string | null }) => Promise<unknown>;
}

/** One record whose place changes: its number before and after. */
export interface PlaceChange {
  id: string;
  from: number;
  to: number;
}

/** A record's place as a number, or null when it holds none. */
export function placeOf(row: Record<string, unknown>, field: string): number | null {
  const v = row[field];
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * Rows in the order their places say, lowest first. Rows without a place go last, and rows with the same place
 * keep the order they came in, so a list read twice reads the same.
 */
export function byPlace<R extends Record<string, unknown>>(rows: readonly R[], field: string): R[] {
  return rows
    .map((row, i) => ({ row, i, at: placeOf(row, field) }))
    .sort((a, b) => {
      if (a.at === null && b.at === null) return a.i - b.i;
      if (a.at === null) return 1;
      if (b.at === null) return -1;
      return a.at - b.at || a.i - b.i;
    })
    .map((x) => x.row);
}

/**
 * The numbers a set of records can be placed at. Their own numbers, lowest first, when every record has one and no
 * two share it: a move then rewrites only the records between where the moved one was and where it went. Otherwise
 * (two records at 0, a record with none) the order the numbers give is not a real order, and the records are
 * numbered afresh from 0.
 */
export function slotsOf(places: readonly (number | null)[]): number[] {
  const known = places.filter((p): p is number => p !== null);
  const distinct = new Set(known);
  if (known.length === places.length && distinct.size === known.length) {
    return [...known].sort((a, b) => a - b);
  }
  return places.map((_, i) => i);
}

/**
 * The writes a new order takes: each record in `nextIds` gets the slot at its new index, and only a record whose
 * number changes is written. A drop that leaves the order as it was takes no write at all.
 *
 * `rows` are the records as they are now (any order); `nextIds` is the new order of the same ids.
 */
export function planReorder(
  rows: readonly Record<string, unknown>[],
  nextIds: readonly string[],
  field: string,
): PlaceChange[] {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const current = byPlace(
    nextIds.map((id) => byId.get(id)).filter((r): r is Record<string, unknown> => Boolean(r)),
    field,
  );
  const slots = slotsOf(current.map((r) => placeOf(r, field)));
  const changes: PlaceChange[] = [];
  nextIds.forEach((id, i) => {
    const row = byId.get(id);
    if (!row || i >= slots.length) return;
    const from = placeOf(row, field);
    const to = slots[i] as number;
    if (from !== to) changes.push({ id, from: from ?? to, to });
  });
  return changes;
}

/** The rows with the changes applied to their place field; rows not changed are the same objects. */
export function withPlaces<R extends Record<string, unknown>>(
  rows: readonly R[],
  changes: readonly PlaceChange[],
  field: string,
): R[] {
  const to = new Map(changes.map((c) => [c.id, c.to]));
  return rows.map((r) => (to.has(String(r.id)) ? { ...r, [field]: to.get(String(r.id)) } : r));
}

/** The changes that put the rows back: each written record's number returns to what it was. */
export const undoOf = (changes: readonly PlaceChange[]): PlaceChange[] =>
  changes.map((c) => ({ id: c.id, from: c.to, to: c.from }));
