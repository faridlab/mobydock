import { describe, expect, it } from "vitest";
import { z } from "zod";
import { schemaFieldErrors, schemaResolver } from "./schemaErrors";

const schema = z.object({
  name: z.string().max(10, { message: "Must be at most 10 characters" }),
  code: z.string().nullable().optional(),
  cap: z.number().nullable().optional(),
});

describe("schemaFieldErrors", () => {
  it("passes values the schema takes, reading numbers from what was typed", () => {
    expect(schemaFieldErrors(schema, { name: "Annual", code: "", cap: "12" })).toBeNull();
  });

  it("reports a required field left blank as missing, in the screen's own words when it has them", () => {
    expect(schemaFieldErrors(schema, { name: "", code: "AL" })).toEqual({
      name: "This field is required",
    });
    expect(schemaFieldErrors(schema, { name: "" }, { name: "Name it the way people ask" })).toEqual(
      {
        name: "Name it the way people ask",
      },
    );
  });

  it("states the schema's own limit when a value breaks it, in the shared wording", () => {
    expect(schemaFieldErrors(schema, { name: "A very long name" })).toEqual({
      name: "This field must be at most 10 characters",
    });
  });
});

describe("schemaResolver", () => {
  const options = { fields: {}, shouldUseNativeValidation: false } as never;

  it("words every problem by the shared table and hands back the parsed values", async () => {
    const generated = z.object({
      name: z.string().max(10, { message: "Must be at most 10 characters" }),
      qty: z.number().superRefine((v, ctx) => {
        if (!(v >= 0))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "This field must not be negative",
            params: { code: "non_negative" },
          });
      }),
    });
    const resolve = schemaResolver(generated);
    const refused = await resolve({ qty: -1 }, undefined, options);
    expect(refused.errors).toMatchObject({
      name: { message: "This field is required" },
      qty: { message: "This field must not be negative" },
    });
    const long = await resolve({ name: "A very long name", qty: 1 }, undefined, options);
    expect(long.errors).toMatchObject({
      name: { message: "This field must be at most 10 characters" },
    });
    const ok = await resolve({ name: "Ok", qty: 2 }, undefined, options);
    expect(ok).toEqual({ values: { name: "Ok", qty: 2 }, errors: {} });
  });

  it("checks what `prepare` makes of the typed values", async () => {
    const resolve = schemaResolver(z.object({ qty: z.number() }), (v: Record<string, unknown>) => ({
      qty: Number(v.qty),
    }));
    expect(await resolve({ qty: "3" }, undefined, options)).toEqual({
      values: { qty: 3 },
      errors: {},
    });
  });
});
