import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { listing } from "@/test/fixtures";
import { buildColumns } from "./columns";
import type { AnyResourceDescriptor } from "./types";

afterEach(cleanup);

type Row = Record<string, unknown>;

/** A listing whose stock is kept on its parts when it is a bundle: the bundle's own cell cannot change it. */
const locking: AnyResourceDescriptor = {
  ...listing,
  editors: {
    stock: {
      locked: (row: Row) => (row.kind === "bundle" ? "Stock is kept on each part" : undefined),
    },
  },
};

/** The stock cell of one row, drawn as the list draws it. */
function stockCell(row: Row) {
  const col = buildColumns<Row>(locking, {}).find(
    (c) => (c as { accessorKey?: string }).accessorKey === "stock",
  ) as ColumnDef<Row, unknown> & { cell: (ctx: unknown) => ReactNode };
  const node = col.cell({ row: { original: row }, getValue: () => row.stock });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>{node}</MantineProvider>
    </QueryClientProvider>,
  ).container;
}

describe("a cell its editor locks for a row", () => {
  it("edits for a row it does not lock", () => {
    const cell = stockCell({ id: "a", kind: "simple", stock: 4, name: "Drill" });
    expect(cell.querySelector("[data-editable-cell]")).toBeTruthy();
    expect(cell.querySelector("[data-locked-cell]")).toBeNull();
  });

  it("shows a locked row's value read-only, the reason as its title", () => {
    const cell = stockCell({ id: "b", kind: "bundle", stock: 9, name: "Kit" });
    expect(cell.querySelector("[data-editable-cell]")).toBeNull();
    const locked = cell.querySelector("[data-locked-cell]");
    expect(locked?.getAttribute("title")).toBe("Stock is kept on each part");
    expect(locked?.textContent).toContain("9");
  });
});
