import { describe, expect, it } from "vitest";
import { sameState } from "./nestedStatus";

describe("a nested row's state against its parent's", () => {
  it("is the same however each was written", () => {
    expect(sameState("active", "Active", undefined, "status")).toBe(true);
    expect(sameState("on_sale", "On sale", undefined, "status")).toBe(true);
    expect(sameState("ACTIVE", "active", undefined, undefined)).toBe(true);
  });

  it("reads a stored value through the resource's own words", () => {
    const d = { name: "item", valueLabels: { en: { status: { live: "On sale" } } } };
    expect(sameState("live", "On sale", d as never, "status")).toBe(true);
  });

  it("differs when the words differ, and when the parent has none", () => {
    expect(sameState("inactive", "Active", undefined, "status")).toBe(false);
    expect(sameState("active", undefined, undefined, "status")).toBe(false);
  });
});
