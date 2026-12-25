import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerResources } from "./registry";
import type { AnyResourceDescriptor } from "./types";
import { type RefSpec, useRefLookups, withMissingReadById } from "./useRefLookups";

/**
 * How a page of rows resolves the references its service did not expand.
 *
 * The cost model is the point: one `id[in]` read per target resource for the
 * distinct ids on screen, cached like any list read (so paging back is free),
 * and a refused read (a reader without the target's permission) that resolves
 * nothing rather than erroring — the caller shows the raw id.
 */
const employeeFindAll = vi.fn();
const skillFindAll = vi.fn();

const withRepo = (name: string, findAll: ReturnType<typeof vi.fn>): AnyResourceDescriptor =>
  ({
    name,
    // biome-ignore lint/suspicious/noExplicitAny: stub repository for the port the hook reads
    repository: () => ({ findAll }) as any,
  }) as AnyResourceDescriptor;

registerResources([withRepo("employee", employeeFindAll), withRepo("skill", skillFindAll)]);

const SPECS: RefSpec[] = [
  { field: "employee_id", resource: "employee", reads: ["first_name"] },
  { field: "skill_id", resource: "skill", reads: ["name"] },
];

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapperFor(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  employeeFindAll.mockReset();
  skillFindAll.mockReset();
  employeeFindAll.mockResolvedValue({
    data: [
      { id: "e1", first_name: "Rania" },
      { id: "e2", first_name: "Putri" },
    ],
  });
  skillFindAll.mockResolvedValue({ data: [{ id: "s9", name: "Kotlin" }] });
});

describe("useRefLookups", () => {
  it("reads each target once, batched over the distinct ids on screen", async () => {
    const rows = [
      { employee_id: "e1", skill_id: "s9" },
      { employee_id: "e2", skill_id: "s9" },
      { employee_id: "e1", skill_id: null },
    ];
    const { result } = renderHook(({ rs, data }) => useRefLookups(rs, data), {
      wrapper: wrapperFor(makeClient()),
      initialProps: { rs: SPECS, data: rows },
    });

    await waitFor(() => expect(result.current.get("employee_id")?.get("e1")).toBeDefined());

    // One call per resource, ids deduplicated and sorted into one `id[in]`.
    expect(employeeFindAll).toHaveBeenCalledTimes(1);
    const [, wire] = employeeFindAll.mock.calls[0];
    expect(wire["id[in]"]).toBe("e1,e2");
    expect(skillFindAll).toHaveBeenCalledTimes(1);
    expect(skillFindAll.mock.calls[0][1]["id[in]"]).toBe("s9");

    expect(result.current.get("employee_id")?.get("e2")).toEqual({ id: "e2", first_name: "Putri" });
    expect(result.current.get("skill_id")?.get("s9")).toEqual({ id: "s9", name: "Kotlin" });
  });

  it("does not re-read a cached id set, and reads again only for a new one", async () => {
    const client = makeClient();
    const { result, rerender } = renderHook(({ rs, data }) => useRefLookups(rs, data), {
      wrapper: wrapperFor(client),
      initialProps: { rs: SPECS as RefSpec[], data: [{ employee_id: "e1" }] },
    });
    await waitFor(() => expect(result.current.get("employee_id")?.get("e1")).toBeDefined());
    expect(employeeFindAll).toHaveBeenCalledTimes(1);

    // A fresh array with the SAME ids: served from the list cache (staleTime).
    rerender({ rs: SPECS, data: [{ employee_id: "e1" }, { employee_id: "e1" }] });
    await waitFor(() => expect(result.current.get("employee_id")?.get("e1")).toBeDefined());
    expect(employeeFindAll).toHaveBeenCalledTimes(1);

    // A NEW id joins the page: one more batch, for the new set only.
    rerender({ rs: SPECS, data: [{ employee_id: "e1" }, { employee_id: "e2" }] });
    await waitFor(() => expect(result.current.get("employee_id")?.get("e2")).toBeDefined());
    expect(employeeFindAll).toHaveBeenCalledTimes(2);
    expect(employeeFindAll.mock.calls[1][1]["id[in]"]).toBe("e1,e2");
  });

  it("a refused read resolves nothing rather than erroring", async () => {
    // 403 for the whole batch: the reader lacks the target's permission. The
    // hook answers an empty map — the cell falls back to the raw id, and the
    // list itself never enters an error state.
    employeeFindAll.mockRejectedValue({ status: 403, message: "Forbidden" });
    const { result } = renderHook(({ rs, data }) => useRefLookups(rs, data), {
      wrapper: wrapperFor(makeClient()),
      initialProps: { rs: SPECS, data: [{ employee_id: "e1", skill_id: "s9" }] },
    });

    await waitFor(() => expect(result.current.get("skill_id")?.get("s9")).toBeDefined());
    expect(result.current.get("employee_id")?.get("e1")).toBeUndefined();
  });

  it("asks for nothing when no row carries an id", async () => {
    const { result } = renderHook(({ rs, data }) => useRefLookups(rs, data), {
      wrapper: wrapperFor(makeClient()),
      initialProps: { rs: SPECS, data: [{ employee_id: null, skill_id: null }] },
    });
    expect(result.current.get("employee_id")?.size ?? 0).toBe(0);
    expect(employeeFindAll).not.toHaveBeenCalled();
    expect(skillFindAll).not.toHaveBeenCalled();
  });
});

describe("a service whose list ignores the id filter", () => {
  it("reads the ids its answer left out one by one, and leaves a refused one unresolved", async () => {
    const findById = vi.fn(async (id: string) => {
      if (id === "o3") throw new Error("forbidden");
      return { id, number: `N-${id}` };
    });
    // The list answers with its newest page, which holds only one of the three ids on screen.
    const findAll = vi.fn().mockResolvedValue({
      data: [
        { id: "o1", number: "N-o1" },
        { id: "x", number: "N-x" },
      ],
    });
    registerResources([
      {
        name: "parcel-order",
        // biome-ignore lint/suspicious/noExplicitAny: stub repository for the ports the hook reads
        repository: () => ({ findAll, findById }) as any,
      } as AnyResourceDescriptor,
    ]);
    const rows = [{ order_id: "o1" }, { order_id: "o2" }, { order_id: "o3" }];
    const { result } = renderHook(
      () =>
        useRefLookups([{ field: "order_id", resource: "parcel-order", reads: ["number"] }], rows),
      { wrapper: wrapperFor(makeClient()) },
    );
    await waitFor(() => expect(result.current.get("order_id")?.get("o2")?.number).toBe("N-o2"));
    expect(result.current.get("order_id")?.get("o1")?.number).toBe("N-o1");
    expect(result.current.get("order_id")?.has("o3")).toBe(false);
    expect(findById.mock.calls.map(([id]) => id).sort()).toEqual(["o2", "o3"]);
  });

  it("reads each id on its own when the list refuses the id filter outright", async () => {
    const findById = vi.fn(async (id: string) => ({ id, name: `Name ${id}` }));
    const findAll = vi.fn().mockRejectedValue({ status: 400, message: "Invalid query" });
    registerResources([
      {
        name: "strict-product",
        // biome-ignore lint/suspicious/noExplicitAny: stub repository for the ports the hook reads
        repository: () => ({ findAll, findById }) as any,
      } as AnyResourceDescriptor,
    ]);
    const { result } = renderHook(
      () =>
        useRefLookups(
          [{ field: "product_id", resource: "strict-product" }],
          [{ product_id: "p1" }, { product_id: "p2" }],
        ),
      { wrapper: wrapperFor(makeClient()) },
    );
    await waitFor(() => expect(result.current.get("product_id")?.get("p2")?.name).toBe("Name p2"));
    expect(findById.mock.calls.map(([id]) => id).sort()).toEqual(["p1", "p2"]);
  });

  it("asks nothing more when the list answered every id", async () => {
    const findById = vi.fn();
    const rows = [{ employee_id: "e1" }, { employee_id: "e2" }];
    const found = await withMissingReadById(
      // biome-ignore lint/suspicious/noExplicitAny: stub repository
      { repository: () => ({ findById }) as any },
      ["e1", "e2"],
      rows.map((r) => ({ id: r.employee_id })),
    );
    expect(found).toHaveLength(2);
    expect(findById).not.toHaveBeenCalled();
  });
});
