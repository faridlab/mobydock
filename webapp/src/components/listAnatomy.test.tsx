import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable, type NestedBlock } from "./DataTable";
import { RecordPicture } from "./RecordPicture";

/**
 * The anatomy of a list row, on the generic table: columns that give way by priority to the room the table
 * itself has, the "+n columns" hint, headers held to two lines, the record's picture, and the flat phone row
 * the table draws under 640px of its own width. Widths are mocked: jsdom lays nothing out.
 */

type Row = { id: string; name: string; price: string; stock: string; sold: string; state: string };

const rows: Row[] = [
  { id: "r-1", name: "Anvil", price: "Rp 74.000", stock: "100", sold: "3", state: "Active" },
  { id: "r-2", name: "Bellows", price: "Rp 12.500", stock: "—", sold: "0", state: "Paused" },
];

const columns: ColumnDef<Row, unknown>[] = [
  {
    id: "name",
    header: "Gadget",
    accessorFn: (r) => r.name,
    meta: { keep: true, role: "title", minWidth: 200 },
    cell: ({ row }) => <span>{row.original.name}</span>,
  },
  {
    id: "price",
    header: "Price",
    accessorFn: (r) => r.price,
    meta: { priority: 1, minWidth: 128, bare: true, numeric: true },
    cell: ({ row }) => <span>{row.original.price}</span>,
  },
  {
    id: "stock",
    header: "Stock",
    accessorFn: (r) => r.stock,
    meta: { priority: 1, minWidth: 96 },
    cell: ({ row }) => <span>{row.original.stock}</span>,
  },
  {
    id: "sold",
    header: "Sold in the last thirty days",
    accessorFn: (r) => r.sold,
    meta: { priority: 2, minWidth: 110 },
    cell: ({ row }) => <span>{row.original.sold}</span>,
  },
  {
    id: "state",
    header: "Status",
    accessorFn: (r) => r.state,
    meta: { priority: 1, minWidth: 112, role: "status" },
    cell: ({ row }) => <span data-pill>{row.original.state}</span>,
  },
  {
    id: "__next",
    header: "Action",
    meta: { keep: true, minWidth: 150 },
    cell: () => <button type="button">Pause</button>,
  },
  {
    id: "__actions",
    header: "",
    meta: { keep: true, minWidth: 52 },
    cell: () => <button type="button">⋮</button>,
  },
];
/** Every column's width, and the sum the table needs when nothing is hidden: 848. */
const WIDTH: Record<string, number> = {
  name: 200,
  price: 128,
  stock: 96,
  sold: 110,
  state: 112,
  __next: 150,
  __actions: 52,
};

/** What jsdom answers for every element's box: the width the test gives the table. */
let room = 0;
let canHover = false;
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  room = 0;
  canHover = false;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: room, height: 20, top: 0, left: 0, right: room, bottom: 20, x: 0, y: 0 }) as DOMRect;
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("hover: hover") ? canHover : false,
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

function renderTable(width: number, extra: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  room = width;
  return render(
    <MantineProvider>
      <DataTable<Row>
        data={rows}
        columns={columns}
        totalRows={rows.length}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPaginationChange={() => {}}
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        withOptionsMenu={false}
        fit
        {...extra}
      />
    </MantineProvider>,
  );
}

const headers = () =>
  [...document.querySelectorAll("table.bb-table thead th")].map(
    (th) => (th as HTMLElement).dataset.col ?? th.textContent?.replace(/\+.*$/, "").trim(),
  );

describe("columns give way to the room the table has", () => {
  it("shows every column when they fit", () => {
    renderTable(900);
    expect(screen.getByText("Sold in the last thirty days")).toBeTruthy();
    expect(document.querySelector("[data-cols-hint]")).toBeNull();
  });

  it("hides the lowest priority first, then the rightmost of the highest, and never a pinned column", () => {
    const onFit = vi.fn();
    renderTable(700, { onFitHiddenChange: onFit });
    // 848 needed: sales (2) goes first, then the status, the rightmost of the 1s.
    expect(screen.queryByText("Sold in the last thirty days")).toBeNull();
    expect(screen.queryByText("Status")).toBeNull();
    expect(screen.getByText("Price")).toBeTruthy();
    expect(screen.getByText("Stock")).toBeTruthy();
    expect(onFit).toHaveBeenLastCalledWith(["sold", "state"]);
    // The pinned pair is still there, and what is drawn fits beside it.
    const pinned = [...document.querySelectorAll("thead th[data-pin]")];
    expect(pinned).toHaveLength(2);
    const drawn = ["name", "price", "stock", "__next", "__actions"].reduce(
      (s, id) => s + WIDTH[id],
      0,
    );
    expect(drawn).toBeLessThanOrEqual(700);
    expect(headers()).toHaveLength(5);
  });

  it("keeps a column a person asked to see, even when the table must then scroll", () => {
    renderTable(700, { shownColumns: new Set(["sold"]) });
    expect(screen.getByText("Sold in the last thirty days")).toBeTruthy();
  });

  it("says how many columns it hid, and the hint opens the column picker", () => {
    const open = vi.fn();
    renderTable(700, { onShowColumns: open });
    const hint = document.querySelector("[data-cols-hint]") as HTMLElement;
    expect(hint.textContent).toBe("+2 columns");
    // It sits in the header of the record's name.
    expect(hint.closest("th")?.textContent).toContain("Gadget");
    fireEvent.click(hint);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("hides one more column when the table measures itself still wider than its room", () => {
    room = 760;
    HTMLElement.prototype.getBoundingClientRect = function () {
      // The table draws itself 30px wider than the estimates promised; its container is 760.
      const width = this.tagName === "TABLE" ? 790 : room;
      return {
        width,
        height: 20,
        top: 0,
        left: 0,
        right: width,
        bottom: 20,
        x: 0,
        y: 0,
      } as DOMRect;
    };
    const onFit = vi.fn();
    render(
      <MantineProvider>
        <DataTable<Row>
          data={rows}
          columns={columns}
          totalRows={rows.length}
          pagination={{ pageIndex: 0, pageSize: 10 }}
          onPaginationChange={() => {}}
          sorting={[]}
          onSortingChange={() => {}}
          getRowId={(r) => r.id}
          withOptionsMenu={false}
          fit
          onFitHiddenChange={onFit}
        />
      </MantineProvider>,
    );
    // The estimates hide sales alone (738 needed); the table still measures wide, so the rest go one by one.
    expect(onFit).toHaveBeenCalledWith(["sold"]);
    expect(onFit).toHaveBeenLastCalledWith(["sold", "state", "stock", "price"]);
  });
});

describe("headers", () => {
  it("hold their words to two lines, with the whole header on hover, never narrower than 96px", () => {
    renderTable(1200);
    const label = screen.getByText("Sold in the last thirty days");
    expect(label.className).toContain("bb-th-label");
    expect(label.getAttribute("title")).toBe("Sold in the last thirty days");
    const th = label.closest("th") as HTMLElement;
    expect(Number.parseInt(th.style.minWidth, 10)).toBeGreaterThanOrEqual(96);
  });
});

describe("the name column", () => {
  it("reads from the left even when the field behind it is a number", () => {
    const numbered: ColumnDef<Row, unknown>[] = columns.map((c) =>
      c.id === "name"
        ? { ...c, meta: { ...c.meta, fieldMeta: { kind: "number", field: "quota" } } }
        : c,
    );
    renderTable(900, { columns: numbered });
    const th = screen.getByText("Gadget").closest("th") as HTMLElement;
    expect(th.style.textAlign).not.toBe("right");
    const td = screen.getByText("Anvil").closest("td") as HTMLElement;
    expect(td.style.textAlign).not.toBe("right");
  });
});

describe("phone rows, by the table's own width", () => {
  it("draws flat rows under 640px of its own width, whatever the screen", () => {
    renderTable(500);
    expect(document.querySelector("table.bb-table")).toBeNull();
    const row = document.querySelectorAll("[data-phone-row]")[0] as HTMLElement;
    expect(row).toBeTruthy();
    // The title, then one line of the two values that matter most, the status at its right.
    const meta = row.querySelector("[data-phone-meta]") as HTMLElement;
    const values = [...meta.querySelectorAll(".bb-phone-value")].map((v) => v.textContent);
    // Money reads alone; any other value carries its header.
    expect(values).toEqual(["Rp 74.000", "Stock100"]);
    expect(within(meta).getByText("Active")).toBeTruthy();
    // The row menu sits at the top right, beside the title.
    expect(row.querySelector(".bb-phone-head .bb-phone-menu")?.textContent).toBe("⋮");
  });

  it("leaves an empty value out of the meta line", () => {
    renderTable(500);
    const second = document.querySelectorAll("[data-phone-row]")[1] as HTMLElement;
    const values = [...second.querySelectorAll(".bb-phone-value")].map((v) => v.textContent);
    expect(values).toEqual(["Rp 12.500", "Sold in the last thirty days0"]);
  });

  it("says an empty list in a block as wide as the phone, not in a table wider than it", () => {
    renderTable(360, { data: [], totalRows: 0, emptyMessage: "No gadgets yet." });
    expect(document.querySelector("table.bb-table")).toBeNull();
    const empty = document.querySelector("[data-phone-empty]") as HTMLElement;
    expect(empty).toBeTruthy();
    expect(within(empty).getByText("No gadgets yet.")).toBeTruthy();
  });

  it("keeps an empty list inside the table at 640px and wider", () => {
    renderTable(900, { data: [], totalRows: 0, emptyMessage: "No gadgets yet." });
    expect(document.querySelector("[data-phone-empty]")).toBeNull();
    expect(
      within(document.querySelector("table.bb-table") as HTMLElement).getByText("No gadgets yet."),
    ).toBeTruthy();
  });

  it("draws the table again at 640px and wider", () => {
    renderTable(640);
    expect(document.querySelector("table.bb-table")).toBeTruthy();
    expect(document.querySelector("[data-phone-row]")).toBeNull();
  });

  it("indents a row's children under it on a phone too", () => {
    const nested = (r: Row): NestedBlock | null =>
      r.id === "r-1"
        ? {
            rows: [
              { key: "v-1", cells: { name: <span>Small</span>, price: "Rp 70.000", stock: "40" } },
              { key: "v-2", cells: { name: <span>Large</span>, price: "Rp 78.000", stock: "60" } },
            ],
          }
        : null;
    renderTable(500, { nestedRows: nested });
    const block = document.querySelector("[data-phone-nested]") as HTMLElement;
    expect(block.closest("[data-phone-row]")?.textContent).toContain("Anvil");
    expect(within(block).getByText("Small")).toBeTruthy();
    expect(within(block).getByText("Rp 78.000")).toBeTruthy();
  });
});

describe("a record's picture", () => {
  it("is a lazy photo with its width and height set, cropped to a 40px tile", () => {
    render(
      <MantineProvider>
        <RecordPicture picture={{ kind: "image", src: "/a.webp", shape: "square" }} name="Anvil" />
      </MantineProvider>,
    );
    const img = document.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("width")).toBe("40");
    expect(img.getAttribute("height")).toBe("40");
  });

  it("is a grey tile that says there is no photo, also when the photo fails to load", () => {
    render(
      <MantineProvider>
        <RecordPicture picture={{ kind: "image", src: null, shape: "square" }} name="Anvil" />
        <RecordPicture picture={{ kind: "image", src: "/gone.webp", shape: "wide" }} name="Gone" />
      </MantineProvider>,
    );
    expect(screen.getAllByRole("img", { name: "No photo" })).toHaveLength(1);
    fireEvent.error(document.querySelector("img") as HTMLImageElement);
    expect(screen.getAllByRole("img", { name: "No photo" })).toHaveLength(2);
    // A wide tile keeps its shape when it has no photo.
    expect(document.querySelectorAll('[data-shape="wide"][data-empty]')).toHaveLength(1);
  });

  it("is a person's initials on a round tile, from the words of their name only", () => {
    render(
      <MantineProvider>
        <RecordPicture picture={{ kind: "avatar", src: null }} name="Budi Santoso · 4/5" />
      </MantineProvider>,
    );
    expect(document.querySelector('[data-shape="round"]')?.textContent).toBe("BS");
  });

  it("shows a 240px preview after the pointer rests on it, on a screen with a fine pointer", async () => {
    canHover = true;
    render(
      <MantineProvider>
        <RecordPicture
          picture={{ kind: "image", src: "/a.webp", shape: "square" }}
          name="Anvil"
          preview
        />
      </MantineProvider>,
    );
    const tile = document.querySelector("[data-preview]") as HTMLElement;
    expect(tile).toBeTruthy();
    await act(async () => {
      fireEvent.mouseEnter(tile);
    });
    await waitFor(() => expect(document.querySelector("img[data-picture-preview]")).toBeTruthy(), {
      timeout: 2000,
    });
    expect(document.querySelector("img[data-picture-preview]")?.getAttribute("width")).toBe("240");
  });

  it("offers no preview on a touch screen, where a tap opens the record", async () => {
    canHover = false;
    render(
      <MantineProvider>
        <RecordPicture
          picture={{ kind: "image", src: "/a.webp", shape: "square" }}
          name="Anvil"
          preview
        />
      </MantineProvider>,
    );
    expect(document.querySelector("[data-preview]")).toBeNull();
    await act(async () => {
      fireEvent.mouseEnter(document.querySelector(".bb-thumb") as HTMLElement);
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(document.querySelector("img[data-picture-preview]")).toBeNull();
  });
});
