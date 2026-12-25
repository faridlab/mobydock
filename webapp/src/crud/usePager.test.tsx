import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { fromApi } from "./paging";
import { RecordPager, usePager } from "./usePager";

beforeAll(() => {
  // Mantine reads matchMedia during render; jsdom doesn't provide it.
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  // Mantine's Select draws through ScrollArea, which observes its own size.
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const wrap = ({ children }: { children: ReactNode }) => (
  <MantineProvider>{children}</MantineProvider>
);

describe("usePager", () => {
  it("starts on the first page, with nowhere to go back to", () => {
    const { result } = renderHook(() => usePager({ cursors: false }), { wrapper: wrap });
    expect(result.current.canPrev).toBe(false);
    expect(result.current.request.page).toBe(1);
  });

  it("walks forward once it has been told what came back", () => {
    const { result } = renderHook(() => usePager({ pageSize: 50, cursors: false }), {
      wrapper: wrap,
    });
    act(() => result.current.absorb(fromApi(50, { total: 500, count_mode: "exact" })));
    expect(result.current.canNext).toBe(true);
    act(() => result.current.next());
    expect(result.current.request.page).toBe(2);
    expect(result.current.canPrev).toBe(true);
  });

  it("returns to the start when the page size changes", () => {
    const { result } = renderHook(() => usePager({ pageSize: 25, cursors: false }), {
      wrapper: wrap,
    });
    act(() => result.current.absorb(fromApi(25, { total: 500 })));
    act(() => result.current.next());
    act(() => result.current.setPageSize(100));
    expect(result.current.request.page).toBe(1);
    expect(result.current.state.pageSize).toBe(100);
  });

  it("resets, because a cursor only means anything for the query that issued it", () => {
    const { result } = renderHook(() => usePager({ cursors: true }), { wrapper: wrap });
    act(() =>
      result.current.absorb(fromApi(50, { count_mode: "none", has_more: true, next_cursor: "c1" })),
    );
    act(() => result.current.next());
    expect(result.current.request.after).toBe("c1");
    act(() => result.current.reset());
    expect(result.current.request.after).toBeUndefined();
  });
});

function Band({
  cursors,
  noun,
  rows = 50,
  compact,
}: {
  cursors?: boolean;
  noun?: string;
  rows?: number;
  compact?: boolean;
}) {
  const pager = usePager({ pageSize: 50, cursors: cursors ?? false });
  return (
    <>
      <button type="button" onClick={() => pager.absorb(fromApi(rows, { total: rows ? 500 : 0 }))}>
        load
      </button>
      <RecordPager pager={pager} noun={noun} compact={compact} />
    </>
  );
}

describe("RecordPager", () => {
  it("offers no page numbers — the promise the keyset walk cannot keep", () => {
    render(<Band />, { wrapper: wrap });
    fireEvent.click(screen.getByText("load"));
    // Previous / Next (and First deeper in), nothing that looks like numbered pages.
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button", { name: "2" })).toBeNull();
  });

  it("counts rows and disables Previous at the start", () => {
    render(<Band />, { wrapper: wrap });
    fireEvent.click(screen.getByText("load"));
    expect(screen.getByText(/Rows 1–50 of/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty("disabled", true);
  });

  it("names the rows by what they are, and an empty page says none of them", () => {
    render(<Band noun="requests" />, { wrapper: wrap });
    fireEvent.click(screen.getByText("load"));
    expect(screen.getByText(/^Showing 1–50 of .* requests$/)).toBeTruthy();
    cleanup();
    render(<Band noun="requests" rows={0} />, { wrapper: wrap });
    fireEvent.click(screen.getByText("load"));
    expect(screen.getByText("No requests")).toBeTruthy();
  });

  it("draws one short row on a narrow list: Previous, the range, Next", () => {
    render(<Band compact />, { wrapper: wrap });
    fireEvent.click(screen.getByText("load"));
    const bar = document.querySelector("[data-compact-pager]") as HTMLElement;
    expect(bar.textContent).toContain("1–50 of 500");
    expect(screen.queryByText("Rows per page")).toBeNull();
    expect(screen.queryByRole("button", { name: "First" })).toBeNull();
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty("disabled", false);
  });
});
