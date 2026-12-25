import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { res } from "@/test/fixtures";
import { useResourceList, useResourceListFetch } from "./hooks";
import { NO_ROWS } from "./wire";

const findAll = vi.fn();
const parcel = res({ name: "parcel", repository: () => ({ findAll }) as never });
const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe("a list no row can meet", () => {
  it("is answered empty without asking the service", async () => {
    const params = { page: 1, pageSize: 25, filters: [NO_ROWS] };
    const { result } = renderHook(
      () => ({ list: useResourceList(parcel, params), fetch: useResourceListFetch(parcel) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.data).toMatchObject({ data: [], total: 0 }));
    expect(await result.current.fetch({ ...params, page: 2 })).toMatchObject({ data: [] });
    expect(findAll).not.toHaveBeenCalled();
  });
});
