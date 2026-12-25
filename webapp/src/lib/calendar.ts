import dayjs from "dayjs";
import { getLocale, type Locale } from "@/lib/i18n/core";

/**
 * How the date pickers' calendars read in the interface's language.
 *
 * Pure and React-free; `AppDatesProvider` hands these to Mantine's dates.
 */

/**
 * The weekday a calendar starts on in a language: dayjs's own `weekStart` for it (Monday in Indonesian), else Monday,
 * so a language without its own rule keeps the date pickers' long-standing Monday start.
 */
export function firstDayOfWeek(locale: Locale): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const ls = (dayjs as unknown as { Ls: Record<string, { weekStart?: number } | undefined> }).Ls;
  return (ls[locale]?.weekStart ?? 1) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/**
 * A weekday's heading above a calendar's columns. English keeps the two letters ("Mo Tu We"); a language whose
 * two-letter forms are not what people read ("Mg Sn Sl" for Indonesian) takes the three-letter names
 * ("Min Sen Sel").
 */
export function weekdayLabel(day: string): string {
  return dayjs(day).format(getLocale() === "en" ? "dd" : "ddd");
}
