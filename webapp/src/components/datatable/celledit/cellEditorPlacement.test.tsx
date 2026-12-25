import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CellEditorApi, CellEditorFrame } from "./CellEditorFrame";

/**
 * Where the floating editor sits on its cell. jsdom lays nothing out, so what is held here is the placement the
 * frame asks for: centred on the cell, so an editor wider than a narrow column grows to both sides (into the
 * gutters of the cells beside it) and never only to the right, over the next column's value. The measured result,
 * in a real browser, is in the change's evidence.
 */
afterEach(cleanup);

const api: CellEditorApi = {
  value: 100,
  draft: 100,
  setDraft: vi.fn(),
  commit: vi.fn(),
  pick: vi.fn(),
  cancel: vi.fn(),
  error: null,
  pending: false,
  variant: "cell",
  field: "stock",
};

const floating = (minWidth?: number) => {
  render(
    <MantineProvider>
      <CellEditorFrame api={api} presenter="100" minWidth={minWidth}>
        <input aria-label="Stock" />
      </CellEditorFrame>
    </MantineProvider>,
  );
  return screen.getByLabelText("Stock").parentElement as HTMLElement;
};

describe("the cell editor's placement", () => {
  it("is centred on its cell, so it grows to both sides and not only over the next column", () => {
    const box = floating(112);
    expect(box.style.left).toBe("50%");
    expect(box.style.transform).toBe("translate(-50%, -50%)");
  });

  it("is at least as wide as its cell, and as wide as its kind needs", () => {
    expect(floating().style.minWidth).toBe("100%");
    cleanup();
    expect(floating(112).style.minWidth).toBe("max(100%, 112px)");
  });
});
