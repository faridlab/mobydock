import { CURRENCY, LOCALE } from "@/lib/config";

/**
 * Money held as an integer count of minor units ("cents", "sen"), with no floating-point arithmetic anywhere:
 * an amount is split, joined and compared as integers (BigInt where an amount could go beyond 2^53), and its text is
 * handed to `Intl` as an exact decimal string, never as a float.
 *
 * Two numbers describe a currency here, and they are not always the same:
 *
 * - `exponent`: how many minor units make one major unit, as a power of ten (2 → 100 per unit). This is how
 *   the stored integer is read. A service that keeps rupiah in hundredths has an exponent of 2.
 * - `decimals`: how many fraction digits the amount is written with by default (rupiah is written with none,
 *   dollars with two). Never above the exponent.
 *
 * An amount whose fraction is not zero is always written in full, whatever `decimals` says, so a screen never
 * states a sum the ledger does not hold (19_600_050 minor of rupiah reads "Rp 196.000,50", not "Rp 196.000").
 *
 * The pure layer under `MinorMoneyInput`; everything here is React-free.
 */

/** An amount in minor units: a safe integer. */
export type Minor = number;

export interface MoneyUnits {
  /** Minor units per major unit as a power of ten: 2 means 100 per unit. */
  exponent: number;
  /** Fraction digits written when the fraction is zero. */
  decimals: number;
}

export interface MinorOptions {
  /** The ISO currency code. The app's currency when left out. */
  currency?: string | null;
  /** A BCP-47 locale: it sets the grouping and decimal marks and where the symbol goes. The app's locale when left out. */
  locale?: string;
  /** Overrides the currency's own exponent (minor units per major unit, as a power of ten). */
  exponent?: number;
  /** Overrides the currency's own default fraction digits; never more than the exponent. */
  decimals?: number;
}

/**
 * Currencies the platform writes with fewer digits than their minor unit has (rupiah is written whole but
 * counted in hundredths). Listed so the exponent does not change with the browser's data.
 */
const WRITTEN_SHORT: Record<string, number> = {
  AFN: 2,
  ALL: 2,
  AMD: 2,
  IDR: 2,
  IQD: 3,
  KHR: 2,
  LAK: 2,
  LBP: 2,
  MMK: 2,
  RSD: 2,
  SOS: 2,
  SYP: 2,
  YER: 2,
};

const MAX_EXPONENT = 6;

const intExp = (n: number | undefined, fallback: number): number =>
  n !== undefined && Number.isInteger(n) && n >= 0 && n <= MAX_EXPONENT ? n : fallback;

function codeOf(currency?: string | null): string {
  const code = currency?.trim().toUpperCase();
  return code ? code : CURRENCY;
}

/** The platform's own fraction digits for a code; the app's currency for a code it does not know. */
function platformDigits(code: string): number {
  try {
    return (
      new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return platformDigits(CURRENCY);
  }
}

/** Exponent and default decimals of a currency ("IDR" → 2 and 0, "USD" → 2 and 2, "JPY" → 0 and 0, "KWD" → 3 and 3). */
export function moneyUnits(
  currency?: string | null,
  override: Pick<MinorOptions, "exponent" | "decimals"> = {},
): MoneyUnits {
  const code = codeOf(currency);
  const digits = platformDigits(code);
  const exponent = intExp(override.exponent, WRITTEN_SHORT[code] ?? digits);
  const decimals = Math.min(intExp(override.decimals, Math.min(digits, exponent)), exponent);
  return { exponent, decimals };
}

interface Resolved extends MoneyUnits {
  currency: string;
  locale: string;
}

function resolve(opts: MinorOptions = {}): Resolved {
  const currency = codeOf(opts.currency);
  return { currency, locale: opts.locale || LOCALE, ...moneyUnits(currency, opts) };
}

const TEN = 10n;
const pow10 = (n: number): bigint => TEN ** BigInt(n);

/** The integer in minor units as sign, whole major units and the fraction as `exponent` digits. */
function split(minor: Minor, exponent: number) {
  const abs = BigInt(Math.abs(minor));
  const unit = pow10(exponent);
  return {
    negative: minor < 0,
    whole: (abs / unit).toString(),
    fraction: exponent === 0 ? "" : (abs % unit).toString().padStart(exponent, "0"),
  };
}

/**
 * The amount as an exact decimal string, a point and `exponent` digits: 1250 → "12.50", -5 → "-0.05" (exponent
 * 2), 7 → "7" (exponent 0). The form to send to a service that takes a decimal string. `null` when the number is
 * not a safe integer.
 */
export function decimalFromMinor(minor: Minor, exponent: number): string | null {
  if (!Number.isSafeInteger(minor)) return null;
  const { negative, whole, fraction } = split(minor, intExp(exponent, 2));
  const body = fraction ? `${whole}.${fraction}` : whole;
  return negative ? `-${body}` : body;
}

/**
 * A decimal string as minor units, by moving the point in the text: "12.5" at exponent 2 is 1250. `null` for text
 * that is not a plain decimal, for more fraction digits than the exponent holds (nothing is rounded away) or for
 * a result past a safe integer. A number is refused on purpose: a float cannot be trusted to hold "0.1".
 */
export function minorFromDecimal(text: string, exponent: number): Minor | null {
  const e = intExp(exponent, 2);
  const m = /^(-)?(\d+)(?:\.(\d*))?$/.exec(text.trim());
  if (!m) return null;
  const fraction = m[3] ?? "";
  if (fraction.length > e) return null;
  const abs = BigInt(m[2] + fraction.padEnd(e, "0"));
  if (abs > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const n = Number(abs);
  return m[1] && n !== 0 ? -n : n;
}

// ---------------------------------------------------------------- display

const formats = new Map<string, Intl.NumberFormat>();

function numberFormat(
  locale: string,
  currency: string,
  style: "currency" | "decimal",
  digits: number,
): Intl.NumberFormat {
  const key = `${locale}|${currency}|${style}|${digits}`;
  const hit = formats.get(key);
  if (hit) return hit;
  const made = new Intl.NumberFormat(locale, {
    style,
    ...(style === "currency" ? { currency } : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: true,
  });
  formats.set(key, made);
  return made;
}

/** What a formatter writes for an amount that is not a safe integer. */
const NO_AMOUNT = "–";

/** How a product writes what `Intl` leaves to the platform. Each is optional; left out, `Intl`'s choice stands. */
export interface MoneyStyle {
  /** The minus sign of a negative amount, in place of `Intl`'s hyphen-minus: "−" (U+2212) for the true minus. */
  minusSign?: string;
  /** What stands for a value that is not an amount (null, a fraction of a minor unit): "–" unless given ("Rp –"). */
  noAmount?: string;
}

/**
 * The amount as the locale writes it: "Rp 196.000", "$1,234.50", "1.234,50 €". Grouping marks, decimal mark and
 * the symbol's side come from `Intl`; the digits come from integer arithmetic. A fraction that is not zero is
 * always written in full. `symbol: false` leaves the currency out ("1,234.50"), for a field that draws it apart.
 * A number that is not a safe integer is written as a dash, or as `noAmount`; `minusSign` replaces the hyphen of a
 * negative amount.
 */
export function formatMinor(
  minor: Minor | null | undefined,
  opts: MinorOptions & MoneyStyle & { symbol?: boolean } = {},
): string {
  if (minor === null || minor === undefined || !Number.isSafeInteger(minor)) {
    return opts.noAmount ?? NO_AMOUNT;
  }
  const text = writeMinor(minor, opts);
  return opts.minusSign !== undefined && minor < 0 ? text.replace("-", opts.minusSign) : text;
}

function writeMinor(minor: Minor, opts: MinorOptions & { symbol?: boolean }): string {
  const r = resolve(opts);
  const { negative, whole, fraction } = split(minor, r.exponent);
  const hasFraction = /[1-9]/.test(fraction);
  const digits = hasFraction ? r.exponent : r.decimals;
  const exact = `${negative && (whole !== "0" || hasFraction) ? "-" : ""}${whole}${
    fraction ? `.${fraction}` : ""
  }`;
  const style = opts.symbol === false ? "decimal" : "currency";
  try {
    return numberFormat(r.locale, r.currency, style, digits).format(exact as unknown as number);
  } catch {
    // A code or locale the platform does not know: the digits in the default locale, the code before them.
    const plain = numberFormat("en", CURRENCY, "decimal", digits).format(
      exact as unknown as number,
    );
    return style === "currency" ? `${r.currency} ${plain}` : plain;
  }
}

export interface MoneyMarks {
  /** What stands before the digits ("Rp ", "$", "CHF "); "" when the symbol goes after them. */
  prefix: string;
  /** What stands after the digits (" €"); "" when the symbol goes before them. */
  suffix: string;
  /** The grouping mark of the locale ("." in Indonesian, "," in English, a space in French). */
  group: string;
  /** The decimal mark of the locale. */
  decimal: string;
  /** Digits in the groups left of the last one: 3 almost everywhere, 2 in the Indian grouping (12,34,567). */
  secondary: number;
}

/** Digits in the middle groups of a big number in the locale: 3, or 2 for the Indian grouping. */
function secondarySize(locale: string): number {
  try {
    const ints = new Intl.NumberFormat(locale)
      .formatToParts(1234567890)
      .filter((p) => p.type === "integer");
    return ints.length >= 3 ? (ints[ints.length - 2]?.value.length ?? 3) : 3;
  } catch {
    return 3;
  }
}

/** The marks the locale writes around and inside an amount of this currency. */
export function moneyMarks(opts: MinorOptions = {}): MoneyMarks {
  const r = resolve(opts);
  let parts: Intl.NumberFormatPart[];
  let plain: Intl.NumberFormatPart[];
  try {
    parts = numberFormat(r.locale, r.currency, "currency", 2).formatToParts(1234567.5);
    plain = numberFormat(r.locale, r.currency, "decimal", 1).formatToParts(1234567.5);
  } catch {
    return { prefix: `${r.currency} `, suffix: "", group: ",", decimal: ".", secondary: 3 };
  }
  const isDigit = (p: Intl.NumberFormatPart) =>
    p.type === "integer" || p.type === "group" || p.type === "decimal" || p.type === "fraction";
  const first = parts.findIndex(isDigit);
  const last = parts.length - 1 - [...parts].reverse().findIndex(isDigit);
  const ends = (list: Intl.NumberFormatPart[]) =>
    list
      .filter((p) => p.type === "currency" || p.type === "literal")
      .map((p) => p.value)
      .join("");
  return {
    prefix: ends(parts.slice(0, Math.max(first, 0))),
    suffix: ends(parts.slice(last + 1)),
    group: plain.find((p) => p.type === "group")?.value ?? ",",
    decimal: plain.find((p) => p.type === "decimal")?.value ?? ".",
    secondary: secondarySize(r.locale),
  };
}

// ---------------------------------------------------------------- reading what a person typed

export type MinorReading =
  /** Nothing but spaces or the currency's own symbol. */
  | { status: "empty"; minor: null }
  /** A complete amount. */
  | { status: "ok"; minor: Minor }
  /** Not an amount yet ("-", ","): hold the text, say nothing. */
  | { status: "partial"; minor: null }
  /** Text that is not an amount in this locale, or has more fraction digits than allowed. */
  | { status: "invalid"; minor: null }
  /** An amount past a safe integer. */
  | { status: "overflow"; minor: null };

const SPACES = /[\s  ]/g;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Reads typed text as minor units: "196.000" in Indonesian is 19_600_000 of rupiah, "1,234.5" in English at two
 * decimals is 123_450. The currency's symbol and code are ignored, a true minus counts as "-". The grouping
 * mark is accepted only where it groups three digits, so "12.5" in a locale that groups with "." is refused, not
 * read as 125. More fraction digits than `fractionDigits` (the currency's own decimals unless given) are refused,
 * never rounded. A minus is read only with `allowNegative`.
 */
export function readMinor(
  text: string,
  opts: MinorOptions & { allowNegative?: boolean; fractionDigits?: number } = {},
): MinorReading {
  const r = resolve(opts);
  const marks = moneyMarks(opts);
  const allowed = Math.min(intExp(opts.fractionDigits, r.decimals), r.exponent);
  let body = text.replace(SPACES, "").replace(/−/g, "-");
  for (const word of [marks.prefix, marks.suffix, r.currency]) {
    const w = word.replace(SPACES, "");
    if (w) body = body.split(w).join("");
  }
  if (!body) return { status: "empty", minor: null };
  const negative = body.startsWith("-");
  if (negative) {
    if (!opts.allowNegative) return { status: "invalid", minor: null };
    body = body.slice(1);
    if (!body) return { status: "partial", minor: null };
  }
  const group = marks.group.replace(SPACES, "");
  const dec = escapeRe(marks.decimal);
  const grp = group ? escapeRe(group) : "$^";
  const two = marks.secondary;
  const lumped = group
    ? `\\d{1,3}(?:${grp}\\d{3})+|\\d{1,${two}}(?:${grp}\\d{${two}})*${grp}\\d{3}`
    : "$^";
  const m = new RegExp(`^(\\d+|${lumped})(?:${dec}(\\d*))?$|^${dec}(\\d*)$`).exec(body);
  if (!m) return { status: "invalid", minor: null };
  const integer = group ? (m[1] ?? "").split(group).join("") : (m[1] ?? "");
  const fraction = m[2] ?? m[3] ?? "";
  if (fraction.length > allowed) return { status: "invalid", minor: null };
  if (integer === "" && fraction === "") return { status: "partial", minor: null };
  const total =
    BigInt(integer || "0") * pow10(r.exponent) + BigInt(fraction.padEnd(r.exponent, "0") || "0");
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return { status: "overflow", minor: null };
  const n = Number(total);
  return { status: "ok", minor: negative && n !== 0 ? -n : n };
}

/** `readMinor` for a caller that only wants the number: `null` unless the text is a whole, valid amount. */
export function parseMinor(
  text: string,
  opts: MinorOptions & { allowNegative?: boolean; fractionDigits?: number } = {},
): Minor | null {
  return readMinor(text, opts).minor;
}

/** Whole digits grouped as the locale groups them, by `Intl` on the exact digit string. */
function groupedInteger(digits: string, r: Resolved): string {
  try {
    return numberFormat(r.locale, r.currency, "decimal", 0).format(digits as unknown as number);
  } catch {
    return digits;
  }
}

export interface TypedText {
  text: string;
  /** Where the caret goes in `text`. */
  caret: number;
}

/**
 * What a money field shows while it is being typed: the digits grouped, one decimal mark, no letters, at most
 * `fractionDigits` after the mark, a leading minus only with `allowNegative`. `caret` is where the caret stood in
 * `raw`; the answer's caret stands after the same digits, so grouping does not push it around. Pure: the field
 * only has to put the text and the caret back.
 */
export function typedText(
  raw: string,
  caret: number,
  opts: MinorOptions & { allowNegative?: boolean; fractionDigits?: number } = {},
): TypedText {
  const r = resolve(opts);
  const marks = moneyMarks(opts);
  const allowed = Math.min(intExp(opts.fractionDigits, r.decimals), r.exponent);
  const decimal = marks.decimal;

  // Walk the raw text once, keeping what counts (digits, the first decimal mark, a leading minus) and noting how
  // many of those lie before the caret.
  let negative = false;
  let integer = "";
  let fraction: string | null = null;
  let kept = 0;
  let before = 0;
  const chars = [...raw];
  let seen = 0;
  let stop = false;
  for (const ch of chars) {
    if (stop) break;
    const at = seen;
    seen += ch.length;
    const counts = (() => {
      if (/\d/.test(ch)) {
        if (fraction !== null) {
          if (fraction.length >= allowed) return false;
          fraction += ch;
        } else integer += ch;
        return true;
      }
      if ((ch === "-" || ch === "−") && opts.allowNegative && kept === 0 && !negative) {
        negative = true;
        return true;
      }
      if (ch === decimal && fraction === null) {
        // A currency with no decimals takes nothing from here on, so "12,50" is never read as 1250.
        if (allowed === 0) stop = true;
        else fraction = "";
        return !stop;
      }
      return false;
    })();
    if (counts) {
      kept++;
      if (at < caret) before++;
    }
  }
  integer = integer.replace(/^0+(?=\d)/, "");
  const grouped = integer ? groupedInteger(integer, r) : "";
  const head = negative ? "-" : "";
  const text = `${head}${grouped}${fraction === null ? "" : `${decimal}${fraction}`}`;

  // Put the caret after the same number of kept characters; group marks and the like do not count.
  let count = 0;
  let pos = 0;
  if (before > 0) {
    for (const ch of [...text]) {
      pos += ch.length;
      if (/\d/.test(ch) || ch === decimal || ch === "-") count++;
      if (count === before) break;
    }
  }
  return { text, caret: pos };
}

// ---------------------------------------------------------------- limits

export interface MinorLimits {
  /** The least amount allowed, in minor units. */
  min?: Minor;
  /** The most amount allowed, in minor units. */
  max?: Minor;
}

/** Which limit an amount breaks, or `null`. */
export function limitBroken(minor: Minor, limits: MinorLimits): "below" | "above" | null {
  if (limits.min !== undefined && minor < limits.min) return "below";
  if (limits.max !== undefined && minor > limits.max) return "above";
  return null;
}

/** The amount held inside the limits. An upside-down pair (`min` above `max`) holds to `min`. */
export function clampMinor(minor: Minor, limits: MinorLimits): Minor {
  const high = limits.max !== undefined ? Math.min(minor, limits.max) : minor;
  return limits.min !== undefined ? Math.max(high, limits.min) : high;
}
