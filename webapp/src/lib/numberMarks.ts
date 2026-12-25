import { LOCALE } from "@/lib/config";

/**
 * How the locale writes a number's marks, asked of the platform: the thousands separator ("." in Indonesian, "," in
 * English) and the decimal mark ("," and "."). Every number field groups its thousands with them by default
 * (theme.ts), so "200000" reads "200.000".
 */
export function numberMarks(locale: string = LOCALE) {
  const format = new Intl.NumberFormat(locale);
  return {
    thousandSeparator:
      format.formatToParts(1_000_000).find((p) => p.type === "group")?.value ?? ",",
    decimalSeparator: format.formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".",
  };
}

/**
 * A coordinate's marks, whatever the locale: a map writes and copies `-6.2088`, so its digits are never grouped and
 * its decimal mark stays a point (with Indonesian marks it would read `-6,2088` and a pasted `-6.2088` would be
 * misread as thousands).
 */
export const COORDINATE_MARKS = { thousandSeparator: false, decimalSeparator: "." } as const;
