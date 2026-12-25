import type { FieldMeta } from "./types";

/** Where a record sits in time: a span (start and end) or a single day. */
export interface CalendarFields {
  start: string;
  end?: string;
  /** The fields hold a time of day too, not a date alone. */
  withTime: boolean;
}

/** Start/end pairs as the schemas name them, the most specific first. */
const PAIRS: readonly [string, string][] = [
  ["date_start", "date_end"],
  ["start_date", "end_date"],
  ["valid_from", "valid_to"],
  ["period_start", "period_end"],
  ["expected_start_date", "expected_end_date"],
  ["starts_at", "ends_at"],
  ["time_start", "time_end"],
];

/**
 * The fields that place a record on a calendar, or undefined when it has
 * none. A record with a start and an end is a span (a leave, a contract); one
 * with a single business date (a claim's expense date, a day's attendance) is
 * a day. Audit stamps (created_at, updated_at) are never a calendar's date.
 */
export function calendarFieldsOf(metas: readonly FieldMeta[]): CalendarFields | undefined {
  const byName = new Map(metas.map((m) => [m.name, m]));
  const isDate = (name: string) => byName.get(name)?.kind === "date";
  for (const [start, end] of PAIRS) {
    if (isDate(start) && isDate(end))
      return { start, end, withTime: byName.get(start)?.dateOnly === false };
  }
  const single = metas.find(
    (m) =>
      m.kind === "date" &&
      !/^(created|updated|deleted)_at$|^metadata/.test(m.name) &&
      (m.name === "date" || /_date$/.test(m.name)),
  );
  return single ? { start: single.name, withTime: single.dateOnly === false } : undefined;
}
