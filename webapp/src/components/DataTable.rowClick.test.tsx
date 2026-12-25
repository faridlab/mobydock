import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataTable } from "./DataTable";

type Row = { id: string };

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

const columns: ColumnDef<Row, unknown>[] = [
  { id: "plain", header: "Plain", cell: () => <span>plain text</span> },
  {
    id: "editor",
    header: "Editor",
    // What an open cell editor renders: its own wrapper around a control.
    cell: () => (
      <div data-cell-editor>
        <span>editor body</span>
      </div>
    ),
  },
  {
    id: "options",
    header: "Options",
    // A select's options render in a portal with this role, outside any button or input.
    cell: () => (
      <div role="listbox" tabIndex={-1}>
        <div role="option" aria-selected="false" tabIndex={-1}>
          an option
        </div>
      </div>
    ),
  },
];

function renderTable(onRowClick: (row: Row) => void) {
  render(
    <MantineProvider>
      <DataTable<Row>
        data={[{ id: "r-1" }]}
        columns={columns}
        totalRows={1}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPaginationChange={() => {}}
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        onRowClick={onRowClick}
        withOptionsMenu={false}
      />
    </MantineProvider>,
  );
}

describe("opening a row from a click on it", () => {
  it("opens the row from a plain cell", () => {
    const open = vi.fn();
    renderTable(open);
    fireEvent.click(screen.getByText("plain text"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith({ id: "r-1" });
  });

  it("leaves a click inside an open cell editor to the editor", () => {
    const open = vi.fn();
    renderTable(open);
    fireEvent.click(screen.getByText("editor body"));
    expect(open).not.toHaveBeenCalled();
  });

  it("leaves a click on a select option to the select", () => {
    const open = vi.fn();
    renderTable(open);
    fireEvent.click(screen.getByText("an option"));
    expect(open).not.toHaveBeenCalled();
  });
});
