import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StickyActionBar } from "@/components/page/StickyActionBar";
import { floatingClearance, useFloatingBars } from "@/shell/floatingBars";
import { usePanel } from "@/shell/panel";
import { PanelToggle, toggleBottom } from "./RecordPanel";

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

/** A wide window: no `(max-width: …)` query matches. */
function wideWindow() {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

/** Every element measures this tall (jsdom lays nothing out). */
function measureAs(height: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 900,
    height,
    top: 0,
    left: 0,
    right: 900,
    bottom: height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

/** The toggle's positioned wrapper (Mantine's Indicator), found from its button. */
const toggleBox = () =>
  screen.getByRole("button", { name: /show/i }).closest("[data-lifted], .mantine-Indicator-root");

beforeEach(() => {
  wideWindow();
  usePanel.getState().reset();
  usePanel.setState({
    tabs: [{ key: "item:1", resource: "item", id: "1" }],
    active: "item:1",
    collapsed: true,
  });
  useFloatingBars.setState({ heights: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useFloatingBars.setState({ heights: {} });
});

describe("the folded record panel's show button", () => {
  it("sits at the screen's bottom right when nothing floats there", () => {
    show(<PanelToggle />);
    const box = toggleBox() as HTMLElement;
    expect(box.hasAttribute("data-lifted")).toBe(false);
    expect(box.style.bottom).toBe("");
  });

  it("rises above a pinned save bar floating at the foot of the screen", () => {
    measureAs(56);
    show(
      <>
        <StickyActionBar pinned primary={{ label: "Save" }} summary="2 unsaved changes" />
        <PanelToggle />
      </>,
    );
    const box = toggleBox() as HTMLElement;
    expect(box.getAttribute("data-lifted")).toBe("true");
    expect(box.style.bottom).toBe(`${toggleBottom(56)}px`);
    // Clear of the bar: its 16px float, its height and a gap.
    expect(toggleBottom(56)).toBeGreaterThan(16 + 56);
  });

  it("stays put beside a bar that sits in the page's flow, and drops back when the floating bar goes", () => {
    measureAs(56);
    const { rerender } = show(
      <>
        <StickyActionBar primary={{ label: "Save" }} />
        <PanelToggle />
      </>,
    );
    expect((toggleBox() as HTMLElement).style.bottom).toBe("");

    rerender(
      <MantineProvider>
        <StickyActionBar pinned primary={{ label: "Save" }} />
        <PanelToggle />
      </MantineProvider>,
    );
    expect((toggleBox() as HTMLElement).style.bottom).toBe(`${toggleBottom(56)}px`);

    rerender(
      <MantineProvider>
        <PanelToggle />
      </MantineProvider>,
    );
    expect((toggleBox() as HTMLElement).style.bottom).toBe("");
  });
});

describe("the floating bars register", () => {
  it("keeps the tallest bar on screen, and forgets a bar that goes", () => {
    expect(floatingClearance({})).toBe(0);
    const { report, clear } = useFloatingBars.getState();
    report("save", 56);
    report("phone", 72);
    expect(floatingClearance(useFloatingBars.getState().heights)).toBe(72);
    clear("phone");
    expect(floatingClearance(useFloatingBars.getState().heights)).toBe(56);
    clear("save");
    clear("never-there");
    expect(useFloatingBars.getState().heights).toEqual({});
  });
});
