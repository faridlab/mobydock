import { describe, expect, it } from "vitest";
import { moneyCellProps } from "@/components/datatable/celledit/CurrencyCell";
import { currencyScale } from "./currency";
import { fromPercent, percentScaleOf, toPercent } from "./percent";

describe("percentages, whichever way they are stored", () => {
  it("reads basis points as the percent they are, and back", () => {
    expect(toPercent(1250, "bps")).toBe(12.5);
    expect(fromPercent(12.5, "bps")).toBe(1250);
    for (const bps of [0, 1, 99, 725, 1250, 3333, 10_000]) {
      expect(fromPercent(toPercent(bps, "bps"), "bps"), `${bps} bps`).toBe(bps);
    }
  });

  it("keeps basis points whole", () => {
    expect(fromPercent(7.255, "bps")).toBe(726);
  });

  it("reads a fraction and a plain percent the same way", () => {
    expect(toPercent(0.125, "fraction")).toBe(12.5);
    expect(fromPercent(12.5, "fraction")).toBe(0.125);
    expect(toPercent(0.07, "fraction")).toBe(7);
    expect(toPercent(12.5, "percent")).toBe(12.5);
  });

  it("knows a *_bps field by its name", () => {
    expect(percentScaleOf("rate_bps")).toBe("bps");
    expect(percentScaleOf("bps")).toBe("bps");
    expect(percentScaleOf("rate")).toBeUndefined();
  });

  it("reads nothing as nothing", () => {
    expect(toPercent(null, "bps")).toBeNull();
    expect(fromPercent("", "bps")).toBeNull();
  });
});

describe("a money cell's decimals", () => {
  it("come from the currency: rupiah has none", () => {
    expect(currencyScale("IDR")).toBe(0);
    expect(moneyCellProps({ currency: "IDR" }).decimalScale).toBe(0);
  });

  it("are not fixed: a currency with cents keeps two", () => {
    expect(moneyCellProps({ currency: "USD" }).decimalScale).toBe(2);
  });
});
