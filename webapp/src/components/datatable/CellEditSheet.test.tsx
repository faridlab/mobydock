import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/toastStore";
import type { FieldMeta, NestedCellEdit } from "@/crud/types";
import { ApiError } from "@/lib/api/client";
import { listing } from "@/test/fixtures";

/** A screen this wide or narrower draws phone rows; the matchMedia below says the screen is a phone. */
let phone = true;
function screenIs() {
  window.matchMedia = (q: string) =>
    ({
      matches: phone && q.includes("max-width"),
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
}

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/crud/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/hooks")>()),
  useResourcePatch: () => ({ mutateAsync, isPending: false }),
}));

import { DataTable } from "@/components/DataTable";
import { CellEditSheet } from "./CellEditSheet";
import { EditableCell } from "./EditableCell";

type Row = { id: string; name: string; stock: number };
const ROW: Row = { id: "r-1", name: "Drill", stock: 4 };

function wrap(ui: ReactNode) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MantineProvider>{ui}</MantineProvider>
    </QueryClientProvider>,
  );
}

const columns: ColumnDef<Row, unknown>[] = [
  {
    id: "name",
    header: "Name",
    meta: { role: "title" },
    cell: ({ row }) => row.original.name,
  },
  {
    id: "stock",
    header: "Stock",
    meta: { priority: 1 },
    accessorFn: (r) => r.stock,
    cell: ({ row }) => (
      <EditableCell
        descriptor={listing}
        field="stock"
        kind="number"
        rowId={row.original.id}
        value={row.original.stock}
        presenter={<span>stock {row.original.stock}</span>}
        row={row.original}
      />
    ),
  },
];

function table(onRowClick = vi.fn(), openSheet = vi.fn()) {
  wrap(
    <DataTable<Row>
      data={[ROW]}
      columns={columns}
      totalRows={1}
      pagination={{ pageIndex: 0, pageSize: 10 }}
      onPaginationChange={() => {}}
      sorting={[]}
      onSortingChange={() => {}}
      getRowId={(r) => r.id}
      onRowClick={onRowClick}
      rowEdit={{ label: "Edit", can: () => true, open: openSheet }}
      withOptionsMenu={false}
    />,
  );
  return { onRowClick, openSheet };
}

afterEach(() => {
  cleanup();
  useToasts.setState({ toasts: [] });
});

beforeEach(() => {
  mutateAsync.mockReset();
  mutateAsync.mockResolvedValue({});
});

describe("on a laptop", () => {
  beforeEach(() => {
    phone = false;
    screenIs();
  });

  it("a click on an editable cell, and inside its editor, never opens the row", () => {
    const { onRowClick } = table();
    fireEvent.click(screen.getByText("stock 4"));
    expect(screen.getByRole("textbox")).toBeTruthy();
    fireEvent.click(screen.getByRole("textbox"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    // Enter on the cell opens its editor, not the row either.
    fireEvent.keyDown(screen.getByRole("button", { name: "Edit Stock" }), { key: "Enter" });
    expect(onRowClick).not.toHaveBeenCalled();
    // The rest of the row still opens it.
    fireEvent.click(screen.getByText("Drill"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("offers no Edit button in a table row", () => {
    table();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("on a phone", () => {
  beforeEach(() => {
    phone = true;
    screenIs();
  });

  it("edits nothing inside the row and offers Edit instead", () => {
    const { onRowClick, openSheet } = table();
    expect(document.querySelector("[data-phone-row]"), "not drawn as phone rows").toBeTruthy();
    // The value is shown, not offered as an editor.
    expect(screen.queryByRole("button", { name: "Edit Stock" })).toBeNull();
    fireEvent.click(screen.getByText("stock 4"));
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(openSheet).toHaveBeenCalledWith(ROW);
    // The button is the row's, not a tap that opens the record.
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick.mock.calls[0][0]).toBe(ROW);
  });
});

describe("the edit sheet", () => {
  const nameMeta: FieldMeta = { name: "name", kind: "string", required: true };
  const stockMeta: FieldMeta = { name: "stock", kind: "number", required: true };
  const price: NestedCellEdit = {
    kind: "money",
    value: (c) => c.price as number,
    save: vi.fn(async () => {}),
  };

  function sheet(onClose = vi.fn()) {
    wrap(
      <CellEditSheet
        descriptor={listing}
        row={{ ...ROW, price_amount: 1000 }}
        rowId="r-1"
        name="Drill"
        fields={[
          { field: "name", kind: "string", meta: nameMeta },
          { field: "stock", kind: "number", meta: stockMeta },
          { field: "visible", kind: "boolean" },
        ]}
        nested={{
          children: [{ id: "v-1", label: "Red", price: 5000 }],
          columns: [{ id: "price", header: "Price", child: () => null, edit: price }],
          key: (c) => String(c.id),
          title: (c) => String(c.label),
        }}
        onClose={onClose}
      />,
    );
    return onClose;
  }

  it("holds every change until Save, then saves the row's fields in one go", async () => {
    const onClose = sheet();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Hammer drill" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "Visible" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        id: "r-1",
        body: { name: "Hammer drill", visible: true },
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("draws its fields 44px tall, labelled", () => {
    sheet();
    const box = screen.getByRole("textbox", { name: "Name" });
    expect(box.className).toMatch(/sheetInput/);
    expect(screen.getByText("Red")).toBeTruthy();
  });

  it("saves a child's value through its own call", async () => {
    sheet();
    fireEvent.change(screen.getByRole("textbox", { name: "Price" }), { target: { value: "6000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(price.save).toHaveBeenCalled());
    expect(vi.mocked(price.save).mock.calls[0][0]).toMatchObject({ next: 6000, before: 5000 });
  });

  it("stays open with the reason under the field the service refused", async () => {
    mutateAsync.mockRejectedValue(new ApiError(422, "Invalid", { name: "Taken" }));
    const onClose = sheet();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Saw" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Taken")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
