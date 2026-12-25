import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SortableGrid } from "./SortableGrid";

const photos = [
  { id: "a", name: "Front" },
  { id: "b", name: "Side" },
];

describe("SortableGrid, fetched on demand", () => {
  it("draws its tiles at once, then gains dragging when the drag-and-drop part arrives", async () => {
    render(
      <MantineProvider>
        <SortableGrid
          items={photos}
          getId={(p) => p.id}
          nameOf={(p) => p.name}
          label="Photos"
          layout="column"
          gap={8}
          onReorder={() => {}}
          renderItem={(p, _i, handle) => (
            <button type="button" {...handle}>
              {p.name}
            </button>
          )}
        />
      </MantineProvider>,
    );
    // The first paint already has the list, laid out as it will stay.
    const list = screen.getByRole("list", { name: "Photos" });
    expect(list.getAttribute("data-layout")).toBe("column");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Front" }).getAttribute("aria-roledescription")).toBe(
      null,
    );
    // The handle takes the drag-and-drop attributes once its code is in.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Front" }).getAttribute("aria-roledescription"),
      ).toBe("sortable"),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
