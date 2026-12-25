import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { shelf } from "@/test/fixtures";
import { crudKeys, useResourceDelete } from "./hooks";
import type { AnyResourceDescriptor } from "./types";

/**
 * Deleting a record from its own page reads the resource's lists again, but not the record just deleted: the page
 * is about to leave, and asking the service for that record again only earns a 404.
 */
describe("after a delete", () => {
  it("reads the lists again and leaves the deleted record's own read alone", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const remove = vi.fn(async () => undefined);
    const d = {
      ...shelf,
      repository: () => ({ delete: remove }),
    } as unknown as AnyResourceDescriptor;
    const readRecord = vi.fn(async () => ({ id: "s1" }));
    const readOther = vi.fn(async () => ({ id: "s2" }));
    const readList = vi.fn(async () => ({ data: [] }));

    const { result } = renderHook(
      () => ({
        record: useQuery({ queryKey: crudKeys(d.name).detail("s1"), queryFn: readRecord }),
        other: useQuery({ queryKey: crudKeys(d.name).detail("s2"), queryFn: readOther }),
        list: useQuery({ queryKey: crudKeys(d.name).list({ page: 1 }), queryFn: readList }),
        remove: useResourceDelete(d),
      }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.list.isSuccess && result.current.record.isSuccess).toBe(true),
    );

    await act(() => result.current.remove.mutateAsync("s1"));

    expect(remove).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(readList).toHaveBeenCalledTimes(2));
    expect(readOther).toHaveBeenCalledTimes(2);
    expect(readRecord).toHaveBeenCalledTimes(1);
  });
});
