import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DataTable } from "./DataTable";

// A fitted table hides columns by estimate, then one more for each time it still measures wider than its
// room. That extra count belongs to the rows it was measured with: a page whose long values overflowed must
// not leave a column hidden on the next page (another tab, a filter) whose values fit.

type Row = { id: string; name: string; a: string; b: string; c: string; wide?: boolean };

const ROOM = 900;
/** Every drawn column takes 200px; a row marked `wide` pushes the table 200px past that. */
const drawnWidth = (table: HTMLElement) =>
  table.querySelectorAll("thead th").length * 200 + (table.querySelector("[data-wide]") ? 200 : 0);

const realRect = HTMLElement.prototype.getBoundingClientRect;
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
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const width =
      this.tagName === "TABLE" ? drawnWidth(this) : this.hasAttribute("data-cell-grid") ? ROOM : 0;
    return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, width, height: 0 } as DOMRect;
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
});
afterEach(cleanup);

const col = (id: "name" | "a" | "b" | "c", meta: object): ColumnDef<Row, unknown> => ({
  id,
  header: id,
  accessorFn: (r) => r[id],
  cell: ({ row }) => (
    <span data-wide={id === "name" && row.original.wide ? "" : undefined}>{row.original[id]}</span>
  ),
  meta: { minWidth: 200, ...meta },
});

// Four columns of 200px fit the 900px room by estimate (and stay over the phone-row width); a wide row draws them 1000px wide.
const columns = [
  col("name", { keep: true, role: "title" }),
  col("a", { priority: 1 }),
  col("b", { priority: 2 }),
  col("c", { priority: 3 }),
];

const row = (id: string, wide = false): Row => ({ id, name: id, a: "a", b: "b", c: "c", wide });

const table = (data: Row[]) => (
  <MantineProvider>
    <DataTable<Row>
      data={data}
      columns={columns}
      totalRows={data.length}
      pagination={{ pageIndex: 0, pageSize: 20 }}
      onPaginationChange={() => {}}
      sorting={[]}
      onSortingChange={() => {}}
      getRowId={(r) => r.id}
      fit
    />
  </MantineProvider>
);

const hidden = (container: HTMLElement) =>
  container.querySelector("[data-cell-grid]")?.getAttribute("data-fit-hidden");

describe("DataTable fit correction", () => {
  it("hides one more column when the drawn table overflows its room", () => {
    const { container } = render(table([row("1", true), row("2")]));
    expect(hidden(container)).toBe("c");
  });

  it("shows every column again when the next rows fit", () => {
    const { container, rerender } = render(table([row("1", true), row("2")]));
    expect(hidden(container)).toBe("c");
    rerender(table([row("3"), row("4")]));
    expect(hidden(container)).toBe("");
  });

  it("does not add up across pages that each overflow by one column", () => {
    const { container, rerender } = render(table([row("1", true)]));
    rerender(table([row("2", true)]));
    rerender(table([row("3", true)]));
    expect(hidden(container)).toBe("c");
  });

  it("keeps the correction while the same rows are drawn again", () => {
    const { container, rerender } = render(table([row("1", true), row("2")]));
    rerender(table([row("1", true), row("2")]));
    expect(hidden(container)).toBe("c");
  });
});

describe("DataTable fitted name column", () => {
  const nameHeader = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>("thead th")].find(
      (th) => th.textContent === "name",
    );

  it("may draw the name narrower than its estimate, down to its floor, while fitted", () => {
    const { container } = render(table([row("1")]));
    expect(nameHeader(container)?.style.minWidth).toBe("120px");
  });

  it("keeps room for a picture beside the name", () => {
    const pictured = [
      col("name", { keep: true, role: "title", picture: "square" }),
      ...columns.slice(1),
    ];
    const { container } = render(
      <MantineProvider>
        <DataTable<Row>
          data={[row("1")]}
          columns={pictured}
          totalRows={1}
          pagination={{ pageIndex: 0, pageSize: 20 }}
          onPaginationChange={() => {}}
          sorting={[]}
          onSortingChange={() => {}}
          fit
        />
      </MantineProvider>,
    );
    expect(nameHeader(container)?.style.minWidth).toBe("160px");
  });

  it("keeps the name's full width in a table that scrolls instead of fitting", () => {
    const { container } = render(
      <MantineProvider>
        <DataTable<Row>
          data={[row("1")]}
          columns={columns}
          totalRows={1}
          pagination={{ pageIndex: 0, pageSize: 20 }}
          onPaginationChange={() => {}}
          sorting={[]}
          onSortingChange={() => {}}
        />
      </MantineProvider>,
    );
    expect(nameHeader(container)?.style.minWidth).toBe("200px");
  });
});
