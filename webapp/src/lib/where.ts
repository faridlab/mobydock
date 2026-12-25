/**
 * A filter carried in a URL, so a number on one screen can open the rows behind
 * it on another.
 *
 * The list screen holds its filters in component state, which is right for
 * filters a person sets there: they are part of looking at a list, not part of
 * naming one. But an overview says "nine invoices are more than sixty days
 * overdue", and the only useful thing to do with that sentence is open those
 * nine. That link has to carry the condition, and a link is a URL.
 *
 * The encoding is deliberately the same vocabulary the API already speaks
 * (`docs/search.md` §1) rather than a second one: a clause is `field:op:value`,
 * clauses are joined by `;`, and the op is passed to the wire verbatim. Nothing
 * translates, so a clause that works here works on the endpoint, an operator this
 * file has never heard of still travels correctly, and the condition stays
 * legible in the address bar — which is the point of showing it on the screen.
 *
 * Pure and React-free, so both the link builder (`paths.list`) and the screen
 * that reads it can use it, and so the round trip is unit-testable.
 */

import type { FilterSpec } from "@/crud/types";
import { inStoreZone } from "@/lib/format";

/** Separates clauses; `:` separates a clause's three parts. */
const CLAUSE = ";";
const PART = ":";

/**
 * Characters that cannot appear in an encoded part.
 *
 * THE LIMIT THIS DECLARES, AND WHY IT IS A LIMIT RATHER THAN AN ESCAPE
 *
 * The obvious move is to percent-encode each part so any value survives. It does
 * not work here, because this string makes a round trip through the router,
 * which decodes a search value on the way in and re-encodes it on the way out
 * with its own rules. An escape that one layer undoes and another re-applies
 * differently is an escape that works until it doesn't, and the failure is a
 * filter that silently matches the wrong rows.
 *
 * So the format carries no escape and declares what it cannot carry instead. A
 * field name is an identifier and an operator is a keyword, so neither can
 * contain these; the values an overview filters on are enum tokens, ISO dates,
 * numbers and comma-separated lists of those, and none of them can either. A
 * spec that tries is caught by `overviews.contract.test.ts` at build time rather
 * than by somebody reading a wrong number.
 *
 * A future caller that needs to filter on free text needs a different carrier —
 * not a cleverer separator.
 */
const UNSAFE = /[;:%&#?=+]/;

/** True when a part can travel in a `where=` token unambiguously. */
export function isSafeWherePart(part: string): boolean {
  return !UNSAFE.test(part);
}

/**
 * Encode filters for a URL.
 *
 * Returns undefined for an empty list, so a caller can build a path without
 * emitting a bare `?where=`. A part carrying an unsafe character is dropped
 * rather than mangled: a missing condition shows too many rows, which is
 * visible, where a truncated one shows the wrong ones, which is not.
 */
export function encodeWhere(filters: readonly FilterSpec[]): string | undefined {
  const safe = filters.filter(
    (f) => isSafeWherePart(f.field) && isSafeWherePart(f.op) && isSafeWherePart(f.value),
  );
  if (safe.length === 0) return undefined;
  return safe.map((f) => [f.field, f.op, f.value].join(PART)).join(CLAUSE);
}

/**
 * Decode what `encodeWhere` wrote.
 *
 * Total: a malformed clause is dropped rather than thrown on. This value comes
 * from a URL, which means it comes from a bookmark, a pasted link, or a link
 * written before a field was renamed — none of which should be able to break the
 * screen. A dropped clause shows more rows than intended, which the screen makes
 * visible; a thrown error shows none and explains nothing.
 */
export function decodeWhere(raw: string | undefined | null): FilterSpec[] {
  if (!raw) return [];
  const out: FilterSpec[] = [];
  for (const clause of raw.split(CLAUSE)) {
    const parts = clause.split(PART);
    if (parts.length !== 3) continue;
    const [field, op, value] = parts;
    // An empty field or op cannot produce a filter; an empty VALUE can, because
    // `isnull` carries a placeholder rather than a real one.
    if (!field || !op) continue;
    out.push({ field, op, value });
  }
  return out;
}

/**
 * Resolve the date tokens an authored filter may carry.
 *
 * An overview spec is written once and read every day, so "overdue" cannot be a
 * literal date — it has to mean "before today, whenever today is". The tokens
 * are the smallest set the specs actually need:
 *
 *   `@today`            today, as `YYYY-MM-DD`
 *   `@today-14d`        fourteen days ago     (`d` days, `m` months, `y` years)
 *   `@today+7d`         a week from today
 *   `@month-start`      the first of this month
 *   `@year`             this year as a number, for a year column
 *   `@month`            this month as 1..12, for a month column
 *
 * Anything without a leading `@` is returned untouched, so a literal value never
 * has to be escaped.
 */
export function resolveToken(value: string, now: Date = new Date()): string {
  if (!value.startsWith("@")) return value;

  if (value === "@year") return String(now.getFullYear());
  if (value === "@month") return String(now.getMonth() + 1);
  if (value === "@month-start") return iso(new Date(now.getFullYear(), now.getMonth(), 1));
  if (value === "@month-end") return iso(new Date(now.getFullYear(), now.getMonth() + 1, 0));

  const m = /^@today(?:([+-])(\d+)([dmy]))?$/.exec(value);
  // An unrecognised token is returned as written rather than silently becoming
  // today: a wrong date that looks plausible is worse than one that is visibly
  // not a date, and the spec test rejects tokens this function cannot resolve.
  if (!m) return value;

  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (m[1]) {
    const n = Number(m[2]) * (m[1] === "-" ? -1 : 1);
    if (m[3] === "d") d.setDate(d.getDate() + n);
    else if (m[3] === "m") d.setMonth(d.getMonth() + n);
    else d.setFullYear(d.getFullYear() + n);
  }
  return iso(d);
}

/**
 * The instant tokens, resolved when the list reads and not when the link is built: an instant holds `:`, which the
 * link cannot carry, and "now" should mean the moment of reading.
 *
 *   `@now`               this moment
 *   `@in3d`              three days from this moment
 *   `@day-2026-11-01`    the start of that day on the store's clock
 *   `@dayend-2026-11-01` the end of that day (the start of the next one)
 *
 * Each becomes a UTC instant. `conditions: [{ field: "ends_at", op: "lt", value: "@in3d" }]`.
 */
const INSTANT = /^@(?:now|in(\d+)d|(day|dayend)-(\d{4}-\d{2}-\d{2}))$/;

const DAY_MS = 86_400_000;

function resolveInstant(value: string, now: Date): string {
  const m = INSTANT.exec(value);
  if (!m) return value;
  const [, days, edge, day] = m;
  let at: Date;
  if (day) {
    const start = inStoreZone(`${day}T00:00:00`);
    at = (edge === "dayend" ? start.add(1, "day") : start).toDate();
  } else {
    at = new Date(now.getTime() + Number(days ?? 0) * DAY_MS);
  }
  return at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Resolve the instant tokens of a filter list, leaving every other value alone. */
export function resolveInstants(filters: readonly FilterSpec[], now = new Date()): FilterSpec[] {
  return filters.map((f) => ({ ...f, value: resolveInstant(f.value, now) }));
}

/** True when a value is a token this module knows how to resolve. Used by the
 *  spec test to fail the build on `@yesterday` rather than let it reach a URL. */
export function isResolvableToken(value: string): boolean {
  if (!value.startsWith("@")) return true;
  return (
    ["@year", "@month", "@month-start", "@month-end"].includes(value) ||
    INSTANT.test(value) ||
    /^@today(?:[+-]\d+[dmy])?$/.test(value)
  );
}

/** Resolve every token in a filter list, leaving literals alone. */
export function resolveFilters(filters: readonly FilterSpec[], now?: Date): FilterSpec[] {
  return filters.map((f) => ({ ...f, value: resolveToken(f.value, now) }));
}

/** Local calendar date as `YYYY-MM-DD`. Built from the local parts rather than
 *  `toISOString`, which converts to UTC and lands on the wrong day for anyone
 *  east of Greenwich in the evening. */
function iso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
