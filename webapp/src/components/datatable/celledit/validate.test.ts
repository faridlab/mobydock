import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { setLocale } from "@/lib/i18n";
import { listing } from "@/test/fixtures";
import { validateField } from "./validate";

afterEach(() => setLocale("en"));

const update = listing.schema.update;

describe("a cell edit's refusal", () => {
  it("says a too-long text in English", () => {
    setLocale("en");
    expect(validateField(update, "name", "x".repeat(41))).toBe(
      "This field must be at most 40 characters",
    );
  });

  it("says it in Indonesian when the screen is", () => {
    setLocale("id");
    expect(validateField(update, "name", "x".repeat(41))).toBe("Kolom ini maksimal 40 karakter");
  });

  it("words a number below its minimum in the language of the screen", () => {
    setLocale("id");
    expect(validateField(update, "stock", -1)).toBe("Kolom ini tidak boleh negatif");
    setLocale("en");
    expect(validateField(update, "stock", -1)).toBe("This field must not be negative");
  });

  it("reads a blank required value as the short Required", () => {
    const required = z.object({ name: z.string() });
    setLocale("en");
    expect(validateField(required, "name", undefined)).toBe("Required");
    setLocale("id");
    expect(validateField(required, "name", undefined)).toBe("Wajib diisi");
  });

  it("keeps a message the schema wrote itself", () => {
    const own = z.object({ code: z.string().max(3, "Three letters at most") });
    setLocale("id");
    expect(validateField(own, "code", "abcd")).toBe("Three letters at most");
  });

  it("words a message the schema generator wrote as the table's own English sentence", () => {
    const generated = z.object({
      name: z.string().max(40, { message: "This field must be at most 40 characters" }),
      qty: z.number().superRefine((v, ctx) => {
        if (!(Number(v) >= 1))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "This field must be at least 1",
            params: { code: "min", min: 1 },
          });
      }),
    });
    setLocale("id");
    expect(validateField(generated, "name", "x".repeat(41))).toBe("Kolom ini maksimal 40 karakter");
    expect(validateField(generated, "qty", 0)).toBe("Kolom ini minimal 1");
    setLocale("en");
    expect(validateField(generated, "qty", 0)).toBe("This field must be at least 1");
  });

  it("passes a value the schema accepts, and a field it knows nothing about", () => {
    expect(validateField(update, "name", "fine")).toBeNull();
    expect(validateField(update, "nothing", "x")).toBeNull();
  });
});
