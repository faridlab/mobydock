import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { reordered } from "./SortableGrid";
import { SortableGridImpl as SortableGrid } from "./SortableGridImpl";

const photos = [
  { id: "a", name: "Front" },
  { id: "b", name: "Side" },
  { id: "c", name: "Back" },
];

/** A beat between keystrokes, as a person leaves one: the grid measures the tiles after a pick-up. */
const beat = () => new Promise((done) => setTimeout(done, 30));

const view = (onReorder = vi.fn()) => {
  const out = render(
    <MantineProvider>
      <SortableGrid
        items={photos}
        getId={(p) => p.id}
        nameOf={(p) => `Photo ${p.name}`}
        label="Photos"
        onReorder={onReorder}
        renderItem={(p, _i, handle) => (
          <button type="button" {...handle}>
            {p.name}
          </button>
        )}
      />
    </MantineProvider>,
  );
  // jsdom lays nothing out: give each tile a place in one row, 100px apart, so moves have somewhere to go.
  screen.getAllByRole("listitem").forEach((tile, i) => {
    const rect = {
      x: i * 100,
      y: 0,
      left: i * 100,
      top: 0,
      width: 90,
      height: 90,
      right: i * 100 + 90,
      bottom: 90,
    };
    tile.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  });
  return { ...out, onReorder };
};

describe("SortableGrid", () => {
  it("moves one id to its new place and keeps the rest in order", () => {
    expect(reordered(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reordered(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });

  it("gives every tile a handle a screen reader knows can be moved", () => {
    view();
    const handles = screen.getAllByRole("button");
    expect(handles).toHaveLength(3);
    for (const handle of handles) {
      expect(handle.getAttribute("aria-roledescription")).toBe("sortable");
      expect(handle.getAttribute("aria-describedby")).toBeTruthy();
    }
    expect(screen.getByRole("list", { name: "Photos" })).toBeTruthy();
  });

  it("moves a tile with the keyboard: Space picks it up, an arrow moves it, Space drops it", async () => {
    const { onReorder } = view();
    const first = screen.getByRole("button", { name: "Front" });
    first.focus();

    await act(async () => {
      fireEvent.keyDown(first, { key: " ", code: "Space" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: "ArrowRight", code: "ArrowRight" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: " ", code: "Space" });
    });

    expect(onReorder).toHaveBeenCalledWith(["b", "a", "c"], { from: 0, to: 1 });
  });

  it("leaves the order alone when a move is cancelled", async () => {
    const { onReorder } = view();
    const first = screen.getByRole("button", { name: "Front" });
    first.focus();

    await act(async () => {
      fireEvent.keyDown(first, { key: " ", code: "Space" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: "ArrowRight", code: "ArrowRight" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    });

    expect(onReorder).not.toHaveBeenCalled();
  });
});
