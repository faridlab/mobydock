// Phone-number helpers for onboarding (and any other phone capture).
//
// The webapp captures a national number plus a country dial code and submits a
// normalized E.164 string (`+62812…`) to the backend. Mirrors the mobile app's
// PhoneInput country set and Indonesia-first default.

export interface CountryCode {
  name: string;
  dial: string; // E.164 prefix incl. "+"
  flag: string;
}

// Same set/order as the mobile provider app (PhoneInput.kt). Indonesia first =
// the default selection. Longer dial codes must be matched before shorter ones
// in splitE164 (handled by sorting there), e.g. "+62" before "+6".
export const COUNTRY_CODES: readonly CountryCode[] = [
  { name: "Indonesia", dial: "+62", flag: "🇮🇩" },
  { name: "Malaysia", dial: "+60", flag: "🇲🇾" },
  { name: "Singapore", dial: "+65", flag: "🇸🇬" },
  { name: "Thailand", dial: "+66", flag: "🇹🇭" },
  { name: "Philippines", dial: "+63", flag: "🇵🇭" },
  { name: "Vietnam", dial: "+84", flag: "🇻🇳" },
  { name: "India", dial: "+91", flag: "🇮🇳" },
  { name: "China", dial: "+86", flag: "🇨🇳" },
  { name: "Australia", dial: "+61", flag: "🇦🇺" },
  { name: "United States", dial: "+1", flag: "🇺🇸" },
] as const;

export const DEFAULT_DIAL = "+62";

/**
 * Combine a country dial code with a national number into E.164.
 * Strips non-digits from the national part and drops a single leading 0
 * (Indonesian/local trunk prefix). Empty national → "" (field left blank).
 */
export function toE164(dial: string, national: string): string {
  const digits = (national ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return "";
  return `${dial}${digits}`;
}

/**
 * Recover the picker state (dial + national digits) from a stored value.
 * Matches against the known dial codes longest-first so "+62" wins over "+6".
 * Falls back to the default dial, stripping a leading "62" or "0" if present so
 * a raw "0812…"/"62812…"/"812…" all resolve to national "812…".
 */
export function splitE164(value: string): { dial: string; national: string } {
  const raw = (value ?? "").trim();
  if (!raw) return { dial: DEFAULT_DIAL, national: "" };

  const hasPlus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");

  if (hasPlus) {
    const byLength = [...COUNTRY_CODES].sort((a, b) => b.dial.length - a.dial.length);
    for (const c of byLength) {
      const code = c.dial.slice(1); // dial digits without "+"
      if (digits.startsWith(code)) {
        return { dial: c.dial, national: digits.slice(code.length) };
      }
    }
  }

  // No "+" (or unknown code): treat as a local number under the default dial.
  const defaultCode = DEFAULT_DIAL.slice(1);
  let national = digits;
  if (national.startsWith(defaultCode)) national = national.slice(defaultCode.length);
  national = national.replace(/^0+/, "");
  return { dial: DEFAULT_DIAL, national };
}

/**
 * Whether a field's schema description names E.164 as the form the number is
 * stored in. Only such a field is written as E.164; every other phone keeps
 * what was typed — an extension, a grouping, a note — which a free-text column
 * is there to hold. A description that calls the field free text, with E.164
 * checked somewhere else, does not count.
 */
export function statesE164(description: string | undefined): boolean {
  if (!description) return false;
  return /\bE\.164\b/i.test(description) && !/free[- ]text/i.test(description);
}
