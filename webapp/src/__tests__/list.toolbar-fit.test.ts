import { describe, expect, it } from "vitest";
import { buttonWidth, TOOLBAR_FILTERS, toolbarFilterCount } from "@/crud/listFilters";

/** How many named filters the toolbar's row holds at a given width: pure arithmetic over the row's room. */

const texts = ["Category", "Brand", "Featured", "Condition", "Stock"];
const base = { fixed: 500, texts, moreText: "More filters" };

describe("toolbarFilterCount", () => {
  it("keeps the usual three where the row has the room", () => {
    expect(toolbarFilterCount({ ...base, width: 1400 })).toBe(TOOLBAR_FILTERS);
  });

  it("keeps the usual three while the width is not measured yet", () => {
    expect(toolbarFilterCount({ ...base, width: 0 })).toBe(TOOLBAR_FILTERS);
  });

  it("gives up filters one by one as the row narrows, and never below none", () => {
    const counts = [1400, 1000, 860, 700, 500].map((width) =>
      toolbarFilterCount({ ...base, width }),
    );
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBe(3);
    expect(counts.at(-1)).toBe(0);
  });

  it("counts the More filters button once a filter is left out, and not when every filter fits", () => {
    const three = ["Category", "Brand", "Featured"];
    const need = three.reduce((n, t) => n + buttonWidth(t) + 8, 0) + 500 + 16;
    // Three filters and no overflow: no "More" button is needed.
    expect(toolbarFilterCount({ ...base, texts: three, width: need })).toBe(3);
    // A fourth filter brings the button, which the same width cannot hold beside three.
    expect(toolbarFilterCount({ ...base, texts: [...three, "Stock"], width: need })).toBeLessThan(
      3,
    );
  });

  it("never offers more filters than the list has", () => {
    expect(toolbarFilterCount({ ...base, texts: ["Category"], width: 1400 })).toBe(1);
    expect(toolbarFilterCount({ ...base, texts: [], width: 1400 })).toBe(0);
  });
});
