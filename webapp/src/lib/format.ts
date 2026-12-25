import dayjs, { type Dayjs } from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import { CURRENCY, LOCALE } from "@/lib/config";
import { getLocale, type Locale, t } from "@/lib/i18n/core";

dayjs.extend(relativeTime);
dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * The time zone every date on screen is written in. Instants are stored and exchanged in UTC; a store reads
 * them in its own zone, whatever zone the browser is in. It starts as the browser's zone, and a webapp whose
 * store has one sets it once at startup with `setTimezone("Asia/Jakarta")`.
 */
const browserZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

let zone = browserZone();

/** Whether the platform knows `tz` as an IANA zone name ("Asia/Jakarta"). */
function isZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Read every date in `tz` from now on. An unknown name is ignored and the current zone stays. */
export function setTimezone(tz: string | null | undefined): void {
  zone = tz && isZone(tz) ? tz : zone;
}

/** The zone dates are read in: the one given to `setTimezone`, else the browser's. */
export const getTimezone = (): string => zone;

/** Back to the browser's zone (tests, and a webapp that clears its store setting). */
export function resetTimezone(): void {
  zone = browserZone();
}

/** An offset or `Z` at the end of an ISO string: it names an instant, not a wall-clock reading. */
const HAS_OFFSET = /[T ]\d{2}:\d{2}.*(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

/**
 * A value as a moment in the store's zone. An instant (a `Date`, or an ISO string with `Z` or an offset) is
 * converted to the zone; a string with neither (a stored date such as "2026-09-01") is already a wall-clock
 * reading, so it is kept as written and never shifted by a zone it does not carry.
 */
export function inStoreZone(value: string | Date): Dayjs {
  if (typeof value === "string" && !HAS_OFFSET.test(value) && DATE_TIME.test(value)) {
    return dayjs.tz(value, zone);
  }
  return dayjs(value).tz(zone);
}

const DAY_FORMAT = "YYYY-MM-DD";

/** Today's date on the store's clock, "YYYY-MM-DD". */
export const zonedToday = (now: Date = new Date()): string => inStoreZone(now).format(DAY_FORMAT);

/** The instant a calendar day ("YYYY-MM-DD") starts on the store's clock. */
export const zonedDayStart = (day: string): Date => dayjs.tz(day.slice(0, 10), zone).toDate();

/**
 * The last instant of a calendar day on the store's clock: one millisecond before the next day starts. (`endOf("day")`
 * on a zoned date is read in the browser's zone and can land on another day.)
 */
export const zonedDayEnd = (day: string): Date => {
  const next = dayjs(day.slice(0, 10)).add(1, "day").format(DAY_FORMAT);
  return new Date(zonedDayStart(next).getTime() - 1);
};

/**
 * Centralized formatters. Locale and currency are configurable via env
 * (VITE_LOCALE / VITE_CURRENCY, see src/lib/config.ts) so a project can localize
 * once instead of scattering Intl options across the admin.
 */

// Cents only when an amount has them: "Rp 45.000", but a ledger total of
// 18.326.209.808,17 keeps its ",17" — rounding it would state a different sum. An amount with cents always writes
// both digits (12,50, never 12,5): Intl's "0 to 2 digits" would cut the trailing zero, so the two cases are two
// formats.
const wholeCurrency = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const centsCurrency = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const number = new Intl.NumberFormat(LOCALE);

const compactCurrency = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  notation: "compact",
  maximumFractionDigits: 1,
});

/** 15000 -> "$15,000"; 12.5 -> "$12.50" (depends on locale/currency) */
export function formatCurrency(value: number | null | undefined): string {
  if (value == null) return "-";
  // Whole after rounding to cents: no cents are written. Anything else is written with both digits.
  return (Math.round(value * 100) % 100 === 0 ? wholeCurrency : centsCurrency).format(value);
}

const currencies = new Map<string, { whole: Intl.NumberFormat; cents: Intl.NumberFormat }>();

/**
 * An amount in the currency it was given in: 15000 "IDR" -> "Rp 15.000", 12.5 "USD" -> "US$12,50" (the marks follow
 * the app's locale). For a figure that carries its own currency (a total owed per currency, a payout in a foreign
 * currency), where `formatCurrency` would write it in the app's. A blank code, or one the platform does not know,
 * reads as the app's own currency. Cents are written under the same rule as `formatCurrency`.
 */
export function formatCurrencyIn(
  value: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (value == null) return "-";
  const code = currency?.trim().toUpperCase();
  if (!code || code === CURRENCY.toUpperCase()) return formatCurrency(value);
  let formats = currencies.get(code);
  if (!formats) {
    try {
      formats = {
        whole: new Intl.NumberFormat(LOCALE, {
          style: "currency",
          currency: code,
          minimumFractionDigits: 0,
          maximumFractionDigits: 0,
        }),
        cents: new Intl.NumberFormat(LOCALE, {
          style: "currency",
          currency: code,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      };
    } catch {
      return formatCurrency(value);
    }
    currencies.set(code, formats);
  }
  return (Math.round(value * 100) % 100 === 0 ? formats.whole : formats.cents).format(value);
}

/** 1234567890 -> "Rp 1,2 M" / "$1.2B": a company-sized total where its digits would not fit. */
export function formatCompactCurrency(value: number | null | undefined): string {
  if (value == null) return "-";
  return compactCurrency.format(value);
}

const compactNumbers = new Map<Locale, Intl.NumberFormat>();

/**
 * An amount written short in the interface's language, with no space before its unit: 43000 -> "43rb" in
 * Indonesian, "43K" in English; 1250000 -> "1,3jt" / "1.3M". Under a thousand it is written whole.
 */
function compactAmount(value: number): string {
  const locale = getLocale();
  let format = compactNumbers.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    compactNumbers.set(locale, format);
  }
  return format
    .formatToParts(value)
    .filter((part) => !(part.type === "literal" && part.value.trim() === ""))
    .map((part) => part.value)
    .join("");
}

const DIGIT_PARTS = new Set(["integer", "group", "decimal", "fraction", "minusSign"]);

/**
 * A range of amounts as a list cell shows it: the currency once and both ends short, so it fits beside the
 * other columns. 43000 to 80000 reads "Rp 43rb – 80rb" in Indonesian and "Rp 43K – 80K" in English (the
 * currency mark follows `LOCALE`, the short units the interface's language). One amount, or two that are the
 * same, is written in full ("Rp 62.000"); so are two ends that would read alike when short (43000 and 43040).
 */
export function formatMoneyRange(low: number, high: number): string {
  if (low === high) return formatCurrency(low);
  const from = compactAmount(low);
  const to = compactAmount(high);
  if (from === to) return `${formatCurrency(low)} – ${formatNumber(high)}`;
  // The currency's own parts around the digits ("Rp" and its space before, "€" after), kept as `LOCALE` writes them.
  const parts = wholeCurrency.formatToParts(low);
  const first = parts.findIndex((part) => DIGIT_PARTS.has(part.type));
  let last = first;
  while (last + 1 < parts.length && DIGIT_PARTS.has(parts[last + 1].type)) last++;
  const before = parts
    .slice(0, Math.max(first, 0))
    .map((part) => part.value)
    .join("");
  const after = parts
    .slice(last + 1)
    .map((part) => part.value)
    .join("");
  return `${before}${t("table.money.range", { from, to })}${after}`;
}

/** 1500.5 -> "1,500.5" (depends on locale) */
export function formatNumber(value: number | null | undefined): string {
  if (value == null) return "-";
  return number.format(value);
}

/**
 * A count that fits a small badge: as is up to 999, then thousands and millions with one decimal, cut (never
 * rounded up, so the figure never claims more than there is) and written in the language's own way:
 * 5,840 reads "5.8k" in English and "5,8rb" in Indonesian.
 */
export function formatCompactCount(value: number): string {
  if (value < 1000) return formatNumber(value);
  const million = value >= 1_000_000;
  const scaled = Math.floor((value / (million ? 1_000_000 : 1000)) * 10) / 10;
  const n = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(scaled);
  return t(million ? "list.count.million" : "list.count.thousand", { n });
}

/** ISO string -> "02 Jun 2026, 14:30" */
export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return inStoreZone(iso).format("DD MMM YYYY, HH:mm");
}

/** ISO string -> "02 Jun 2026" */
export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return inStoreZone(iso).format("DD MMM YYYY");
}

/** A time of day without seconds: "07:58:00" or an ISO instant -> "07:58". */
export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return "-";
  if (typeof value === "string" && /^\d{2}:\d{2}/.test(value)) return value.slice(0, 5);
  const d = inStoreZone(value);
  return d.isValid() ? d.format("HH:mm") : "-";
}

/**
 * Dates read in the interface's language (English) with day before month, the
 * way every screen already writes them; numbers and money follow `LOCALE`.
 * Every date a screen shows goes through one of these, never a per-call
 * `toLocaleDateString(…)`, so no two screens can disagree on a separator or a
 * month name.
 */

/** "Monday 5 October 2026" */
export function formatLongDate(value: string | Date | null | undefined): string {
  if (!value) return "-";
  return inStoreZone(value).format("dddd D MMMM YYYY");
}

/** "Monday 5 October" — today's line where the year goes without saying. */
export function formatWeekdayDate(value: string | Date | null | undefined): string {
  if (!value) return "-";
  return inStoreZone(value).format("dddd D MMMM");
}

/** "Mon 5 Oct, 08:00" — when something happened, within the week or two on screen. */
export function formatDayTime(value: string | Date | null | undefined): string {
  if (!value) return "-";
  return inStoreZone(value).format("ddd D MMM, HH:mm");
}

/** "Oct" */
export function formatMonthShort(value: string | Date | null | undefined): string {
  if (!value) return "-";
  return inStoreZone(value).format("MMM");
}

/** A day inside a month's table: "2026-09-01" -> "Tue, 01 Sep". */
export function formatDay(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return inStoreZone(iso).format("ddd, DD MMM");
}

/**
 * Fields whose numbers are labels, not quantities — a year, a month, a
 * document number. Grouping their digits turns 2026 into "2.026".
 */
export const isLabelNumberField = (field: string): boolean =>
  /(^|_)(year|month|day|week|number|no|code|seq|sequence|step_no|round)$/i.test(field);

/**
 * ISO string -> "2 hours ago" ("2 jam lalu"). A moment less than a minute ago is "a few seconds ago" ("Baru saja"),
 * whatever the platform's own rounding would say.
 */
export function formatRelative(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  const at = dayjs(iso);
  const seconds = dayjs().diff(at, "second");
  if (seconds >= 0 && seconds < 60) return t("shared.time.justNow");
  return at.fromNow();
}

// ── Store-zone date and time input ──────────────────────────────────────────

const INPUT_FORMAT = "YYYY-MM-DDTHH:mm";

/**
 * A UTC instant as the value of a `datetime-local` field, in the store's zone: "2026-11-19T03:00:00Z" in
 * Asia/Jakarta is "2026-11-19T10:00". Blank for none or for a value that is not a date.
 */
export function toZonedInput(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const at = inStoreZone(iso);
  return at.isValid() ? at.format(INPUT_FORMAT) : "";
}

/**
 * What a person typed in a `datetime-local` field, read as the store's wall-clock time, as a UTC instant with
 * a `Z`: "2026-11-19T10:00" in Asia/Jakarta is "2026-11-19T03:00:00.000Z". Null for blank or unreadable text.
 * A wall-clock time that never happens (a spring-forward gap) is moved forward by the zone's rules.
 */
export function fromZonedInput(local: string | null | undefined): string | null {
  if (!local) return null;
  const at = dayjs.tz(local, zone);
  return at.isValid() ? at.toISOString() : null;
}

/** Indonesia's three zones go by their own names; everywhere else is the platform's short name. */
const ID_ZONES: Record<string, string> = {
  "Asia/Jakarta": "WIB",
  "Asia/Pontianak": "WIB",
  "Asia/Makassar": "WITA",
  "Asia/Jayapura": "WIT",
};

/**
 * A short label for a zone, to sit beside a time: WIB, WITA or WIT for the Indonesian zones, else the
 * platform's abbreviation at that moment ("PST", "GMT+9"). Defaults to the store's zone.
 */
export function zoneLabel(tz: string = zone, at: Date = new Date()): string {
  const own = ID_ZONES[tz];
  if (own) return own;
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
        .formatToParts(at)
        .find((p) => p.type === "timeZoneName")?.value ?? tz
    );
  } catch {
    return tz;
  }
}
