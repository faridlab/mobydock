import { describe, expect, it } from "vitest";
import { z } from "zod";
import { deriveFields, humanize, valueWords } from "@/crud/introspect";

/**
 * Proves the engine can "read the model" from a Zod schema: field kinds
 * (enum/number/boolean/relation) are derived automatically, so columns/forms
 * don't need to be hand-written per resource. Uses an inline schema so it runs
 * without any generated entities (the skeleton ships src/generated empty).
 */
const sampleSchema = z.object({
  name: z.string(),
  pricing_type: z.enum(["per_unit", "flat", "tiered"]),
  base_price: z.number(),
  is_active: z.boolean(),
  category_id: z.string().uuid(),
});

describe("deriveFields (Zod schema introspection)", () => {
  const byName = Object.fromEntries(deriveFields(sampleSchema).map((f) => [f.name, f]));

  it("enum field → kind 'enum' with values from the schema", () => {
    expect(byName.pricing_type.kind).toBe("enum");
    expect(byName.pricing_type.enumValues).toContain("per_unit");
  });

  it("number field → kind 'number'", () => {
    expect(byName.base_price.kind).toBe("number");
  });

  it("boolean field → kind 'boolean'", () => {
    expect(byName.is_active.kind).toBe("boolean");
  });

  it("uuid + _id suffix → kind 'relation'", () => {
    expect(byName.category_id.kind).toBe("relation");
  });

  it("non-optional field → required", () => {
    expect(byName.name.required).toBe(true);
  });
});

describe("humanize", () => {
  it("snake_case → sentence case, drops trailing _id", () => {
    expect(humanize("base_price")).toBe("Base price");
    expect(humanize("category_id")).toBe("Category");
  });

  it("names a flag by what it says and a rolling window in words", () => {
    expect(humanize("is_visible")).toBe("Visible");
    expect(humanize("sold_30d")).toBe("Sold in 30 days");
    // Only a leading "is_" is grammar; inside a name it is a word.
    expect(humanize("this_is_it")).toBe("This is it");
  });

  it("keeps an acronym's spelling wherever it falls", () => {
    expect(humanize("sku")).toBe("SKU");
    expect(humanize("variant_sku")).toBe("Variant SKU");
    expect(humanize("sni_number")).toBe("SNI number");
    expect(humanize("mpn")).toBe("MPN");
    expect(humanize("image_url")).toBe("Image URL");
    expect(humanize("tax_id_number")).toBe("Tax ID number");
    expect(humanize("manual_pdf")).toBe("Manual PDF");
  });

  it('drops a money field\'s trailing "amount", and keeps a field called only that', () => {
    expect(humanize("price_amount")).toBe("Price");
    expect(humanize("refund_amount")).toBe("Refund");
    expect(humanize("totalAmount")).toBe("Total");
    expect(humanize("amount")).toBe("Amount");
    expect(humanize("amount_paid")).toBe("Amount paid");
  });
});

describe("valueWords", () => {
  it('reads an enum value as words and never drops its "amount"', () => {
    expect(valueWords("partial_amount")).toBe("Partial amount");
    expect(valueWords("fullAmount")).toBe("Full amount");
    expect(valueWords("in_transit")).toBe("In transit");
    expect(valueWords("sku_mismatch")).toBe("SKU mismatch");
    // The same name as a field is headed the field's way.
    expect(humanize("partial_amount")).toBe("Partial");
  });
});
