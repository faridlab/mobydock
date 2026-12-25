import { describe, expect, it } from "vitest";
import { formatMinor, parseMinor } from "./minorMoney";
import vectors from "./minorMoney.vectors.json";

// Rupiah written in Indonesian, as the shared vectors hold it. Another kit that writes rupiah for the same people
// keeps a byte-equal copy of minorMoney.vectors.json and runs it against its own formatter, so the two stay equal.

/** Rupiah in Indonesian with the true minus and "Rp –" for a missing amount, as a product sets it. */
const RUPIAH = {
  currency: "IDR",
  locale: "id-ID",
  minusSign: "−",
  noAmount: "Rp –",
} as const;

const numberOf = (value: number | string): number =>
  typeof value === "number" ? value : Number(value);

describe("shared money vectors: writing rupiah", () => {
  for (const c of vectors.format.cases) {
    it(c.name, () => {
      expect(formatMinor(c.minor, RUPIAH)).toBe(c.text);
    });
  }

  for (const c of vectors.notAnAmount.cases) {
    it(`no amount: ${c.name}`, () => {
      expect(formatMinor(numberOf(c.value), RUPIAH)).toBe(c.text);
    });
  }
});

describe("shared money vectors: reading typed rupiah", () => {
  for (const c of vectors.read.cases) {
    it(c.name, () => {
      expect(parseMinor(c.text, RUPIAH)).toBe(c.minor);
    });
  }
});
