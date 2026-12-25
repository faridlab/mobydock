import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerTableAsk } from "@/lib/serverTable";
import { ServerTable } from "./ServerTable";

/** The table a record tab draws over one endpoint: its rows, its empty and failed words, its search and its order. */

type Row = { id: string; name: string; count: number };

const columns: ColumnDef<Row, unknown>[] = [
  {
    id: "name",
    header: "Gadget",
    accessorFn: (r) => r.name,
    meta: { keep: true, role: "title" },
    cell: ({ row }) => <span>{row.original.name}</span>,
  },
  {
    id: "count",
    header: "Count",
    accessorFn: (r) => r.count,
    meta: { numeric: true, keep: true },
    cell: ({ row }) => <span>{row.original.count}</span>,
  },
];

/** The width the table is drawn at: 1200 is a desk, 375 a phone (cards). */
let viewport = 1200;

const realRect = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  viewport = 1200;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: viewport,
      height: 20,
      top: 0,
      left: 0,
      right: viewport,
      bottom: 20,
      x: 0,
      y: 0,
    }) as DOMRect;
  window.matchMedia = (q: string) =>
    ({
      matches: viewport < 640 && q.includes("max-width"),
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

function draw(
  read: (ask: ServerTableAsk) => Promise<{ rows: Row[]; total: number }>,
  search?: string,
  more: Partial<React.ComponentProps<typeof ServerTable<Row>>> = {},
) {
  return render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ServerTable<Row>
          queryKey={["fixture"]}
          read={read}
          columns={columns}
          sort={[{ id: "count", desc: true }]}
          searchLabel={search}
          empty="Nothing here"
          emptyHint="Rows show once something happens."
          errorWhat="the gadgets"
          getRowId={(r) => r.id}
          {...more}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("a table over one endpoint", () => {
  it("draws the rows the service sent, in the order it opens in", async () => {
    const read = vi.fn(async () => ({
      rows: [
        { id: "a", name: "Drill", count: 9 },
        { id: "b", name: "Saw", count: 3 },
      ],
      total: 2,
    }));
    draw(read);
    expect(await screen.findByText("Drill")).toBeTruthy();
    expect(screen.getByText("Saw")).toBeTruthy();
    expect(read).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      sort: { id: "count", desc: true },
      search: "",
    });
  });

  it("says so, with what the table is for, when there is nothing", async () => {
    draw(async () => ({ rows: [], total: 0 }));
    expect(await screen.findByText("Nothing here")).toBeTruthy();
    expect(screen.getByText("Rows show once something happens.")).toBeTruthy();
  });

  it("says a failed read in plain words and reads again on retry", async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue({ rows: [{ id: "a", name: "Drill", count: 1 }], total: 1 });
    draw(read);
    const retry = await screen.findByRole("button", { name: /try again|coba lagi/i });
    fireEvent.click(retry);
    expect(await screen.findByText("Drill")).toBeTruthy();
  });

  it("asks the service to search what was typed, only when a search box was asked for", async () => {
    const read = vi.fn(async (ask: ServerTableAsk) => ({
      rows: ask.search
        ? [{ id: "b", name: "Saw", count: 3 }]
        : [{ id: "a", name: "Drill", count: 9 }],
      total: 1,
    }));
    draw(read, "Search gadgets");
    await screen.findByText("Drill");
    fireEvent.change(screen.getByLabelText("Search gadgets"), { target: { value: "saw" } });
    await waitFor(() => expect(screen.getByText("Saw")).toBeTruthy(), { timeout: 3000 });
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ search: "saw", page: 1 }));
  });

  it("draws no search box when none was asked for", async () => {
    draw(async () => ({ rows: [], total: 0 }));
    await screen.findByText("Nothing here");
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("a phone card of a table over one endpoint", () => {
  type Wide = Row & { place: string; kind: string; note: string };
  const wide: ColumnDef<Wide, unknown>[] = [
    { id: "name", header: "Gadget", accessorFn: (r) => r.name, meta: { role: "title" } },
    { id: "kind", header: "Kind", accessorFn: (r) => r.kind },
    { id: "place", header: "Place", accessorFn: (r) => r.place },
    { id: "note", header: "Note", accessorFn: (r) => r.note },
    {
      id: "count",
      header: "Balance after",
      accessorFn: (r) => r.count,
      meta: { numeric: true },
      cell: ({ row }) => `Rp ${row.original.count}`,
    },
  ];
  const rows: Wide[] = [
    { id: "a", name: "Drill", count: 9, place: "Shelf 4", kind: "Tool", note: "Fragile" },
  ];

  function drawWide(more: Record<string, unknown> = {}) {
    viewport = 375;
    return render(
      <MantineProvider>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ServerTable<Wide>
            queryKey={["wide"]}
            read={async () => ({ rows, total: 1 })}
            columns={wide}
            empty="Nothing here"
            getRowId={(r) => r.id}
            {...more}
          />
        </QueryClientProvider>
      </MantineProvider>,
    );
  }

  it("shows every column's value, the amount with its header, not only the first few", async () => {
    drawWide();
    await screen.findByText("Drill");
    const card = document.querySelector("[data-phone-row]") as HTMLElement;
    expect(card, "not drawn as phone cards").toBeTruthy();
    for (const text of ["Tool", "Shelf 4", "Fragile", "Rp 9", "Balance after"]) {
      expect(card.textContent, `the card lost "${text}"`).toContain(text);
    }
  });

  it("keeps to the two values that matter most when the table asks for a number of them", async () => {
    drawWide({ phoneValues: 2 });
    await screen.findByText("Drill");
    const card = document.querySelector("[data-phone-row]") as HTMLElement;
    expect(card.querySelectorAll(".bb-phone-value")).toHaveLength(2);
  });
});

describe("a search that finds nothing", () => {
  it("says nothing matches the search, not that the list is empty", async () => {
    const read = vi.fn(async (ask: ServerTableAsk) => ({
      rows: ask.search ? [] : [{ id: "a", name: "Drill", count: 9 }],
      total: ask.search ? 0 : 1,
    }));
    draw(read, "Search gadgets");
    await screen.findByText("Drill");
    fireEvent.change(screen.getByLabelText("Search gadgets"), { target: { value: "zzz" } });
    expect(
      await screen.findByText(/nothing matches this search|tidak ada yang cocok/i, undefined, {
        timeout: 3000,
      }),
    ).toBeTruthy();
    expect(screen.queryByText("Nothing here")).toBeNull();
    expect(screen.queryByText("Rows show once something happens.")).toBeNull();
  });
});

describe("a table over one endpoint that fits its columns to its room", () => {
  type Wide = Row & { a: string; b: string; c: string; d: string; e: string; f: string };
  const text = (
    id: keyof Wide,
    header: string,
    priority?: 1 | 2 | 3,
  ): ColumnDef<Wide, unknown> => ({
    id,
    header,
    accessorFn: (r) => r[id],
    meta: priority ? { priority } : undefined,
    cell: ({ row }) => <span>{String(row.original[id])}</span>,
  });
  const wide: ColumnDef<Wide, unknown>[] = [
    {
      id: "name",
      header: "Gadget",
      accessorFn: (r) => r.name,
      meta: { role: "title", keep: true },
    },
    text("a", "Alpha", 1),
    text("b", "Bravo", 2),
    text("c", "Charlie", 3),
    text("d", "Delta", 3),
    text("e", "Echo", 3),
    text("f", "Foxtrot", 3),
  ];
  const rows: Wide[] = [
    {
      id: "r",
      name: "Drill",
      count: 1,
      a: "v-a",
      b: "v-b",
      c: "v-c",
      d: "v-d",
      e: "v-e",
      f: "v-f",
    },
  ];
  const drawFit = (fit: boolean) => {
    // Seven columns want about 670px of room: this is a little short of it, and not yet a phone's cards.
    viewport = 650;
    return render(
      <MantineProvider>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ServerTable<Wide>
            queryKey={["fit", String(fit)]}
            read={async () => ({ rows, total: 1 })}
            columns={wide}
            fit={fit}
            empty="Nothing here"
            getRowId={(r) => r.id}
          />
        </QueryClientProvider>
      </MantineProvider>,
    );
  };

  it("draws every column, sliding sideways, unless asked to fit", async () => {
    drawFit(false);
    await screen.findByText("Drill");
    expect(screen.getByText("v-f")).toBeTruthy();
    expect(document.querySelector("[data-cols-hint]")).toBeNull();
  });

  it("leaves out the columns that matter least until the rest fit, and says how many", async () => {
    drawFit(true);
    await screen.findByText("Drill");
    expect(screen.getByText("v-a")).toBeTruthy();
    expect(screen.getByText("v-e")).toBeTruthy();
    expect(screen.queryByText("v-f")).toBeNull();
    expect(
      document.querySelector("[data-cols-hint]"),
      "no hint of the hidden columns",
    ).toBeTruthy();
  });

  it("shows the left-out columns when the hint is pressed", async () => {
    drawFit(true);
    await screen.findByText("Drill");
    fireEvent.click(document.querySelector("[data-cols-hint]") as HTMLElement);
    expect(await screen.findByText("v-f")).toBeTruthy();
    expect(document.querySelector("[data-cols-hint]")).toBeNull();
  });
});
