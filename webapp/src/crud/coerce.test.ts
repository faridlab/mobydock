import { describe, expect, it } from "vitest";
import { coerce } from "./coerce";

describe("coerce", () => {
  it("parses numbers, empty/null → null (clears the field)", () => {
    expect(coerce("number", "5")).toBe(5);
    expect(coerce("number", "12.5")).toBe(12.5);
    expect(coerce("number", "")).toBeNull();
    expect(coerce("number", null)).toBeNull();
  });

  it("normalizes booleans from string or bool", () => {
    expect(coerce("boolean", "true")).toBe(true);
    expect(coerce("boolean", true)).toBe(true);
    expect(coerce("boolean", "false")).toBe(false);
    expect(coerce("boolean", false)).toBe(false);
  });

  it("passes through string/text/enum/date/relation, null → empty string", () => {
    expect(coerce("string", "hi")).toBe("hi");
    expect(coerce("text", "long")).toBe("long");
    expect(coerce("enum", "active")).toBe("active");
    expect(coerce("date", "2025-01-01")).toBe("2025-01-01");
    expect(coerce("relation", "uuid-1")).toBe("uuid-1");
    expect(coerce("string", null)).toBe("");
  });
});
