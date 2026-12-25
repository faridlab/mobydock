import { beforeEach, describe, expect, it } from "vitest";
import { middleShort } from "@/components/shell/RecordPanel";
import { MAX_TABS, PANEL_WIDTH, usePanel } from "@/shell/panel";

/** The record panel's tabs: opened once each, the oldest closing past the limit, kept across reloads. */
const st = () => usePanel.getState();

beforeEach(() => st().reset());

describe("the record panel's tabs", () => {
  it("opens a record once however often it is chosen, and shows it", () => {
    st().open("order", "a");
    st().open("customer", "b");
    st().open("order", "a");
    expect(st().tabs.map((t) => t.key)).toEqual(["order:a", "customer:b"]);
    expect(st().active).toBe("order:a");
  });

  it("closes the oldest tab past the limit", () => {
    for (let i = 0; i <= MAX_TABS; i++) st().open("order", String(i));
    expect(st().tabs).toHaveLength(MAX_TABS);
    expect(st().tabs[0].id).toBe("1");
    expect(st().active).toBe(`order:${MAX_TABS}`);
  });

  it("shows the neighbour when the tab in view closes, and nothing when the last one does", () => {
    st().open("order", "a");
    st().open("order", "b");
    st().open("order", "c");
    st().activate("order:b");
    st().close("order:b");
    expect(st().active).toBe("order:c");
    st().close("order:c");
    st().close("order:a");
    expect(st().active).toBeNull();
  });

  it("steps the tab in view onto another record of its list, or onto that record's own tab", () => {
    st().open("order", "a");
    st().open("order", "b");
    st().replace("order:b", "c");
    expect(st().tabs.map((t) => t.key)).toEqual(["order:a", "order:c"]);
    st().replace("order:c", "a");
    expect(st().tabs.map((t) => t.key)).toEqual(["order:a"]);
    expect(st().active).toBe("order:a");
  });

  it("names a tab once its record is read", () => {
    st().open("order", "a");
    st().setTitle("order:a", "INV-0008");
    expect(st().tabs[0].title).toBe("INV-0008");
  });

  it("opening a record brings a folded panel back, and its width stays within bounds", () => {
    st().open("order", "a");
    st().setCollapsed(true);
    st().open("order", "b");
    expect(st().collapsed).toBe(false);
    st().setWidth(10_000);
    expect(st().width).toBe(PANEL_WIDTH.max);
    st().setWidth(1);
    expect(st().width).toBe(PANEL_WIDTH.min);
  });

  it("keeps the tabs in this browser, and survives a store that cannot be read", () => {
    st().open("order", "a");
    const saved = JSON.parse(localStorage.getItem("bb.panel") ?? "{}");
    expect(saved.tabs.map((t: { key: string }) => t.key)).toEqual(["order:a"]);
    localStorage.setItem("bb.panel", "{not json");
    // A blocked or broken store only costs the kept tabs.
    expect(() => st().open("order", "b")).not.toThrow();
  });
});

describe("middleShort", () => {
  it("keeps a short name whole and shortens a long one in its middle, keeping its end", () => {
    expect(middleShort("INV-0008")).toBe("INV-0008");
    const short = middleShort("ETL/2026/XI/17/R669/0008");
    expect(short).toHaveLength(22);
    expect(short.endsWith("R669/0008")).toBe(true);
    expect(short).toContain("…");
  });
});
