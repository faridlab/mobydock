import { MantineProvider } from "@mantine/core";
import type { ColumnDef, PaginationState } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable, LOADING_ROWS } from "./DataTable";

/**
 * The footer of a list and what a loading list draws. A list with nothing before or after the page in hand has no
 * footer; a narrow list (under 640px of its own width) gets one row that never wraps; while a list loads, it
 * holds the shape of the rows that are coming. Widths are mocked: jsdom lays nothing out.
 */

type Row = { id: string; name: string; state: string; price: number };
const rowsOf = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `r-${i + 1}`,
    name: `Item ${i + 1}`,
    state: "Active",
    price: 1000 * (i + 1),
  }));

const columns = (picture?: "square" | "wide" | "round"): ColumnDef<Row, unknown>[] => [
  {
    id: "name",
    header: "Gadget",
    accessorFn: (r) => r.name,
    meta: { keep: true, role: "title", picture },
    cell: ({ row }) => <span>{row.original.name}</span>,
  },
  {
    id: "price",
    header: "Price",
    accessorFn: (r) => r.price,
    meta: { numeric: true },
    cell: ({ row }) => <span>{row.original.price}</span>,
  },
  {
    id: "state",
    header: "Status",
    accessorFn: (r) => r.state,
    meta: { role: "status" },
    cell: ({ row }) => <span>{row.original.state}</span>,
  },
  {
    id: "__actions",
    header: "",
    meta: { keep: true },
    cell: () => <button type="button">⋮</button>,
  },
];

let room = 1200;
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  room = 1200;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: room, height: 20, top: 0, left: 0, right: room, bottom: 20, x: 0, y: 0 }) as DOMRect;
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
});
afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

function List(props: {
  rows?: Row[];
  total?: number;
  pagination?: PaginationState;
  onPage?: (p: PaginationState) => void;
  loading?: boolean;
  picture?: "square" | "wide" | "round";
  pager?: React.ComponentProps<typeof DataTable<Row>>["pager"];
  pageInfo?: { hasPrev: boolean; hasNext: boolean };
}) {
  const rows = props.rows ?? [];
  return (
    <MantineProvider>
      <DataTable<Row>
        data={rows}
        columns={columns(props.picture)}
        totalRows={props.total ?? rows.length}
        pagination={props.pagination ?? { pageIndex: 0, pageSize: 10 }}
        onPaginationChange={(u) =>
          props.onPage?.(
            typeof u === "function" ? u(props.pagination ?? { pageIndex: 0, pageSize: 10 }) : u,
          )
        }
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        isLoading={props.loading}
        withOptionsMenu={false}
        fit
        pager={props.pager}
        pageInfo={props.pageInfo}
      />
    </MantineProvider>
  );
}

const noFooter = () => {
  expect(screen.queryByText("Rows per page")).toBeNull();
  expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  expect(document.querySelector("[data-compact-pager]")).toBeNull();
};

describe("the footer of a list", () => {
  it("is not drawn for an empty list", () => {
    render(<List rows={[]} />);
    expect(screen.getByText("No data yet.")).toBeTruthy();
    noFooter();
  });

  it("is not drawn when everything fits on one page", () => {
    render(<List rows={rowsOf(3)} />);
    expect(screen.getByText("Item 3")).toBeTruthy();
    noFooter();
  });

  it("is drawn when a next page exists", () => {
    render(<List rows={rowsOf(10)} total={40} />);
    expect(screen.getByText("Rows per page")).toBeTruthy();
    expect(screen.getByText("40 total")).toBeTruthy();
  });

  it("is drawn on a last page, so a person can go back", () => {
    render(<List rows={rowsOf(5)} total={15} pagination={{ pageIndex: 1, pageSize: 10 }} />);
    expect(screen.getByText("Rows per page")).toBeTruthy();
  });

  it("follows a screen's own word on the pages around it", () => {
    const { rerender } = render(
      <List
        rows={rowsOf(10)}
        pager={<span>custom pager</span>}
        pageInfo={{ hasPrev: false, hasNext: false }}
      />,
    );
    expect(screen.queryByText("custom pager")).toBeNull();
    rerender(
      <List
        rows={rowsOf(10)}
        pager={<span>custom pager</span>}
        pageInfo={{ hasPrev: false, hasNext: true }}
      />,
    );
    expect(screen.getByText("custom pager")).toBeTruthy();
  });

  it("keeps a custom pager that says nothing about its pages, as it was", () => {
    render(<List rows={rowsOf(3)} pager={<span>custom pager</span>} />);
    expect(screen.getByText("custom pager")).toBeTruthy();
  });
});

describe("the footer of a narrow list", () => {
  beforeEach(() => {
    room = 380;
  });

  it("is one row with the range between Previous and Next, not the two-row footer", () => {
    const onPage = vi.fn();
    render(
      <List
        rows={rowsOf(10)}
        total={80}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPage={onPage}
      />,
    );
    const bar = document.querySelector("[data-compact-pager]") as HTMLElement;
    expect(bar).toBeTruthy();
    expect(bar.textContent).toContain("1–10 of 80");
    expect(screen.queryByText("Rows per page")).toBeNull();
    expect(screen.getByRole("button", { name: "Previous" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPage).toHaveBeenCalledWith({ pageIndex: 1, pageSize: 10 });
  });

  it("is not drawn for an empty list or a single page either", () => {
    const { rerender } = render(<List rows={[]} />);
    noFooter();
    rerender(<List rows={rowsOf(3)} />);
    noFooter();
  });

  it("hands a screen's own pager the layout, so it can draw its narrow form", () => {
    const seen: boolean[] = [];
    const pager = ({ compact }: { compact: boolean }): ReactNode => {
      seen.push(compact);
      return <span>{compact ? "narrow pager" : "wide pager"}</span>;
    };
    render(<List rows={rowsOf(10)} pager={pager} pageInfo={{ hasPrev: false, hasNext: true }} />);
    expect(screen.getByText("narrow pager")).toBeTruthy();
    cleanup();
    room = 1200;
    render(<List rows={rowsOf(10)} pager={pager} pageInfo={{ hasPrev: false, hasNext: true }} />);
    expect(screen.getByText("wide pager")).toBeTruthy();
  });
});

describe("a list while it loads", () => {
  it("draws rows shaped like the real ones in table mode, under the table's header", () => {
    render(<List loading />);
    const rows = document.querySelectorAll("[data-placeholder-row]");
    expect(rows.length).toBe(LOADING_ROWS);
    // A cell for each visible column (name, price, status, row menu).
    for (const r of rows) expect(r.querySelectorAll("td").length).toBe(4);
    expect(document.querySelector("thead")).toBeTruthy();
    expect(screen.getByText("Gadget")).toBeTruthy();
    // No picture on this list: no tile.
    expect(document.querySelector("[data-skeleton-picture]")).toBeNull();
    // Nothing to page through yet.
    noFooter();
  });

  it("holds a 40px tile in the name cell when the list has pictures", () => {
    render(<List loading picture="square" />);
    const tiles = document.querySelectorAll<HTMLElement>("[data-skeleton-picture='square']");
    expect(tiles.length).toBe(LOADING_ROWS);
    // Mantine writes a size in rem (2.5rem is 40px at its default scale).
    expect(tiles[0]?.style.getPropertyValue("--skeleton-width")).toContain("2.5rem");
    expect(tiles[0]?.style.getPropertyValue("--skeleton-height")).toContain("2.5rem");
  });

  it("varies the width of the bars, so a column of them does not read as a block", () => {
    render(<List loading />);
    const widths = new Set(
      [
        ...document.querySelectorAll<HTMLElement>(
          "[data-placeholder-row] td:nth-child(2) .bb-skel",
        ),
      ].map((el) => el.style.getPropertyValue("--skeleton-width")),
    );
    expect(widths.size).toBeGreaterThan(2);
  });

  it("draws card-shaped placeholders and no table header on a phone", () => {
    room = 380;
    render(<List loading picture="square" />);
    expect(document.querySelectorAll("[data-phone-placeholder]").length).toBe(LOADING_ROWS);
    expect(document.querySelector("table")).toBeNull();
    expect(document.querySelector("thead")).toBeNull();
    expect(screen.queryByText("Gadget")).toBeNull();
    expect(document.querySelectorAll("[data-skeleton-picture]").length).toBe(LOADING_ROWS);
    expect(document.querySelector("[data-phone-loading]")?.getAttribute("aria-busy")).toBe("true");
  });
});
