import { afterEach, describe, expect, it } from "vitest";
import { MAX_RECENTS, noteRecord, noteScreen, useRecents } from "./recents";

afterEach(() => {
  useRecents.getState().reset();
});

describe("what a person opened last", () => {
  it("lists the most recent first, and moves one opened again to the top", () => {
    noteScreen("order");
    noteScreen("product");
    noteRecord("order", "o-1", "Order 1");
    noteScreen("order");
    expect(useRecents.getState().items).toEqual([
      { kind: "screen", resource: "order" },
      { kind: "record", resource: "order", id: "o-1", title: "Order 1" },
      { kind: "screen", resource: "product" },
    ]);
  });

  it("keeps a screen and a record of the same resource apart, and two records by their ids", () => {
    noteScreen("order");
    noteRecord("order", "o-1", "A");
    noteRecord("order", "o-2", "B");
    expect(useRecents.getState().items).toHaveLength(3);
  });

  it("holds only the last few", () => {
    for (let i = 0; i < MAX_RECENTS + 3; i++) noteRecord("order", `o-${i}`, `Order ${i}`);
    const items = useRecents.getState().items;
    expect(items).toHaveLength(MAX_RECENTS);
    expect(items[0]).toMatchObject({ id: `o-${MAX_RECENTS + 2}` });
  });

  it("learns a record's name once it is read, in the same place", () => {
    noteRecord("order", "o-1");
    noteRecord("order", "o-1", "Order 1");
    expect(useRecents.getState().items).toEqual([
      { kind: "record", resource: "order", id: "o-1", title: "Order 1" },
    ]);
  });

  it("is kept in this browser", () => {
    noteScreen("order");
    expect(JSON.parse(localStorage.getItem("bb.recents") ?? "[]")).toEqual([
      { kind: "screen", resource: "order" },
    ]);
    useRecents.getState().reset();
    expect(localStorage.getItem("bb.recents")).toBeNull();
  });
});
