import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query-devtools", () => ({
  ReactQueryDevtools: (p: { buttonPosition?: string }) => (
    <div data-devtools={p.buttonPosition ?? "default"} />
  ),
}));

import { DEVTOOLS_BUTTON_SIZE, QueryDevtools } from "./QueryDevtools";

/** The devtools' floating button stays off a phone's lists, and off a wide screen's page actions. */
function at(width: number) {
  window.matchMedia = (q: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(q)?.[1] ?? 0);
    return {
      matches: width >= min,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <QueryDevtools />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe("the query devtools", () => {
  it("are not drawn on a phone screen, where their button covered the last row", () => {
    at(375);
    expect(document.querySelector("[data-devtools]")).toBeNull();
  });

  it("never use the library's own bottom-left button spot, a 48 px button over the rail's bell and avatar", () => {
    at(1440);
    expect(document.querySelector("[data-devtools]")?.getAttribute("data-devtools")).not.toBe(
      "bottom-left",
    );
  });

  it("keep their button a small dot at the left foot, under the rail's avatar and clear of the page", () => {
    at(1440);
    const dock = document.querySelector("[data-devtools-dock]") as HTMLElement;
    expect(dock).toBeTruthy();
    expect(dock.contains(document.querySelector("[data-devtools]"))).toBe(true);
    expect(dock.style.position).toBe("fixed");
    // Inside the rail's width (64 px) and flush with the window's bottom edge, below the avatar.
    expect(Number.parseInt(dock.style.left, 10)).toBeLessThan(64 - DEVTOOLS_BUTTON_SIZE);
    expect(dock.style.bottom).toBe("0px");
    // The button is shrunk to a dot that fits the 12 px strip under the avatar, by a rule scoped to the dock.
    expect(DEVTOOLS_BUTTON_SIZE).toBeLessThanOrEqual(12);
    const rule = dock.querySelector("style")?.textContent ?? "";
    expect(rule).toContain("[data-devtools-dock] .tsqd-open-btn-container");
    expect(rule).toContain(`width: ${DEVTOOLS_BUTTON_SIZE}px !important`);
    // The dock's own box does not move the panel's fixed positioning: no transform on it.
    expect(dock.style.transform).toBe("");
  });
});
