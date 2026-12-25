import { describe, expect, it } from "vitest";
import { CURRENCY } from "./config";
import { CURRENCY_INPUT_PROPS, currencyInputProps, currencyScale, isMoneyField } from "./currency";

describe("isMoneyField", () => {
  it("matches common money field names (snake_case)", () => {
    for (const name of [
      "base_price",
      "unit_price",
      "tax_amount",
      "grand_total",
      "delivery_fee",
      "unit_cost",
      "credit_balance",
      "basic_salary",
      "transport_allowance",
      "line_subtotal",
    ]) {
      expect(isMoneyField(name), name).toBe(true);
    }
  });

  it("matches camelCase variants", () => {
    expect(isMoneyField("basePrice")).toBe(true);
    expect(isMoneyField("grandTotal")).toBe(true);
  });

  it("ignores non-money fields", () => {
    for (const name of ["name", "quantity", "is_active", "created_at", "tenant_id", "weight_kg"]) {
      expect(isMoneyField(name), name).toBe(false);
    }
  });
});

describe("currencyInputProps", () => {
  it("derives a different symbol per currency", () => {
    // The whole point: a record carrying its own code must not be formatted with
    // the app-wide one.
    expect(currencyInputProps("USD").prefix).not.toBe(currencyInputProps("JPY").prefix);
    expect(currencyInputProps("USD").prefix).toContain("$");
  });

  it("normalises case and whitespace", () => {
    expect(currencyInputProps(" usd ")).toBe(currencyInputProps("USD"));
  });

  it("returns the same cached object for a repeated code", () => {
    // A money input re-derives on every keystroke otherwise; Intl construction
    // is not free.
    expect(currencyInputProps("EUR")).toBe(currencyInputProps("EUR"));
  });

  it("falls back to the configured currency for a missing or malformed code", () => {
    // A bad value in one row must not break the form.
    for (const bad of [undefined, null, "", "  ", "NOT-A-CODE", "12"]) {
      expect(currencyInputProps(bad), String(bad)).toBe(CURRENCY_INPUT_PROPS);
    }
  });
});

describe("the currency's own decimal scale", () => {
  it("gives rupiah and yen no decimals, dollars two and dinars three", () => {
    expect(currencyScale("IDR")).toBe(0);
    expect(currencyScale("JPY")).toBe(0);
    expect(currencyScale("USD")).toBe(2);
    expect(currencyScale("KWD")).toBe(3);
  });

  it("is part of the props a money input spreads", () => {
    expect(currencyInputProps("IDR").decimalScale).toBe(0);
    expect(CURRENCY_INPUT_PROPS.decimalScale).toBe(currencyScale(CURRENCY));
  });
});
