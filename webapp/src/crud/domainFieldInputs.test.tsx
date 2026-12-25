import { describe, expect, it } from "vitest";
import { resolveDomainInput } from "./domainFieldInputs";
import type { FieldKind, FieldMeta } from "./types";

const meta = (name: string, kind: FieldKind): FieldMeta => ({ name, kind, required: false });

describe("resolveDomainInput", () => {
  it("maps domain-named fields to a specialized input", () => {
    for (const [name, kind] of [
      ["nik", "string"],
      ["npwp", "string"],
      ["nomor_polisi", "string"],
      ["postal_code", "string"],
      ["email", "string"],
      ["website_url", "string"],
      ["bank_account", "string"],
      ["password", "string"],
      ["discount_percent", "number"],
      ["weight", "number"],
      ["latitude", "number"],
      ["pin_longitude", "number"],
      ["lng", "number"],
    ] as const) {
      expect(resolveDomainInput(meta(name, kind)), name).toBeDefined();
    }
  });

  it("draws stars only for a rating the schema caps at five", () => {
    const capped = (name: string, max?: number) => ({ ...meta(name, "number"), max });
    for (const name of ["rating", "overall_rating"]) {
      expect(resolveDomainInput(capped(name, 5)), name).toBeDefined();
      // Uncapped, or capped elsewhere: five stars would hide what the field holds.
      expect(resolveDomainInput(capped(name)), name).toBeUndefined();
      expect(resolveDomainInput(capped(name, 10)), name).toBeUndefined();
    }
  });

  it("respects kind — a money number isn't a percentage/weight", () => {
    expect(resolveDomainInput(meta("base_price", "number"))).toBeUndefined();
    expect(resolveDomainInput(meta("quantity", "number"))).toBeUndefined();
    // A word that only ends like a coordinate stays a plain number.
    expect(resolveDomainInput(meta("salon", "number"))).toBeUndefined();
  });

  it("leaves plain fields to the kind switch", () => {
    expect(resolveDomainInput(meta("name", "string"))).toBeUndefined();
    expect(resolveDomainInput(meta("description", "text"))).toBeUndefined();
    expect(resolveDomainInput(meta("is_active", "boolean"))).toBeUndefined();
  });
});
