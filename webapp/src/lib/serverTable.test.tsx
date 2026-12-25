import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { type ServerTableAsk, useServerTable } from "./serverTable";

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

/** A service of fifty numbered rows that pages, sorts by `n` and searches the text. */
function service() {
  return vi.fn(async (ask: ServerTableAsk) => {
    let all = Array.from({ length: 50 }, (_, i) => ({ n: i + 1, text: `row ${i + 1}` }));
    if (ask.search) all = all.filter((r) => r.text.includes(ask.search));
    if (ask.sort) all.sort((a, b) => (a.n - b.n) * (ask.sort?.desc ? -1 : 1));
    const from = (ask.page - 1) * ask.pageSize;
    return { rows: all.slice(from, from + ask.pageSize), total: all.length };
  });
}

describe("a table the service pages, sorts and searches", () => {
  it("asks for the first page in the order it opens in, and hands the table the rows and the total", async () => {
    const read = service();
    const { result } = renderHook(
      () => useServerTable({ key: ["a"], read, pageSize: 10, sort: [{ id: "n", desc: true }] }),
      { wrapper: wrap },
    );
    expect(result.current.props.isLoading).toBe(true);
    await waitFor(() => expect(result.current.props.data.length).toBe(10));
    expect(read).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      sort: { id: "n", desc: true },
      search: "",
    });
    expect(result.current.props.data[0].n).toBe(50);
    expect(result.current.props.totalRows).toBe(50);
  });

  it("asks for another page when it changes, and starts again on the first page after a new order", async () => {
    const read = service();
    const { result } = renderHook(
      () => useServerTable({ key: ["b"], read, pageSize: 10, sort: [{ id: "n", desc: false }] }),
      { wrapper: wrap },
    );
    await waitFor(() => expect(result.current.props.data.length).toBe(10));
    act(() => result.current.props.onPaginationChange({ pageIndex: 2, pageSize: 10 }));
    await waitFor(() => expect(result.current.props.data[0]?.n).toBe(21));
    act(() => result.current.props.onSortingChange([{ id: "n", desc: true }]));
    await waitFor(() => expect(result.current.props.data[0]?.n).toBe(50));
    expect(result.current.props.pagination.pageIndex).toBe(0);
  });

  it("asks for a search once typing pauses, trimmed, from the first page", async () => {
    const read = service();
    const { result } = renderHook(
      () => useServerTable({ key: ["c"], read, pageSize: 10, searchDelay: 20 }),
      { wrapper: wrap },
    );
    await waitFor(() => expect(result.current.props.data.length).toBe(10));
    act(() => result.current.props.onPaginationChange({ pageIndex: 3, pageSize: 10 }));
    await waitFor(() => expect(result.current.props.data[0]?.n).toBe(31));
    act(() => result.current.setSearch("  row 4 "));
    await waitFor(() => expect(result.current.searched).toBe(true));
    await waitFor(() => expect(result.current.props.totalRows).toBe(11));
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: "row 4" }));
  });

  it("reads nothing while it is not enabled, and says a failed read", async () => {
    const read = vi.fn(async () => {
      throw new Error("down");
    });
    const idle = renderHook(() => useServerTable({ key: ["d"], read, enabled: false }), {
      wrapper: wrap,
    });
    expect(read).not.toHaveBeenCalled();
    expect(idle.result.current.props.isLoading).toBe(false);
    const failing = renderHook(() => useServerTable({ key: ["e"], read }), { wrapper: wrap });
    await waitFor(() => expect(failing.result.current.props.error).toBeTruthy());
  });
});
