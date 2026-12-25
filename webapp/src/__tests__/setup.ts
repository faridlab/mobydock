import { afterEach } from "vitest";
import { resetAppearance } from "@/lib/appearance";
import { loadLocale, resetI18n } from "@/lib/i18n/core";
import { resetResourceLabels } from "@/lib/i18n/labelStore";
import { usePanel } from "@/shell/panel";
import { usePins } from "@/shell/pins";

// Both languages' words are in before any test runs, so a test reads and switches language without waiting.
await Promise.all([loadLocale("en"), loadLocale("id")]);

/**
 * Browser APIs jsdom does not implement but every Mantine screen touches:
 * `matchMedia` (responsive hooks) and `ResizeObserver` (ScrollArea, Popover).
 * Installed only when absent, so a test that needs a particular answer can
 * still assign its own.
 */
if (typeof window !== "undefined") {
  window.matchMedia ??= ((query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;

  // Lists bring a chosen entry into view (the search palette's arrow keys); jsdom lays nothing out.
  Element.prototype.scrollIntoView ??= () => {};

  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// The record panel keeps its tabs in memory for the page's life, as a browser would; each test starts with none.
afterEach(() => {
  usePanel.getState().reset();
  usePins.getState().reset();
  // A test that switches the language or names a resource leaves the next one in English, unnamed.
  resetI18n();
  resetResourceLabels();
  // Nor does one leave the interface dark for the next.
  resetAppearance();
  // Nor the columns one chose in a list.
  if (typeof localStorage !== "undefined")
    for (const key of Object.keys(localStorage))
      if (key.startsWith("bb.columns.")) localStorage.removeItem(key);
});
