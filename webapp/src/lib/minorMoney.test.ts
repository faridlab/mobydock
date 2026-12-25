import { describe, expect, it } from "vitest";
import {
  clampMinor,
  decimalFromMinor,
  formatMinor,
  limitBroken,
  minorFromDecimal,
  moneyMarks,
  moneyUnits,
  parseMinor,
  readMinor,
  typedText,
} from "./minorMoney";

const NB = " ";

describe("moneyUnits", () => {
  it("counts rupiah in hundredths but writes it whole", () => {
    expect(moneyUnits("IDR")).toEqual({ exponent: 2, decimals: 0 });
  });

  it.each([
    ["USD", { exponent: 2, decimals: 2 }],
    ["EUR", { exponent: 2, decimals: 2 }],
    ["JPY", { exponent: 0, decimals: 0 }],
    ["KWD", { exponent: 3, decimals: 3 }],
    ["usd", { exponent: 2, decimals: 2 }],
  ])("%s", (code, units) => {
    expect(moneyUnits(code)).toEqual(units);
  });

  it("takes an override, and never writes finer than it counts", () => {
    expect(moneyUnits("USD", { decimals: 0 })).toEqual({ exponent: 2, decimals: 0 });
    expect(moneyUnits("USD", { exponent: 1, decimals: 2 })).toEqual({ exponent: 1, decimals: 1 });
    expect(moneyUnits("USD", { exponent: 99 }).exponent).toBe(2);
  });

  it("reads an unknown code as the app's currency instead of throwing", () => {
    expect(() => moneyUnits("not a code")).not.toThrow();
  });
});

describe("formatMinor", () => {
  const idr = { currency: "IDR", locale: "id-ID" };
  const usd = { currency: "USD", locale: "en-US" };

  it("writes rupiah whole, grouped by dots", () => {
    expect(formatMinor(19_600_000, idr)).toBe(`Rp${NB}196.000`);
    expect(formatMinor(0, idr)).toBe(`Rp${NB}0`);
    expect(formatMinor(-2_500_000, idr)).toBe(`-Rp${NB}25.000`);
  });

  it("never hides a fraction the ledger holds", () => {
    expect(formatMinor(19_600_050, idr)).toBe(`Rp${NB}196.000,50`);
    expect(formatMinor(5, idr)).toBe(`Rp${NB}0,05`);
  });

  it("writes both digits of the cents: 12.5 reads 12,50", () => {
    expect(formatMinor(1250, { currency: "USD", locale: "id-ID" })).toMatch(/12,50/);
    expect(formatMinor(1250, usd)).toBe("$12.50");
    expect(formatMinor(1200, usd)).toBe("$12.00");
    expect(formatMinor(7, usd)).toBe("$0.07");
  });

  it("groups and places the symbol as the locale does", () => {
    expect(formatMinor(123_456_750, usd)).toBe("$1,234,567.50");
    expect(formatMinor(123_450, { currency: "EUR", locale: "de-DE" })).toBe(`1.234,50${NB}€`);
    expect(formatMinor(1234, { currency: "JPY", locale: "ja-JP" })).toMatch(/1,234$/);
    expect(formatMinor(1500, { currency: "KWD", locale: "en-US" })).toBe(`KWD${NB}1.500`);
  });

  it("leaves the symbol out on request", () => {
    expect(formatMinor(123_450, { ...usd, symbol: false })).toBe("1,234.50");
    expect(formatMinor(19_600_000, { ...idr, symbol: false })).toBe("196.000");
  });

  it("never writes a minus in front of zero", () => {
    expect(formatMinor(-0, usd)).toBe("$0.00");
  });

  it("is exact where a float would not be", () => {
    // 2^53 - 1 as cents: a float would print the trailing digits wrong.
    expect(formatMinor(Number.MAX_SAFE_INTEGER, usd)).toBe("$90,071,992,547,409.91");
    expect(formatMinor(1_000_000_000_000_007, usd)).toBe("$10,000,000,000,000.07");
  });

  it("writes a dash for what is not a safe integer", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, 2 ** 53, null, undefined]) {
      expect(formatMinor(bad, usd)).toBe("–");
    }
  });
});

describe("moneyMarks", () => {
  it("names the marks of the locale", () => {
    expect(moneyMarks({ currency: "IDR", locale: "id-ID" })).toMatchObject({
      prefix: `Rp${NB}`,
      suffix: "",
      group: ".",
      decimal: ",",
    });
    expect(moneyMarks({ currency: "USD", locale: "en-US" })).toMatchObject({
      prefix: "$",
      suffix: "",
      group: ",",
      decimal: ".",
    });
    expect(moneyMarks({ currency: "EUR", locale: "de-DE" })).toMatchObject({
      prefix: "",
      suffix: `${NB}€`,
      group: ".",
      decimal: ",",
    });
  });
});

describe("decimal strings", () => {
  const to: [number, number, string][] = [
    [1250, 2, "12.50"],
    [5, 2, "0.05"],
    [-5, 2, "-0.05"],
    [0, 2, "0.00"],
    [7, 0, "7"],
    [1500, 3, "1.500"],
    [19_600_000, 2, "196000.00"],
  ];
  it.each(to)("%i at exponent %i is %s", (minor, e, text) => {
    expect(decimalFromMinor(minor, e)).toBe(text);
    expect(minorFromDecimal(text, e)).toBe(minor);
  });

  it("reads short and long decimals by moving the point", () => {
    expect(minorFromDecimal("12.5", 2)).toBe(1250);
    expect(minorFromDecimal("12", 2)).toBe(1200);
    expect(minorFromDecimal("12.", 2)).toBe(1200);
    expect(minorFromDecimal("0.1", 2)).toBe(10);
    expect(minorFromDecimal("-0.00", 2)).toBe(0);
  });

  it("refuses what it would have to round, or cannot read", () => {
    expect(minorFromDecimal("12.505", 2)).toBeNull();
    expect(minorFromDecimal("1e3", 2)).toBeNull();
    expect(minorFromDecimal("1,5", 2)).toBeNull();
    expect(minorFromDecimal("", 2)).toBeNull();
    expect(minorFromDecimal("90071992547409.92", 2)).toBeNull();
    expect(decimalFromMinor(1.5, 2)).toBeNull();
  });
});

describe("readMinor", () => {
  const idr = { currency: "IDR", locale: "id-ID" };
  const usd = { currency: "USD", locale: "en-US" };

  it.each([
    ["196.000", idr, 19_600_000],
    ["Rp 196.000", idr, 19_600_000],
    [`Rp${NB}196.000`, idr, 19_600_000],
    ["196000", idr, 19_600_000],
    ["0", idr, 0],
    ["1.234,5", { ...idr, fractionDigits: 2 }, 123_450],
    ["12.5", usd, 1250],
    ["$1,234.50", usd, 123_450],
    ["1,234,567", usd, 123_456_700],
    ["0.07", usd, 7],
    [".5", usd, 50],
    ["12.", usd, 1200],
  ] as const)("reads %j", (text, opts, minor) => {
    expect(readMinor(text, opts)).toEqual({ status: "ok", minor });
  });

  it("reads the French grouping, which is a narrow space", () => {
    expect(parseMinor("1 234,50", { currency: "EUR", locale: "fr-FR" })).toBe(123_450);
    expect(parseMinor("1 234,50 €", { currency: "EUR", locale: "fr-FR" })).toBe(123_450);
  });

  it("calls nothing and a bare symbol empty", () => {
    expect(readMinor("", usd).status).toBe("empty");
    expect(readMinor("  ", usd).status).toBe("empty");
    expect(readMinor("$", usd).status).toBe("empty");
    expect(readMinor("Rp", idr).status).toBe("empty");
  });

  it("holds a half-typed amount as partial", () => {
    expect(readMinor("-", { ...usd, allowNegative: true }).status).toBe("partial");
    expect(readMinor(".", usd).status).toBe("partial");
  });

  it("refuses what it would have to guess", () => {
    expect(readMinor("12.5", idr).status).toBe("invalid"); // "." groups in Indonesian; 12.5 is no grouping
    expect(readMinor("1,234.567", usd).status).toBe("invalid"); // a third decimal at two
    expect(readMinor("1,23", usd).status).toBe("invalid");
    expect(readMinor("abc", usd).status).toBe("invalid");
    expect(readMinor("1.2.3", usd).status).toBe("invalid");
    expect(readMinor("12,5", idr).status).toBe("invalid"); // a decimal at rupiah's zero decimals
  });

  it("reads a minus only when allowed", () => {
    expect(readMinor("-5", usd).status).toBe("invalid");
    expect(readMinor("-5", { ...usd, allowNegative: true })).toEqual({ status: "ok", minor: -500 });
    expect(readMinor("−5.25", { ...usd, allowNegative: true }).minor).toBe(-525);
    expect(readMinor("-0", { ...usd, allowNegative: true }).minor).toBe(0);
  });

  it("flags an amount past a safe integer", () => {
    expect(readMinor("90,071,992,547,409.91", usd).status).toBe("ok");
    expect(readMinor("90,071,992,547,409.92", usd).status).toBe("overflow");
    expect(readMinor("99999999999999999999", usd).status).toBe("overflow");
  });
});

describe("round trip: what is written reads back as the same integer", () => {
  // A small seeded generator, so a failure names the amount and the run is the same everywhere.
  const rand = (seed: number) => () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 2 ** 32;
  };
  const next = rand(2026);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T;
  const amount = (negative: boolean) => {
    const digits = 1 + Math.floor(next() * 15);
    let n = 0;
    for (let i = 0; i < digits; i++) n = n * 10 + Math.floor(next() * 10);
    n = Math.min(n, Number.MAX_SAFE_INTEGER);
    return negative && n !== 0 ? -n : n;
  };
  const cases = [
    { currency: "IDR", locale: "id-ID" },
    { currency: "USD", locale: "en-US" },
    { currency: "EUR", locale: "de-DE" },
    { currency: "EUR", locale: "fr-FR" },
    { currency: "JPY", locale: "ja-JP" },
    { currency: "KWD", locale: "en-US" },
    { currency: "CHF", locale: "de-CH" },
    { currency: "INR", locale: "en-IN" },
  ] as const;

  it("holds for 2000 amounts over eight locale and currency pairs", () => {
    for (let i = 0; i < 2000; i++) {
      const opts = pick(cases);
      const minor = amount(next() < 0.3);
      // The fraction is written in full whenever it is not zero, so a read with the exponent's digits is exact.
      const exponent = moneyUnits(opts.currency).exponent;
      const text = formatMinor(minor, opts);
      const back = parseMinor(text, { ...opts, allowNegative: true, fractionDigits: exponent });
      expect(back, `${text} (${opts.currency} ${opts.locale}, from ${minor})`).toBe(minor);
    }
  });

  it("holds through the decimal string too", () => {
    for (let i = 0; i < 1000; i++) {
      const e = pick([0, 2, 3]);
      const minor = amount(next() < 0.3);
      expect(minorFromDecimal(decimalFromMinor(minor, e) as string, e)).toBe(minor);
    }
  });

  it("keeps addition exact: cents never drift", () => {
    // 0.1 + 0.2 in floats is 0.30000000000000004; in minor units the sum is just 30.
    expect(minorFromDecimal("0.1", 2)).toBe(10);
    expect((minorFromDecimal("0.1", 2) as number) + (minorFromDecimal("0.2", 2) as number)).toBe(
      30,
    );
    expect(formatMinor(30, { currency: "USD", locale: "en-US" })).toBe("$0.30");
  });
});

describe("typedText", () => {
  const idr = { currency: "IDR", locale: "id-ID" };
  const usd = { currency: "USD", locale: "en-US" };

  it("groups while typing and moves the caret past the same digits", () => {
    expect(typedText("1234", 4, idr)).toEqual({ text: "1.234", caret: 5 });
    expect(typedText("12.3456", 7, idr)).toEqual({ text: "123.456", caret: 7 });
    // Typed in the middle: "12|34" gets a "5" -> "125|34".
    expect(typedText("12534", 3, idr)).toEqual({ text: "12.534", caret: 4 });
  });

  it("drops what is not part of an amount", () => {
    expect(typedText("Rp 1a2b3", 8, idr).text).toBe("123");
    expect(typedText("1,5", 3, idr).text).toBe("1"); // rupiah takes no decimals, so "12,50" is never 1250
    expect(typedText("12,50", 5, idr).text).toBe("12");
  });

  it("keeps one decimal mark and the allowed digits after it", () => {
    expect(typedText("12.345", 6, usd).text).toBe("12.34");
    expect(typedText("12.3.4", 6, usd).text).toBe("12.34");
    expect(typedText("1234.", 5, usd)).toEqual({ text: "1,234.", caret: 6 });
    expect(typedText(".5", 2, usd).text).toBe(".5");
  });

  it("strips leading zeros but keeps a lone zero", () => {
    expect(typedText("007", 3, usd).text).toBe("7");
    expect(typedText("0", 1, usd).text).toBe("0");
    expect(typedText("0.5", 3, usd).text).toBe("0.5");
  });

  it("keeps a leading minus only when allowed", () => {
    expect(typedText("-5", 2, usd).text).toBe("5");
    expect(typedText("-5", 2, { ...usd, allowNegative: true }).text).toBe("-5");
    expect(typedText("5-", 2, { ...usd, allowNegative: true }).text).toBe("5");
  });

  it("puts the caret at the start for an empty caret", () => {
    expect(typedText("123", 0, usd).caret).toBe(0);
  });
});

describe("limits", () => {
  it("names the limit an amount breaks", () => {
    expect(limitBroken(99, { min: 100, max: 500 })).toBe("below");
    expect(limitBroken(501, { min: 100, max: 500 })).toBe("above");
    expect(limitBroken(100, { min: 100, max: 500 })).toBeNull();
    expect(limitBroken(500, { min: 100, max: 500 })).toBeNull();
    expect(limitBroken(-1, {})).toBeNull();
  });

  it("clamps into range", () => {
    expect(clampMinor(50, { min: 100, max: 500 })).toBe(100);
    expect(clampMinor(900, { min: 100, max: 500 })).toBe(500);
    expect(clampMinor(300, { min: 100, max: 500 })).toBe(300);
    expect(clampMinor(900, { min: 100 })).toBe(900);
    expect(clampMinor(0, { max: 10 })).toBe(0);
    expect(clampMinor(50, { min: 500, max: 100 })).toBe(500);
  });
});

describe("formatMinor's style options", () => {
  const idr = { currency: "IDR", locale: "id-ID" } as const;

  it("keeps Intl's hyphen and a dash when no style is given", () => {
    expect(formatMinor(-2_500_000, idr)).toBe(`-Rp${NB}25.000`);
    expect(formatMinor(null, idr)).toBe("–");
    expect(formatMinor(-1250, { currency: "USD", locale: "en-US" })).toBe("-$12.50");
  });

  it("writes the minus sign it is given on a negative amount only", () => {
    const style = { ...idr, minusSign: "−" };
    expect(formatMinor(-2_500_000, style)).toBe(`−Rp${NB}25.000`);
    expect(formatMinor(2_500_000, style)).toBe(`Rp${NB}25.000`);
    expect(formatMinor(-1250, { currency: "USD", locale: "en-US", minusSign: "−" })).toBe(
      "−$12.50",
    );
  });

  it("writes its own text for a value that is not an amount", () => {
    const style = { ...idr, noAmount: `Rp${NB}–` };
    expect(formatMinor(null, style)).toBe(`Rp${NB}–`);
    expect(formatMinor(1.5, style)).toBe(`Rp${NB}–`);
    expect(formatMinor(0, style)).toBe(`Rp${NB}0`);
  });

  it("reads back an amount written with the true minus", () => {
    const style = { ...idr, minusSign: "−" };
    expect(parseMinor(formatMinor(-2_500_000, style), { ...style, allowNegative: true })).toBe(
      -2_500_000,
    );
  });
});
