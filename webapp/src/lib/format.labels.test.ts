import { describe, expect, it } from "vitest";
import { formatCurrency, formatDay, formatTime, isLabelNumberField } from "./format";

describe("formatTime", () => {
  it("drops seconds from a stored time of day", () => {
    expect(formatTime("07:58:00")).toBe("07:58");
  });
  it("reads an ISO instant as a time of day", () => {
    expect(formatTime(new Date(2026, 8, 25, 9, 5))).toBe("09:05");
  });
  it("says nothing it cannot read", () => {
    expect(formatTime(null)).toBe("-");
  });
});

describe("formatDay", () => {
  it("names a day in a month's table, never as an ISO string", () => {
    expect(formatDay("2026-09-01")).toBe("Tue, 01 Sep");
  });
});

describe("isLabelNumberField", () => {
  it("keeps years, months and numbers as labels, not grouped quantities", () => {
    for (const f of ["year", "period_year", "month", "invoice_number", "step_no", "code"]) {
      expect(isLabelNumberField(f), f).toBe(true);
    }
    for (const f of ["amount_total", "headcount", "unit_amount"]) {
      expect(isLabelNumberField(f), f).toBe(false);
    }
  });
});

describe("formatCurrency", () => {
  it("keeps the cents an amount has, and adds none it lacks", () => {
    expect(formatCurrency(45000)).not.toMatch(/[,.]00\b/);
    expect(formatCurrency(18326209808.17)).toMatch(/17$/);
  });

  it("writes both digits of the cents it keeps: 12.5 is 12.50, never 12.5", () => {
    expect(formatCurrency(12.5)).toMatch(/12[.,]50$/);
    expect(formatCurrency(845500.5)).toMatch(/845[.,\s]500[.,]50$/);
    expect(formatCurrency(1.05)).toMatch(/1[.,]05$/);
    expect(formatCurrency(-12.5)).toMatch(/12[.,]50$/);
  });

  it("writes a whole amount, and an amount that rounds to one, without cents", () => {
    expect(formatCurrency(0)).not.toMatch(/[,.]00\b/);
    expect(formatCurrency(12)).toMatch(/12$/);
    expect(formatCurrency(12.001)).toMatch(/12$/);
  });

  it("shows a dash for no amount", () => {
    expect(formatCurrency(null)).toBe("-");
    expect(formatCurrency(undefined)).toBe("-");
  });
});
