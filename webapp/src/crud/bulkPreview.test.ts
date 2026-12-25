import { describe, expect, it } from "vitest";
import { applyLabel, parseBulkPreview, refusalGroups } from "./bulkPreview";

const body = {
  success: true,
  data: {
    willChange: [
      { id: "a", changes: [{ field: "category", from: "meal", to: "travel" }] },
      { id: "b", changes: [{ field: "category", from: "lodging", to: "travel" }] },
    ],
    unchanged: ["c"],
    refused: [
      { id: "d", code: "locked", message: "a posted claim is locked" },
      { id: "e", code: "locked", message: "a posted claim is locked" },
      { id: "f", code: "refused", message: "id 'f' not found" },
    ],
    total: 6,
  },
};

describe("a bulk edit's preview", () => {
  it("reads the service's three lists", () => {
    const p = parseBulkPreview(body);
    expect(p.willChange.map((r) => r.id)).toEqual(["a", "b"]);
    expect(p.willChange[0]?.changes[0]).toEqual({ field: "category", from: "meal", to: "travel" });
    expect(p.unchanged).toEqual(["c"]);
    expect(p.total).toBe(6);
  });

  it("reads the lists in snake case too, as the app's transport hands them over", () => {
    const snake = {
      data: { will_change: body.data.willChange, unchanged: [], refused: [], total: 2 },
    };
    expect(parseBulkPreview(snake).willChange.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("groups the refused rows by why, the largest group first", () => {
    expect(refusalGroups(parseBulkPreview(body))).toEqual([
      { message: "a posted claim is locked", ids: ["d", "e"] },
      { message: "id 'f' not found", ids: ["f"] },
    ]);
  });

  it("names on the button what applying does", () => {
    const p = parseBulkPreview(body);
    expect(applyLabel(p, 6)).toBe("Change 2, skip 3");
    expect(applyLabel({ ...p, refused: [] }, 6)).toBe("Change 2");
    expect(applyLabel({ ...p, willChange: [] }, 6)).toBe("Nothing to change");
    expect(applyLabel(null, 6)).toBe("Apply to 6");
  });
});
