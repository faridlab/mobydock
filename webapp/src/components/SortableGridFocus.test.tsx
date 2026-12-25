import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { SortableGrid } from "./SortableGrid";

// Its own file: the drag-and-drop part is fetched once per module registry, and these tests need to see the moment
// before it arrives.

const rows = [
  { id: "a", name: "Front" },
  { id: "b", name: "Side" },
];

function Rows() {
  const [captions, setCaptions] = useState<Record<string, string>>({ a: "front view", b: "" });
  return (
    <MantineProvider>
      <SortableGrid
        items={rows}
        getId={(r) => r.id}
        nameOf={(r) => r.name}
        label="Photos"
        layout="column"
        onReorder={() => {}}
        renderItem={(r, _i, handle) => (
          <div>
            <button type="button" {...handle}>
              {r.name}
            </button>
            <label>
              Caption {r.name}
              <input
                value={captions[r.id] ?? ""}
                onChange={(e) => setCaptions({ ...captions, [r.id]: e.target.value })}
              />
            </label>
          </div>
        )}
      />
    </MantineProvider>
  );
}

describe("SortableGrid keeps the cursor while the dragging part replaces the plain list", () => {
  it("returns focus and the caret to the field a person was typing in", async () => {
    render(<Rows />);
    const typing = screen.getByLabelText("Caption Front") as HTMLInputElement;
    typing.focus();
    typing.setSelectionRange(2, 5);
    expect(document.activeElement).toBe(typing);
    // Still the plain list: the dragging part has not arrived.
    expect(screen.getByRole("button", { name: "Front" }).getAttribute("aria-roledescription")).toBe(
      null,
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Front" }).getAttribute("aria-roledescription"),
      ).toBe("sortable"),
    );

    const landed = screen.getByLabelText("Caption Front") as HTMLInputElement;
    expect(landed).not.toBe(typing); // a new element: the old one went with the plain list
    expect(document.activeElement).toBe(landed);
    expect(landed.value).toBe("front view");
    expect([landed.selectionStart, landed.selectionEnd]).toEqual([2, 5]);
  });
});
