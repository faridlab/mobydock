import { describe, expect, it } from "vitest";
import { emptyFor, unavailableOffline } from "./emptyView";

describe("an empty list that was narrowed", () => {
  it("names the search and the filters that emptied it, and the one way out", () => {
    expect(
      emptyFor("Expense claims", " budi ", [
        { label: "Status", value: "Approved" },
        { label: "Category", value: "Travel" },
      ]),
    ).toEqual({
      sentence: "No expense claims match “budi” with Status: Approved and Category: Travel.",
      clear: "Clear the search and filters",
    });
    expect(emptyFor("Expense claims", "", [{ label: "Status", value: "Approved" }])).toEqual({
      sentence: "No expense claims match Status: Approved.",
      clear: "Clear the filter",
    });
    expect(emptyFor("Expense claims", "budi", [])?.clear).toBe("Clear the search");
  });

  it("says nothing of its own for a list nobody narrowed", () => {
    expect(emptyFor("Expense claims", "  ", [])).toBeNull();
  });
});

describe("a list that cannot be read offline", () => {
  it("says it is unavailable, not that it is empty", () => {
    expect(unavailableOffline("Orders")).toEqual({
      sentence: "Orders are not available offline.",
      body: "This list is not kept on this device. Reconnect to read it.",
    });
    expect(unavailableOffline("Expense claims").sentence).toBe(
      "Expense claims are not available offline.",
    );
  });
});
