import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import { generatedSources, parcelFields } from "@/test/fixtures";
import { type LiveResource, planFields, useLiveList, useLiveRecord } from "./live";

/**
 * A resource whose rows are named by something they only point at (`descriptor.enrich`): the facts are read once
 * for the page of rows and merged into each row by its id, so the list row and the record's own page name it the
 * same way. A failed read leaves the rows as they came.
 */

const rows = [
  { id: "p-1", code: "PX-1", status: "waiting", carrier: "post" },
  { id: "p-2", code: "PX-2", status: "packed", carrier: "courier" },
];
const parcelRepo = {
  findAll: vi.fn(async () => ({ data: rows, total: 2, page: 1, limit: 25 })),
  findById: vi.fn(async (id: string) => rows.find((r) => r.id === id) ?? null),
  count: vi.fn(),
  delete: vi.fn(),
};
const enrich = vi.fn(async (page: readonly Record<string, unknown>[]) =>
  Object.fromEntries(page.map((r) => [String(r.id), { subject: `Subject of ${String(r.code)}` }])),
);

beforeAll(() => {
  const built = buildResources(
    generatedSources(
      [{ module: "fixture_ship", entity: "Parcel", schema: parcelFields, repository: parcelRepo }],
      new Map<string, Record<string, unknown>>([
        [
          "parcel",
          {
            enrich,
            identity: {
              title: (row: Record<string, unknown>) =>
                typeof row.subject === "string" ? row.subject : undefined,
            },
          },
        ],
      ]),
    ),
  );
  registerResources(built.resources);
});

/** One query cache per test, kept across the hook's re-renders. */
function freshWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function live(): LiveResource {
  const descriptor = getResource("parcel");
  if (!descriptor) throw new Error("parcel is not registered");
  return { descriptor, plan: planFields(descriptor) } as LiveResource;
}

describe("facts a row reads from elsewhere", () => {
  it("are read once for the page and name each list row", async () => {
    const { result } = renderHook(() => useLiveList(live(), { page: 1, pageSize: 25 }), {
      wrapper: freshWrapper(),
    });
    await waitFor(() =>
      expect(result.current.rows.map((r) => r.name)).toEqual([
        "Subject of PX-1",
        "Subject of PX-2",
      ]),
    );
    expect(enrich).toHaveBeenCalledTimes(1);
    expect(enrich.mock.calls[0][0].map((r) => r.id)).toEqual(["p-1", "p-2"]);
  });

  it("name the record on its own page the same way", async () => {
    const { result } = renderHook(() => useLiveRecord(live(), "p-2"), { wrapper: freshWrapper() });
    await waitFor(() => expect(result.current.record?.name).toBe("Subject of PX-2"));
    expect(result.current.row?.subject).toBe("Subject of PX-2");
  });

  it("leave the rows as they came when the read fails", async () => {
    enrich.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useLiveRecord(live(), "p-1"), { wrapper: freshWrapper() });
    await waitFor(() => expect(result.current.row?.code).toBe("PX-1"));
    expect(result.current.row?.subject).toBeUndefined();
  });
});
