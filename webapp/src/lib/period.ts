import dayjs, { type Dayjs } from "dayjs";
import { inStoreZone } from "@/lib/format";

/**
 * The periods a home or a report page looks at, and the days they cover. Everything here is whole calendar days
 * written "YYYY-MM-DD" on the store's clock (`setTimezone`), so a period never shifts with the browser's zone.
 * A week starts on Monday.
 */

/** A day, week, month or year: the periods that are the current one or a past one. */
export type CalendarPeriod = "day" | "week" | "month" | "year";

/** The calendar periods, or a range the person picks. */
export type PeriodId = CalendarPeriod | "custom";

/** The days a person picked for a `custom` period; null until both are chosen. */
export type DayRange = [string | null, string | null];

/**
 * What the person chose: a period and, for a past one, a day inside it (`anchor`, null for the one running now),
 * or the two ends of a custom range.
 */
export interface PeriodSelection {
  period: PeriodId;
  anchor: string | null;
  range: DayRange;
}

/** The first and last day of a span, both included. */
export type Span = [string, string];

const iso = (d: Dayjs): string => d.format("YYYY-MM-DD");
const day = (value: string): Dayjs => dayjs(value.slice(0, 10));

/** Today on the store's clock, "YYYY-MM-DD". */
export const storeToday = (now: Date = new Date()): string => iso(inStoreZone(now));

/**
 * The day `offset` days from today on the store's clock ("YYYY-MM-DD"; 1 is tomorrow, -1 yesterday). The upper end
 * of a read that must cover today is `storeDay(1)`: counting a day from the browser's or UTC's date instead is
 * wrong for the hours when that date and the store's differ.
 */
export const storeDay = (offset: number, now: Date = new Date()): string =>
  iso(day(storeToday(now)).add(offset, "day"));

/** The selection that shows the period running now. */
export const currentPeriod = (period: PeriodId = "month"): PeriodSelection => ({
  period,
  anchor: null,
  range: [null, null],
});

/** The whole period holding `anchor`, ignoring today: its day, its week from Monday, its month or its year. */
function fullSpan(period: CalendarPeriod, anchor: string): Span {
  const a = day(anchor);
  if (period === "week") {
    const start = a.subtract((a.day() + 6) % 7, "day");
    return [iso(start), iso(start.add(6, "day"))];
  }
  if (period === "month") return [iso(a.startOf("month")), iso(a.endOf("month"))];
  if (period === "year") return [iso(a.startOf("year")), iso(a.endOf("year"))];
  return [iso(a), iso(a)];
}

/**
 * The days a period covers, from a day inside it. The end never passes `today`, so the current period is the days
 * so far (this month from the 1st up to today).
 */
export function periodRange(
  period: CalendarPeriod,
  anchor: string,
  today: string = storeToday(),
): Span {
  const [start, end] = fullSpan(period, anchor);
  return [start, end > today ? today : end];
}

/** Whether the period holding `anchor` is the one running today. */
export const isCurrentPeriod = (
  period: CalendarPeriod,
  anchor: string,
  today: string = storeToday(),
): boolean => fullSpan(period, anchor)[0] === fullSpan(period, today)[0];

/**
 * The day to anchor the period `delta` whole periods from the one holding `anchor` (-1 the one before, 1 the one
 * after). It answers null for the current period, never one after it: a period still to come has no figures.
 */
export function stepAnchor(
  period: CalendarPeriod,
  anchor: string | null,
  delta: number,
  today: string = storeToday(),
): string | null {
  const next = day(anchor ?? today).add(delta, period);
  const stepped = iso(next);
  return isCurrentPeriod(period, stepped, today) || stepped > today ? null : stepped;
}

/** The days a selection covers, or null while a custom range is missing an end. */
export function resolveSelection(
  selection: PeriodSelection,
  today: string = storeToday(),
): Span | null {
  if (selection.period === "custom") {
    const [from, to] = selection.range;
    if (!from || !to) return null;
    return from <= to ? [from, to] : [to, from];
  }
  return periodRange(selection.period, selection.anchor ?? today, today);
}

/** The number of days a span covers, both ends included. */
export const dayCount = ([start, end]: Span): number => day(end).diff(day(start), "day") + 1;

/**
 * The span a figure is compared with: the same days one period earlier. A period that is whole is set against the
 * whole period before it (all of October against all of September); one still running, or cut short, against the
 * same days of the one before it (the 1st to the 27th against the 1st to the 27th). A custom range, or any span
 * `period` is not given for, is set against the same number of days just before it.
 */
export function previousSpan(span: Span, period: PeriodId = "custom"): Span {
  const [start, end] = span;
  if (period === "custom") {
    const n = dayCount(span);
    return [iso(day(start).subtract(n, "day")), iso(day(start).subtract(1, "day"))];
  }
  const before = iso(day(start).subtract(1, period));
  const [, wholeEnd] = fullSpan(period, start);
  if (end === wholeEnd) return fullSpan(period, before);
  const [from] = fullSpan(period, before);
  return [from, iso(day(end).subtract(1, period))];
}

const MONTHS = (d: Dayjs): string => d.format("MMM");

/**
 * A span in words, in the language on screen: "27 Nov 2026", "1–27 Nov 2026", "28 Oct – 3 Nov 2026",
 * "Dec 2025 – Feb 2026". With `by` "month" the days are left out ("Jan – Nov 2026").
 */
export function spanLabel(first: string, last: string, by: "day" | "month" = "day"): string {
  const a = day(first);
  const b = day(last);
  if (by === "month") {
    if (a.isSame(b, "month")) return `${MONTHS(a)} ${a.year()}`;
    return a.year() === b.year()
      ? `${MONTHS(a)} – ${MONTHS(b)} ${b.year()}`
      : `${MONTHS(a)} ${a.year()} – ${MONTHS(b)} ${b.year()}`;
  }
  if (a.isSame(b, "day")) return `${a.date()} ${MONTHS(a)} ${a.year()}`;
  if (a.isSame(b, "month")) return `${a.date()}–${b.date()} ${MONTHS(b)} ${b.year()}`;
  if (a.year() === b.year())
    return `${a.date()} ${MONTHS(a)} – ${b.date()} ${MONTHS(b)} ${b.year()}`;
  return `${a.date()} ${MONTHS(a)} ${a.year()} – ${b.date()} ${MONTHS(b)} ${b.year()}`;
}

/** A span named by its own days, naming months alone when it is a year. */
export const spanWords = (span: Span, period: PeriodId = "custom"): string =>
  spanLabel(span[0], span[1], period === "year" ? "month" : "day");

/** One figure of one day. */
export interface DayFigure {
  date: string;
  value: number;
}

/** A run of days summed into one point of a trend: it starts on `date` and ends on `last`. */
export interface Bucket {
  date: string;
  last: string;
  value: number;
}

/**
 * How many days one point of a trend sums: a day each while the span is two months or less, else a week each, so a
 * year draws about fifty points that stay readable.
 */
export const bucketSize = (days: number): 1 | 7 => (days > 62 ? 7 : 1);

/** The days summed in runs of `size` from the first, the last run holding what is left. */
export function bucketDays(rows: readonly DayFigure[], size: number): Bucket[] {
  const out: Bucket[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const run = rows.slice(i, i + size);
    out.push({
      date: (run[0] as DayFigure).date,
      last: (run[run.length - 1] as DayFigure).date,
      value: run.reduce((sum, r) => sum + r.value, 0),
    });
  }
  return out;
}
