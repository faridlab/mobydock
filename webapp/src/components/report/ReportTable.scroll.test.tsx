import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ReportTable } from "./ReportTable";

/**
 * A report's table that is wider than its card says it scrolls: the section carries which edge has more behind
 * it, which the stylesheet draws as a fade. jsdom has no layout, so the scroller's measures are set by hand.
 */
interface Row {
  name: string;
}
const columns: ColumnDef<Row, unknown>[] = [{ id: "name", header: "Name", accessorKey: "name" }];

beforeAll(() => {
  setLocale("en");
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const measures = (
  el: HTMLElement,
  m: { scrollLeft: number; clientWidth: number; scrollWidth: number },
) => {
  for (const [key, value] of Object.entries(m)) {
    Object.defineProperty(el, key, { configurable: true, writable: true, value });
  }
};

describe("ReportTable sideways scroll", () => {
  it("marks the end edge when columns are hidden past it, then the start edge once scrolled", async () => {
    const { container } = render(
      <MantineProvider>
        <ReportTable rows={[{ name: "A" }]} columns={columns} label="Widgets" />
      </MantineProvider>,
    );
    const section = container.querySelector("section") as HTMLElement;
    const viewport = await waitFor(() => {
      const found = section.querySelector<HTMLElement>(".mantine-ScrollArea-viewport");
      expect(found).toBeTruthy();
      return found as HTMLElement;
    });

    measures(viewport, { scrollLeft: 0, clientWidth: 800, scrollWidth: 960 });
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
    expect(section.dataset.moreEnd).toBe("true");
    expect(section.dataset.moreStart).toBeUndefined();

    measures(viewport, { scrollLeft: 160, clientWidth: 800, scrollWidth: 960 });
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
    expect(section.dataset.moreEnd).toBeUndefined();
    expect(section.dataset.moreStart).toBe("true");
  });

  it("marks nothing when the table fits", async () => {
    const { container } = render(
      <MantineProvider>
        <ReportTable rows={[{ name: "A" }]} columns={columns} label="Widgets" />
      </MantineProvider>,
    );
    const section = container.querySelector("section") as HTMLElement;
    const viewport = await waitFor(() => {
      const found = section.querySelector<HTMLElement>(".mantine-ScrollArea-viewport");
      expect(found).toBeTruthy();
      return found as HTMLElement;
    });
    measures(viewport, { scrollLeft: 0, clientWidth: 800, scrollWidth: 800 });
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
    expect(section.dataset.moreEnd).toBeUndefined();
    expect(section.dataset.moreStart).toBeUndefined();
  });
});
