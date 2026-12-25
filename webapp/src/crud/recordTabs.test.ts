import { describe, expect, it } from "vitest";
import { recordTabsFor } from "./recordTabs";
import type { RecordTab } from "./types";

const component = () => null;
const tabs: RecordTab[] = [
  { id: "open", label: "Open", component },
  { id: "one", label: "One", permission: "fixture.things.view", component },
  {
    id: "two",
    label: "Two",
    permission: ["fixture.things.view", "fixture.items.viewAny"],
    component,
  },
];

describe("a resource's own record tabs", () => {
  it("offers a tab that names no permission to everyone", () => {
    expect(recordTabsFor({ recordTabs: tabs }, () => false).map((t) => t.id)).toEqual(["open"]);
  });

  it("offers a tab that names permissions only to a caller who holds every one", () => {
    const some = (p: string) => p === "fixture.things.view";
    expect(recordTabsFor({ recordTabs: tabs }, some).map((t) => t.id)).toEqual(["open", "one"]);
    expect(recordTabsFor({ recordTabs: tabs }, () => true).map((t) => t.id)).toEqual([
      "open",
      "one",
      "two",
    ]);
  });

  it("keys each tab apart from the fixed tabs and collections, and offers none when there are none", () => {
    expect(recordTabsFor({ recordTabs: tabs }, () => true)[0].key).toBe("own:open");
    expect(recordTabsFor({}, () => true)).toEqual([]);
  });
});
