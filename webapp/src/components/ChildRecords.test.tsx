import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChildRelation } from "@/crud/childRelations";
import { registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { ticketNote } from "@/test/fixtures";
import { useChildCount } from "./ChildRecords";

/**
 * The count beside a record's child collection must be that record's own.
 *
 * The count is a list read filtered by the key the child carries back to its parent. A service that
 * ignores a filter it does not support answers with the whole collection, and its total would read as
 * "four notes" on a ticket none of them belong to.
 */
const repository = { findAll: vi.fn() };
const pageOf = (data: unknown[], total: number) => ({
  data,
  total,
  page: 1,
  limit: 1,
  totalPages: total,
  hasNext: false,
  hasPrev: false,
});

beforeAll(() => {
  // A list that shows only the body: the key would be left out of its rows unless it is asked for.
  registerResources([
    {
      ...ticketNote,
      listFields: ["body"],
      repository: () => repository,
    } as unknown as AnyResourceDescriptor,
  ]);
});

beforeEach(() => repository.findAll.mockReset());

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

/** The collection a ticket offers: its notes, tied to it by `ticket_id`. */
const notes: ChildRelation = {
  resource: "ticket-note",
  fk: "ticket_id",
  label: "Notes",
  owned: true,
  role: "MENU",
  depth: 0,
};
const relation = () => notes;

describe("a record's child count", () => {
  it("asks for the collection filtered to the record, with the key it filters on", async () => {
    repository.findAll.mockResolvedValue(pageOf([{ id: "n-1", ticket_id: "t-1" }], 3));
    const { result } = renderHook(() => useChildCount(relation(), "t-1"), { wrapper });
    await waitFor(() => expect(result.current.data?.total).toBe(3));

    const [query, wire] = repository.findAll.mock.calls[0];
    expect(wire["ticket_id[eq]"]).toBe("t-1");
    expect(query.limit).toBe(1);
    // The key is requested even where the list's own columns would leave it out.
    expect(String(wire.fields)).toContain("ticketId");
  });

  it("shows no count when the service answered with another record's rows", async () => {
    // The filter was not applied: the one row read back belongs to another ticket.
    repository.findAll.mockResolvedValue(pageOf([{ id: "n-9", ticket_id: "t-other" }], 4));
    const { result } = renderHook(() => useChildCount(relation(), "t-1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it("keeps a count of zero, which has no row to check", async () => {
    repository.findAll.mockResolvedValue(pageOf([], 0));
    const { result } = renderHook(() => useChildCount(relation(), "t-1"), { wrapper });
    await waitFor(() => expect(result.current.data?.total).toBe(0));
  });
});
