import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decimalSchema } from "@/generated/shared/types/decimal";
import { zodIssueText } from "@/lib/errorText";
import { asNumber, coerce, decimalString, normalizeNumbers } from "./coerce";
import { deriveFields } from "./introspect";

/**
 * A service that keeps decimals exact writes each one as a string ("15500.0000000000"). The engine treats such a
 * field as a number for everything a person sees and types, and sends the exact string back.
 */
const exchange = z.object({ currency: z.string(), rate: decimalSchema, count: z.number() });
const metas = deriveFields(exchange);
const numeric = new Set(metas.filter((f) => f.kind === "number").map((f) => f.name));
const decimals = new Set(metas.filter((f) => f.decimal).map((f) => f.name));
const read = (values: Record<string, unknown>) =>
  exchange.partial().safeParse(normalizeNumbers(values, numeric, decimals));

describe("a decimal as the wire carries it", () => {
  it("is a number field, and a decimal one", () => {
    expect(numeric).toContain("rate");
    expect([...decimals]).toEqual(["rate"]);
  });

  it("validates as the string it arrived as, without the padding", () => {
    expect(read({ rate: "15500.0000000000" }).data?.rate).toBe("15500");
  });

  it("takes what a number input hands back, as a number or mid-keystroke, and sends a string", () => {
    expect(read({ rate: 15500.5 }).data?.rate).toBe("15500.5");
    expect(read({ rate: "15500." }).data?.rate).toBe("15500");
  });

  it("keeps digits a float would lose", () => {
    const exact = "123456789012345678.123456789";
    expect(read({ rate: exact }).data?.rate).toBe(exact);
  });

  it("refuses what is not a plain decimal, in words a person reads", () => {
    for (const bad of ["abc", "1e5", "1,5"]) {
      const parsed = read({ rate: bad });
      expect(parsed.success, bad).toBe(false);
      const issue = parsed.error?.issues[0];
      expect(issue && zodIssueText(issue, { rate: bad })).toBe(
        "This field must be a decimal number",
      );
    }
  });

  it("writes a cell or bulk value as the exact decimal string, so an unchanged one compares equal", () => {
    expect(coerce("number", 15500, true)).toBe("15500");
    expect(coerce("number", "0.0850000000", true)).toBe("0.085");
    expect(coerce("number", "123456789012345678.5", true)).toBe("123456789012345678.5");
    expect(coerce("number", "", true)).toBeNull();
    // Left as typed, so its own validator names the problem.
    expect(coerce("number", "abc", true)).toBe("abc");
  });

  it("canonicalises without passing through a float", () => {
    expect(decimalString("100")).toBe("100");
    expect(decimalString("-12.250")).toBe("-12.25");
    expect(decimalString(" 7.5 ")).toBe("7.5");
    expect(decimalString("1e5")).toBeNull();
    expect(decimalString("")).toBeNull();
  });
});

describe("a plain number from the wire", () => {
  it("becomes a number", () => {
    expect(asNumber("0.0850000000")).toBe(0.085);
    expect(normalizeNumbers({ count: "12" }, numeric).count).toBe(12);
  });

  it("is left alone when it is not a number, so its own message survives", () => {
    for (const v of ["", "  ", "abc", "1,5", null, undefined, {}, [], Number.NaN]) {
      expect(asNumber(v), String(v)).toBeUndefined();
    }
    expect(normalizeNumbers({ count: "not a count" }, numeric).count).toBe("not a count");
  });

  it("returns the same object when nothing needed converting, as the form asks on every keystroke", () => {
    const row = { count: 3, rate: "15500", currency: "USD" };
    expect(normalizeNumbers(row, numeric, decimals)).toBe(row);
  });
});
