import { describe, expect, it } from "vitest";
import { keepActiveTabInView } from "./tabStrip";

/** jsdom has no layout: the boxes the strip and its active tab report are set by hand. */
function strip(opts: {
  scrollWidth: number;
  clientWidth: number;
  scrollLeft: number;
  tab: { left: number; width: number } | null;
}) {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollWidth", { value: opts.scrollWidth });
  Object.defineProperty(el, "clientWidth", { value: opts.clientWidth });
  el.scrollLeft = opts.scrollLeft;
  el.getBoundingClientRect = () =>
    ({ left: 0, right: opts.clientWidth, width: opts.clientWidth }) as DOMRect;
  if (opts.tab) {
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.setAttribute("data-active", "true");
    const { left, width } = opts.tab;
    tab.getBoundingClientRect = () => ({ left, right: left + width, width }) as DOMRect;
    el.append(tab);
  }
  return el;
}

describe("keepActiveTabInView", () => {
  it("centres a tab that sits half behind the right edge", () => {
    const el = strip({
      scrollWidth: 700,
      clientWidth: 343,
      scrollLeft: 0,
      tab: { left: 300, width: 80 },
    });
    keepActiveTabInView(el);
    // the tab's centre (340) moves to the strip's centre (171.5)
    expect(el.scrollLeft).toBeCloseTo(168.5);
  });

  it("leaves the strip alone when the tab is already fully in view", () => {
    const el = strip({
      scrollWidth: 700,
      clientWidth: 343,
      scrollLeft: 50,
      tab: { left: 100, width: 80 },
    });
    keepActiveTabInView(el);
    expect(el.scrollLeft).toBe(50);
  });

  it("never scrolls past the end of the strip", () => {
    const el = strip({
      scrollWidth: 400,
      clientWidth: 343,
      scrollLeft: 0,
      tab: { left: 300, width: 80 },
    });
    keepActiveTabInView(el);
    expect(el.scrollLeft).toBe(57);
  });

  it("brings back a tab hidden behind the left edge", () => {
    const el = strip({
      scrollWidth: 700,
      clientWidth: 343,
      scrollLeft: 200,
      tab: { left: -30, width: 80 },
    });
    keepActiveTabInView(el);
    expect(el.scrollLeft).toBeCloseTo(200 + 10 - 171.5);
  });

  it("does nothing for a strip that fits, or with no active tab", () => {
    const fits = strip({
      scrollWidth: 343,
      clientWidth: 343,
      scrollLeft: 0,
      tab: { left: 300, width: 80 },
    });
    keepActiveTabInView(fits);
    expect(fits.scrollLeft).toBe(0);
    expect(() =>
      keepActiveTabInView(strip({ scrollWidth: 700, clientWidth: 343, scrollLeft: 0, tab: null })),
    ).not.toThrow();
    expect(() => keepActiveTabInView(null)).not.toThrow();
  });
});
