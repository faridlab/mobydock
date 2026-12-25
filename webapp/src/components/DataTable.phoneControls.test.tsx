import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildColumns } from "@/crud/columns";
import { listing } from "@/test/fixtures";

/**
 * A phone row keeps the row's controls in reach. It shows only the two values that matter most, so a switch or a
 * link further along the row used to fall off it: a column marked `control` (a yes/no switch, or one the resource
 * names) is drawn on a line of its own, live, on every row.
 */

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/crud/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/hooks")>()),
  useResourcePatch: () => ({ mutateAsync, isPending: false }),
}));

import { DataTable } from "./DataTable";
import { EditableCell } from "./datatable/EditableCell";

type Row = { id: string; name: string; a: string; b: string; c: string; visible: boolean };
const ROW: Row = { id: "r-1", name: "Drill", a: "alpha", b: "bravo", c: "charlie", visible: false };

const value = (id: "a" | "b" | "c", header: string): ColumnDef<Row, unknown> => ({
  id,
  header,
  accessorFn: (r) => r[id],
  meta: { priority: 1 },
  cell: ({ row }) => <span>{row.original[id]}</span>,
});

function columns(controls: boolean): ColumnDef<Row, unknown>[] {
  return [
    {
      id: "name",
      header: "Name",
      meta: { role: "title" },
      cell: ({ row }) => row.original.name,
    },
    value("a", "A"),
    value("b", "B"),
    value("c", "C"),
    {
      id: "order",
      header: "Order",
      // A link with no value of its own behind it: a control is drawn whatever the row holds.
      meta: controls ? { control: true } : {},
      cell: ({ row }) => <a href={`/orders/${row.original.id}`}>Order #1</a>,
    },
    {
      id: "visible",
      header: "Visible",
      accessorFn: (r) => r.visible,
      meta: controls ? { control: true } : {},
      cell: ({ row }) => (
        <EditableCell
          descriptor={listing}
          field="visible"
          kind="boolean"
          rowId={row.original.id}
          value={row.original.visible}
          presenter={null}
          row={row.original}
        />
      ),
    },
  ];
}

function table(controls: boolean, onRowClick = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <DataTable<Row>
          data={[ROW]}
          columns={columns(controls)}
          totalRows={1}
          pagination={{ pageIndex: 0, pageSize: 10 }}
          onPaginationChange={() => {}}
          sorting={[]}
          onSortingChange={() => {}}
          getRowId={(r) => r.id}
          onRowClick={onRowClick}
          withOptionsMenu={false}
        />
      </MantineProvider>
    </QueryClientProvider>,
  );
  return { onRowClick };
}

beforeEach(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("max-width"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  mutateAsync.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

describe("a phone row's controls", () => {
  it("draws every control column on a line of its own, with its header, past the two values", () => {
    table(true);
    expect(document.querySelector("[data-phone-row]"), "not drawn as phone rows").toBeTruthy();
    const line = document.querySelector("[data-phone-controls]") as HTMLElement;
    expect(line).toBeTruthy();
    expect(line.querySelector('[data-phone-control="order"]')?.textContent).toContain("Order");
    expect(screen.getByRole("link", { name: "Order #1" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Visible" })).toBeTruthy();
    // The values line still holds the two that matter most; the controls are not counted among them.
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByText("bravo")).toBeTruthy();
    expect(screen.queryByText("charlie")).toBeNull();
  });

  it("flips a yes/no switch in place on the phone, without opening the row", async () => {
    const { onRowClick } = table(true);
    fireEvent.click(screen.getByRole("switch", { name: "Visible" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(JSON.stringify(mutateAsync.mock.calls[0])).toContain('"visible":true');
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("leaves a column that is no control to the values, where the third falls off", () => {
    table(false);
    expect(document.querySelector("[data-phone-controls]")).toBeNull();
    expect(screen.queryByRole("link", { name: "Order #1" })).toBeNull();
  });
});

describe("which list columns are controls", () => {
  it("marks a yes/no field switched in its cell, and a column the resource names", () => {
    const meta = (d: typeof listing) =>
      Object.fromEntries(
        buildColumns(d, {}).map((c) => [
          c.id ?? (c as { accessorKey?: string }).accessorKey,
          c.meta?.control === true,
        ]),
      );
    const plain = meta(listing);
    expect(plain.visible).toBe(true);
    expect(plain.code).toBe(false);
    expect(plain.stock).toBe(false);
    const named = meta({ ...listing, columns: [{ field: "code", control: true }] });
    expect(named.code).toBe(true);
  });
});
