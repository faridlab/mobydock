/**
 * Where something that runs inside a window of dates stands right now: a banner, a campaign, a showcase, a
 * promotion. One reading for every screen, so the same dates and the same switch say the same word everywhere.
 *
 * - `off`: the person's own switch is off (or the record is void). Wins over the dates by default, since the switch
 *   is the first thing a person looks for.
 * - `ended`: the end has passed. The end itself counts as over.
 * - `scheduled`: the start is still to come.
 * - `live`: running. A window with no start, or no end, is open on that side.
 */
export type ScheduleState = "off" | "scheduled" | "live" | "ended";

/** What a record says about its window: instants as a product stores them, and whether its own switch is off. */
export interface ScheduleWindow {
  starts?: unknown;
  ends?: unknown;
  /** The record's own switch is off, or it is void; the state is `off` (unless `endedFirst` and its end has passed). */
  off?: boolean;
}

export interface ScheduleOptions {
  /** The moment to judge against, in epoch milliseconds or as a date; now by default. */
  now?: number | Date;
  /**
   * Reads an instant a product stores in its own form into epoch milliseconds, or `null` when it holds none. The
   * default reads a date, a number or a string `Date.parse` understands, and ignores the rest. A product whose
   * service sends "2026-11-26 03:00:00" meaning UTC supplies its own.
   */
  parse?: (value: unknown) => number | null;
  /**
   * Say `ended` for a record whose end has passed even when it is switched off. Off by default: a record switched off
   * reads `off` whatever its dates say.
   */
  endedFirst?: boolean;
}

/** An instant as epoch milliseconds, or `null` for an empty or unreadable value. */
export function readInstant(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Where a window stands at `now`; see {@link ScheduleState} for the order the rules apply in. */
export function scheduleState(
  window: ScheduleWindow,
  options: ScheduleOptions = {},
): ScheduleState {
  const parse = options.parse ?? readInstant;
  const at = options.now instanceof Date ? options.now.getTime() : (options.now ?? Date.now());
  const starts = parse(window.starts);
  const ends = parse(window.ends);
  const over = ends !== null && ends <= at;
  if (window.off && !(options.endedFirst && over)) return "off";
  if (over) return "ended";
  if (starts !== null && starts > at) return "scheduled";
  return "live";
}
