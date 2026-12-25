import { describe, expect, it } from "vitest";
import type { AnyResourceDescriptor } from "@/crud/types";
import { referenceLabel, shortId } from "./ReferenceValue";

const d = (labelField: string) =>
  ({ labelField }) as unknown as Pick<AnyResourceDescriptor, "labelField">;

const ID = "3f7a1c9e-1111-2222-3333-444455556666";

describe("referenceLabel", () => {
  it("prefixes the label with the entity's identifier", () => {
    // An account reads as "1-10100 Cash at Bank" — the number is how accountants
    // find it, the name is how everyone else reads it.
    expect(referenceLabel(d("name"), { account_number: "1-10100", name: "Cash at Bank" }, ID)).toBe(
      "1-10100 Cash at Bank",
    );
  });

  it("falls back to the identifier alone when the entity has no label", () => {
    expect(referenceLabel(d("name"), { journal_number: "JV-2026-0001" }, ID)).toBe("JV-2026-0001");
  });

  it("falls back to the label alone when the entity has no identifier", () => {
    expect(referenceLabel(d("name"), { name: "General Journal" }, ID)).toBe("General Journal");
  });

  it("does not repeat a value that is both identifier and label", () => {
    expect(referenceLabel(d("code"), { code: "IDR" }, ID)).toBe("IDR");
  });

  it("falls back to a short id when the row resolves to nothing readable", () => {
    // AccountingPost has no name or code; a truncated uuid beats a blank cell.
    expect(referenceLabel(d("name"), { source_type: "expense" }, ID)).toBe("3f7a1c9e…");
    expect(referenceLabel(d("name"), {}, ID)).toBe("3f7a1c9e…");
  });

  it("falls back to a short id before the row has loaded", () => {
    expect(referenceLabel(d("name"), undefined, ID)).toBe("3f7a1c9e…");
  });

  it("ignores non-scalar field values rather than rendering [object Object]", () => {
    expect(referenceLabel(d("name"), { name: { nested: true }, code: ["x"] }, ID)).toBe(
      "3f7a1c9e…",
    );
  });

  it("accepts a numeric identifier", () => {
    expect(referenceLabel(d("name"), { number: 42, name: "Batch" }, ID)).toBe("42 Batch");
  });
});

describe("shortId", () => {
  it("truncates a uuid with an ellipsis", () => {
    expect(shortId(ID)).toBe("3f7a1c9e…");
  });

  it("leaves an already-short id alone", () => {
    expect(shortId("abc")).toBe("abc");
  });
});
