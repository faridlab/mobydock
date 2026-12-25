import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChildRelation } from "@/crud/childRelations";

// Each collection's count, as the service would answer it.
vi.mock("@/components/ChildRecords", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useChildCount: (r: { resource: string }) => ({
    data: { total: r.resource === "region" ? 4 : 12 },
  }),
}));
// Two collections have a list in the menu; a third has none.
vi.mock("@/menu", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  appOfKey: (key: string) => (key === "note" ? undefined : { id: "geo" }),
}));
const go = vi.fn();
vi.mock("@/paths", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGo: () => go,
}));

const { SummaryCard } = await import("./RecordDetailPage");

afterEach(() => {
  cleanup();
  go.mockClear();
});

const rel = (resource: string, label: string): ChildRelation =>
  ({ resource, fk: "country_id", label, owned: true, role: "MENU" }) as unknown as ChildRelation;

describe("the cards layout's summary", () => {
  it("opens each collection's list from its row, narrowed to the record", async () => {
    render(
      <MantineProvider>
        <SummaryCard
          collections={[rel("region", "Regions"), rel("town", "Towns"), rel("note", "Notes")]}
          parentId="c1"
          values={{}}
        />
      </MantineProvider>,
    );
    const town = screen.getByText("Towns").closest("button");
    expect(town).not.toBeNull();
    await act(async () => {
      fireEvent.click(town as HTMLElement);
    });
    expect(go).toHaveBeenCalledTimes(1);
    expect(go.mock.calls[0][0]).toMatch(/^\/geo\/town\?where=/);
    // A collection with no list of its own stays a plain count.
    expect(screen.getByText("Notes").closest("button")).toBeNull();
    // The first collection keeps its "See …" link under the rows too.
    expect(screen.getByText(/4/, { selector: "button.bb-summary-link" })).toBeTruthy();
  });
});
