import type { Locale } from "@/lib/i18n/core";

/**
 * A date a person typed into a date field, read in the order their language writes dates, as `YYYY-MM-DD`; `null`
 * for text that names no real day.
 *
 * Numbers alone are ambiguous: "03/02/1990" is 3 February in Indonesian and March 2 in American English. The date
 * picker's own fallback hands such text to the browser, which always reads it month-first, so an Indonesian reader
 * who typed a birth date got another day stored. Here:
 *
 * - `YYYY-MM-DD` (and a year typed first, `1990/02/03`) is read the same in every language.
 * - Three numbers with a four-digit year last are day-first in Indonesian (`id`) and month-first in English (`en`).
 *   `/`, `-`, `.` and spaces all separate them.
 * - A month written as a word ("3 Feb 1990", "3 Februari 1990", "Feb 3, 1990"), in English or Indonesian, is read
 *   in any language: the word says which number is the month.
 * - Anything else, a two-digit year, or a day the calendar does not have (31 February) is not a date: the field
 *   keeps what it held rather than storing a guess.
 */
export function parseTypedDate(text: string, locale: Locale): string | null {
  const value = text.trim().toLowerCase();
  if (!value) return null;

  const numbers = value.match(/^(\d{1,4})[\s/.-]+(\d{1,2})[\s/.-]+(\d{1,4})$/);
  if (numbers) {
    const [, a, b, c] = numbers;
    if (a.length === 4) return day(Number(a), Number(b), Number(c));
    if (c.length !== 4) return null;
    return locale === "id"
      ? day(Number(c), Number(b), Number(a))
      : day(Number(c), Number(a), Number(b));
  }

  // A month in words: "3 feb 1990", "3 februari 1990", "feb 3, 1990", "februari 3 1990".
  const dayFirst = value.match(/^(\d{1,2})[\s.-]+([a-z]+)\.?[\s,.-]+(\d{4})$/);
  if (dayFirst) {
    const month = monthOf(dayFirst[2]);
    return month ? day(Number(dayFirst[3]), month, Number(dayFirst[1])) : null;
  }
  const monthFirst = value.match(/^([a-z]+)\.?[\s.-]+(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+(\d{4})$/);
  if (monthFirst) {
    const month = monthOf(monthFirst[1]);
    return month ? day(Number(monthFirst[3]), month, Number(monthFirst[2])) : null;
  }
  return null;
}

/** The day as `YYYY-MM-DD` when the calendar has it (no 31 February, no 29 February outside a leap year). */
function day(year: number, month: number, date: number): string | null {
  if (year < 1000 || month < 1 || month > 12 || date < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (date > last) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
}

// Month names and their usual short forms, English and Indonesian.
const MONTHS: readonly (readonly string[])[] = [
  ["jan", "january", "januari"],
  ["feb", "february", "februari", "pebruari"],
  ["mar", "march", "maret"],
  ["apr", "april"],
  ["may", "mei"],
  ["jun", "june", "juni"],
  ["jul", "july", "juli"],
  ["aug", "august", "agu", "agt", "agus", "agustus"],
  ["sep", "sept", "september"],
  ["oct", "october", "okt", "oktober"],
  ["nov", "november", "nop", "nopember"],
  ["dec", "december", "des", "desember"],
];

function monthOf(word: string): number | null {
  const i = MONTHS.findIndex((names) => names.includes(word));
  return i === -1 ? null : i + 1;
}
