import { describe, expect, it } from "vitest";
import { isMorphType, isRawField } from "./rawFields";

const fields = [
  "id",
  "number",
  "customer_id",
  "payable_type",
  "payable_id",
  "version",
  "kind_type",
];

describe("isRawField", () => {
  it("hides the version counter and a morph type", () => {
    expect(isRawField({}, "version", fields)).toBe(true);
    expect(isRawField({}, "payable_type", fields)).toBe(true);
    // A `_type` with no `_id` beside it is an ordinary field (a kind of thing), not a morph type.
    expect(isMorphType("kind_type", fields)).toBe(false);
    expect(isRawField({}, "kind_type", fields)).toBe(false);
  });

  it("hides a key it cannot name, and keeps one that names a record", () => {
    expect(isRawField({}, "payable_id", fields)).toBe(true);
    expect(isRawField({}, "customer_id", fields, (n) => n === "customer_id")).toBe(false);
    expect(isRawField({}, "number", fields)).toBe(false);
  });

  it("shows what a resource opts in", () => {
    expect(isRawField({ rawFields: ["version", "payable_id"] }, "version", fields)).toBe(false);
    expect(isRawField({ rawFields: ["version", "payable_id"] }, "payable_id", fields)).toBe(false);
  });
});
