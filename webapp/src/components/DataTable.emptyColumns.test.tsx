import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataTable } from "./DataTable";

type Row = { id: string; name: string; note: string; amount: string; size: string };

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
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
});

afterEach(cleanup);

const col = (id: keyof Row, header: string, meta?: object): ColumnDef<Row, unknown> => ({
  id,
  header,
  accessorFn: (r) => r[id],
  cell: ({ row }) => <span>{String(row.original[id])}</span>,
  ...(meta ? { meta } : {}),
});

const columns: ColumnDef<Row, unknown>[] = [
  col("name", "Name", { keep: true, role: "title" }),
  col("note", "Note"),
  col("amount", "Amount"),
  col("size", "Size"),
];

const rows: Row[] = [
  { id: "1", name: "A", note: "—", amount: "", size: "L" },
  { id: "2", name: "B", note: "—", amount: "", size: "M" },
];

function renderTable(
  props: Partial<Parameters<typeof DataTable<Row>>[0]> = {},
  data: Row[] = rows,
  cols = columns,
) {
  render(
    <MantineProvider>
      <DataTable<Row>
        data={data}
        columns={cols}
        totalRows={data.length}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPaginationChange={() => {}}
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        withOptionsMenu={false}
        {...props}
      />
    </MantineProvider>,
  );
}

const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent?.trim());

describe("columns that are empty on the whole page", () => {
  it("keeps them by default: a table that did not ask draws every column", () => {
    renderTable();
    expect(headers()).toEqual(expect.arrayContaining(["Note", "Amount", "Size"]));
  });

  it("leaves out a column whose every value is empty or a dash, and says which", () => {
    const told = vi.fn();
    renderTable({ hideEmptyColumns: true, onEmptyHiddenChange: told });
    const names = headers().join("|");
    expect(names).toContain("Name");
    expect(names).toContain("Size");
    expect(names).not.toContain("Note");
    expect(names).not.toContain("Amount");
    expect(told).toHaveBeenLastCalledWith(["note", "amount"]);
  });

  it("keeps a column that has one value, even if the others are empty", () => {
    renderTable({ hideEmptyColumns: true }, [{ ...rows[0], note: "Fragile" }, rows[1]]);
    expect(headers().join("|")).toContain("Note");
  });

  it("keeps a column marked keepEmpty, and one a person asked to see", () => {
    renderTable(
      { hideEmptyColumns: true, shownColumns: new Set(["amount"]) },
      rows,
      columns.map((c) => (c.id === "note" ? { ...c, meta: { keepEmpty: true } } : c)),
    );
    const names = headers().join("|");
    expect(names).toContain("Note");
    expect(names).toContain("Amount");
  });

  it("never leaves out the record's name or a column with no value to read", () => {
    const bare: ColumnDef<Row, unknown>[] = [
      { ...col("name", "Name", { role: "title" }) },
      { id: "act", header: "Act", cell: () => <span>go</span> },
    ];
    renderTable({ hideEmptyColumns: true }, [{ ...rows[0], name: "" }], bare);
    expect(headers().join("|")).toContain("Name");
    expect(headers().join("|")).toContain("Act");
  });

  it("hides nothing while the page is loading or holds no rows", () => {
    renderTable({ hideEmptyColumns: true }, []);
    expect(headers().join("|")).toContain("Note");
  });
});
