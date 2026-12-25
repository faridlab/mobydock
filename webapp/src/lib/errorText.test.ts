import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decimalSchema } from "@/generated/shared/types/decimal";
import { errorText, hasErrorText, withoutRuleNames, zodIssueText } from "./errorText";

describe("errorText", () => {
  it("words each service code from its values, under the field or by its label", () => {
    expect(errorText("required", {}, "name is required")).toBe("This field is required");
    expect(errorText("max_length", { max: 80 }, "name must be at most 80 characters")).toBe(
      "This field must be at most 80 characters",
    );
    expect(errorText("non_negative", undefined, "", "Amount")).toBe("Amount must not be negative");
    expect(errorText("range", { min: 0, max: 100 }, "")).toBe(
      "This field must be between 0 and 100",
    );
    expect(errorText("length", { length: 3 }, "")).toBe("This field must be exactly 3 characters");
  });

  it("keeps the arriving message for a code it does not know, or a code missing its values", () => {
    expect(errorText("approval_missing", {}, "Approve it before posting")).toBe(
      "Approve it before posting",
    );
    expect(errorText("max_length", {}, "too long")).toBe("too long");
    expect(errorText(undefined, undefined, "The period is locked")).toBe("The period is locked");
  });

  it("never shows a database rule's identifier", () => {
    const taken = errorText(
      "account_code_taken",
      {},
      "`account_code` is already taken under the rule `account_code_taken`",
    );
    expect(taken).toBe("This value is already used by another record");
    expect(taken).not.toMatch(/account_code_taken|rule/);
    expect(errorText("unbalanced", {}, "breaks the rule `unbalanced`")).toBe(
      "This value is not accepted",
    );
    expect(
      errorText("overlapping_validity", {}, "The record overlaps another one under the rule `x`"),
    ).toBe("This record overlaps another one");
    expect(errorText("email_unique", {}, "", "Email")).toBe(
      "Email is already used by another record",
    );
  });

  it("cleans the rule names out of a joined refusal message", () => {
    expect(
      withoutRuleNames(
        "The journal does not balance; `code` is already taken under the rule `code_taken`",
      ),
    ).toBe("The journal does not balance; This value is already used by another record");
  });
});

describe("zodIssueText", () => {
  const issue = (schema: z.ZodTypeAny, value: unknown) => {
    const r = schema.safeParse(value);
    if (r.success) throw new Error("expected a failure");
    return r.error.issues[0];
  };

  it("says a missing value is required, the way the service says it", () => {
    expect(zodIssueText(issue(z.object({ a: z.string() }), {}))).toBe("This field is required");
    expect(zodIssueText(issue(z.number(), undefined))).toBe("This field is required");
  });

  it("reads the service code a generated check carries", () => {
    const generated = z.number().superRefine((v, ctx) => {
      if (!(v >= 0))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "This field must not be negative",
          params: { code: "non_negative" },
        });
    });
    expect(zodIssueText(issue(generated, -1), undefined, "Weight")).toBe(
      "Weight must not be negative",
    );
  });

  it("maps Zod's own checks onto the same vocabulary", () => {
    expect(zodIssueText(issue(z.string().max(20, { message: "x" }), "a".repeat(21)))).toBe(
      "This field must be at most 20 characters",
    );
    expect(zodIssueText(issue(z.string().uuid(), "nope"))).toBe(
      "This field must be chosen from the list",
    );
    expect(zodIssueText(issue(z.string().datetime(), "nope"))).toBe(
      "This field must be a date and time",
    );
    expect(zodIssueText(issue(z.string().date(), "nope"))).toBe("This field must be a date");
    expect(zodIssueText(issue(z.number().int(), 1.5))).toBe("This field must be a whole number");
    expect(zodIssueText(issue(z.number(), "abc"))).toBe("This field must be a number");
    expect(zodIssueText(issue(z.enum(["draft", "posted"]), "open"))).toBe(
      "This field must be one of draft or posted",
    );
  });

  it("keeps the issue's own message when it has no counterpart", () => {
    const own = z.string().refine(() => false, { message: "Pick a weekday" });
    expect(zodIssueText(issue(own, "x"))).toBe("Pick a weekday");
  });
});

describe("the generated checks", () => {
  // Every code a generated schema can raise must have its wording here, so a
  // translator finds all of them in one table and a new code fails this test
  // instead of reaching a screen in its raw English.
  // The shared types count too: a decimal's own check lives in one shared
  // schema rather than in each entity's.
  const sources = import.meta.glob(
    ["/src/generated/*/domain/entity/*.schema.ts", "/src/generated/shared/types/*.ts"],
    { query: "?raw", import: "default", eager: true },
  ) as Record<string, string>;

  it("raise only codes this table can word", () => {
    const codes = new Set<string>();
    for (const src of Object.values(sources)) {
      for (const m of src.matchAll(/"code":"([a-z_]+)"/g)) codes.add(m[1]);
      for (const m of src.matchAll(/\bcode: ?['"]([a-z_]+)['"]/g)) codes.add(m[1]);
    }
    expect(codes).toContain("invalid_decimal");
    expect([...codes].filter((c) => !hasErrorText(c))).toEqual([]);
  });

  it("word a decimal that is not one, from the shared schema's own check", () => {
    const r = decimalSchema.safeParse("1e5");
    expect(r.success).toBe(false);
    if (r.success) return;
    expect(zodIssueText(r.error.issues[0], "1e5")).toBe("This field must be a decimal number");
    expect(zodIssueText(r.error.issues[0], "1e5", "Rate")).toBe("Rate must be a decimal number");
  });
});

describe("the service's body and id refusals", () => {
  it("words each in terms a person can act on", () => {
    expect(errorText("unknown_field", {}, "unknown field `foo`", "Foo")).toBe(
      "Foo is not part of this record",
    );
    expect(errorText("invalid_id", {}, "malformed id")).toBe(
      "This link points to a record that cannot exist; check the address",
    );
    expect(errorText("malformed_body", {}, "expected value at line 1")).toBe(
      "The request could not be read; reload the page and try again",
    );
    expect(errorText("invalid_decimal", {}, "")).toBe("This field must be a decimal number");
  });

  it("does not spell out the safe-integer limits of a whole-number field", () => {
    const limit = 9007199254740991;
    expect(errorText("range", { min: -limit, max: limit }, "", "Count")).toBe(
      "Count is too large a number",
    );
    expect(errorText("range", { min: 0, max: 100 }, "")).toBe(
      "This field must be between 0 and 100",
    );
  });
});

describe("a refused list option", () => {
  it("names the parameter it was sent as", () => {
    expect(
      errorText("invalid_query", { parameter: "priority[neq]", reason: "unknown_operator" }, "x"),
    ).toBe(
      'The list option "priority[neq]" is not valid; clear the filters and sort and try again',
    );
  });

  it("keeps the arriving message when the parameter is not named", () => {
    expect(errorText("invalid_query", {}, "Invalid query parameter or filter")).toBe(
      "Invalid query parameter or filter",
    );
  });
});
