import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SortableGrid } from "./SortableGrid";

// Its own file: the drag-and-drop part is fetched once per module registry, and this test needs to see the moment
// before it arrives.

describe("SortableGrid leaves focus alone when it was not in the grid", () => {
  it("does not take focus from a control outside the grid as the dragging part lands", async () => {
    render(
      <MantineProvider>
        <button type="button">Save</button>
        <SortableGrid
          items={[{ id: "a" }, { id: "b" }]}
          getId={(r) => r.id}
          nameOf={(r) => r.id}
          label="Photos"
          onReorder={() => {}}
          renderItem={(r, _i, handle) => (
            <button type="button" {...handle}>
              {r.id}
            </button>
          )}
        />
      </MantineProvider>,
    );
    const save = screen.getByRole("button", { name: "Save" });
    save.focus();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "a" }).getAttribute("aria-roledescription")).toBe(
        "sortable",
      ),
    );
    expect(document.activeElement).toBe(save);
  });
});
