import { afterEach, describe, expect, it, vi } from "vitest";
import { resetI18n, setLocale } from "@/lib/i18n/core";
import { formatCurrency, formatCurrencyIn, formatMoneyRange } from "./format";

// Money written in rupiah with Indonesian digits; the interface's language then decides only the short units.
vi.mock("@/lib/config", async (original) => ({
  ...(await original<typeof import("@/lib/config")>()),
  LOCALE: "id-ID",
  CURRENCY: "IDR",
}));

// Intl writes the space after "Rp" as a no-break space; a reader sees a plain one.
const plain = (text: string) => text.replace(/\u00a0/g, " ");

afterEach(() => resetI18n());

describe("formatMoneyRange", () => {
  it("writes a range short, the currency once, in Indonesian", () => {
    setLocale("id");
    expect(plain(formatMoneyRange(43000, 80000))).toBe("Rp 43rb – 80rb");
    expect(plain(formatMoneyRange(950000, 1250000))).toBe("Rp 950rb – 1,3jt");
  });

  it("writes the same range with English units", () => {
    setLocale("en");
    expect(plain(formatMoneyRange(43000, 80000))).toBe("Rp 43K – 80K");
    expect(plain(formatMoneyRange(950000, 1250000))).toBe("Rp 950K – 1.3M");
  });

  it("keeps one price in full", () => {
    setLocale("id");
    expect(plain(formatMoneyRange(62000, 62000))).toBe("Rp 62.000");
    expect(formatMoneyRange(62000, 62000)).toBe(formatCurrency(62000));
  });

  it("keeps a range in full when its two ends would read alike short", () => {
    setLocale("id");
    expect(plain(formatMoneyRange(43000, 43040))).toBe("Rp 43.000 – 43.040");
  });

  it("writes small amounts whole", () => {
    setLocale("en");
    expect(plain(formatMoneyRange(500, 900))).toBe("Rp 500 – 900");
  });
});

describe("formatCurrencyIn", () => {
  it("writes an amount in the currency it carries, not the app's", () => {
    expect(plain(formatCurrencyIn(15000, "IDR"))).toBe("Rp 15.000");
    expect(plain(formatCurrencyIn(12.5, "USD"))).toBe("US$12,50");
    expect(plain(formatCurrencyIn(1500, "usd"))).toBe("US$1.500");
  });

  it("reads a blank or unknown code as the app's own currency", () => {
    expect(formatCurrencyIn(15000, "")).toBe(formatCurrency(15000));
    expect(formatCurrencyIn(15000, null)).toBe(formatCurrency(15000));
    expect(formatCurrencyIn(15000, "??")).toBe(formatCurrency(15000));
  });

  it("writes nothing for no amount", () => {
    expect(formatCurrencyIn(null, "USD")).toBe("-");
  });
});
