import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/auth/AuthProvider";
import { setAdvancedFilters } from "@/crud/advancedFilters";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import {
  crateFields,
  generatedSources,
  parcelFields,
  teamFields,
  ticketFields,
} from "@/test/fixtures";

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * The list's status tabs, named filters, sort control and views, end to end on the shared fixtures.
 *
 * A parcel names everything itself: grouped tabs with an attention tab, five filters, two sorts, a table
 * only. A crate names nothing, so its tabs, filters and sorts are derived. A team has no status (one tab,
 * so no tab row) and hangs under a team (a tree). Only the repositories and services are mocked.
 */

const TICKET = "7f3c2a10-1111-4222-8333-944455556666";
const OWNER = "c0ffee00-aaaa-4bbb-8ccc-dddddddddddd";

const parcelRows = [
  {
    id: "p-1",
    code: "PX-1",
    status: "waiting",
    carrier: "post",
    sent_on: "2026-03-02",
    ticket_id: TICKET,
    weight: 2,
    fragile: false,
    version: 7,
    owner_type: "shop.order",
    owner_id: OWNER,
  },
  {
    id: "p-2",
    code: "PX-2",
    status: "packed",
    carrier: "courier",
    sent_on: null,
    ticket_id: null,
    weight: 9,
    fragile: true,
    version: 1,
    owner_type: "shop.order",
    owner_id: OWNER,
  },
];
const crateRows = [
  { id: "c-1", name: "Oak box", status: "open", kind: "wood", opened_on: "2026-02-01", note: null },
];
const teamRows = [{ id: "t-1", name: "Ops", parent_id: null }];

const pageOf = (data: unknown[], total = 88) => ({
  data,
  total,
  page: 1,
  limit: 25,
  totalPages: Math.ceil(total / 25),
  hasNext: true,
  hasPrev: false,
});

const repo = () => ({
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  delete: vi.fn(),
});
const parcelRepo = repo();
const crateRepo = repo();
const teamRepo = repo();
const ticketRepo = repo();
const binRepo = repo();
const binService = { aggregate: vi.fn() };
const parcelService = { aggregate: vi.fn(), bulkDelete: vi.fn() };
const crateService = { aggregate: vi.fn() };

/** What the counts read when nothing narrows them. */
const GROUPS = [
  { key: "waiting", count: 3 },
  { key: "packed", count: 2 },
  { key: "labelled", count: 4 },
  { key: "sent", count: 150 },
];

let phone = false;

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: phone && q.includes("max-width: 639px"),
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
  window.scrollTo = () => {};

  const built = buildResources(
    generatedSources(
      [
        {
          module: "fixture_ship",
          entity: "Parcel",
          schema: parcelFields,
          repository: parcelRepo,
          service: parcelService,
        },
        {
          module: "fixture_ship",
          entity: "Crate",
          schema: crateFields,
          repository: crateRepo,
          service: crateService,
        },
        { module: "fixture_ship", entity: "Team", schema: teamFields, repository: teamRepo },
        // A bin is a crate that opens on its "needs you" tab (`defaultTab`) when that tab holds rows.
        {
          module: "fixture_ship",
          entity: "Bin",
          schema: crateFields,
          repository: binRepo,
          service: binService,
        },
        { module: "fixture_ship", entity: "Ticket", schema: ticketFields, repository: ticketRepo },
      ],
      new Map<string, Record<string, unknown>>([
        [
          "parcel",
          {
            // The columns name the plumbing on purpose: authored or not, it stays off the screen.
            listSchema: parcelFields.pick({
              code: true,
              carrier: true,
              ticket_id: true,
              weight: true,
              version: true,
              owner_type: true,
              owner_id: true,
            }),
            includes: [{ name: "ticket", fk: "ticket_id", resource: "ticket", label: "name" }],
            tabs: {
              items: [
                { id: "all", label: "list.tab.all" },
                {
                  id: "waiting",
                  label: "Waiting",
                  where: [{ field: "status", op: "eq", value: "waiting" }],
                  // A queue: the parcel waiting longest comes first.
                  sort: { field: "sent_on", dir: "asc" },
                },
                {
                  id: "to_send",
                  label: "To send",
                  where: [{ field: "status", op: "in", value: "packed,labelled" }],
                  attention: true,
                },
                {
                  id: "sent",
                  label: "Sent",
                  where: [{ field: "status", op: "eq", value: "sent" }],
                  attention: true,
                },
                {
                  id: "lost",
                  label: "Lost",
                  where: [{ field: "status", op: "eq", value: "lost" }],
                },
                // A tab that only shows while it holds rows.
                {
                  id: "drone",
                  label: "By drone",
                  where: [{ field: "carrier", op: "eq", value: "drone" }],
                  hidden: ({ count }: { count: number | undefined }) => !count,
                },
              ],
            },
            filters: [
              { field: "carrier" },
              { field: "sent_on" },
              { field: "ticket_id" },
              { field: "fragile" },
              { field: "weight" },
            ],
            defaultSort: { field: "sent_on", dir: "desc" },
            sorts: [
              { id: "newest", label: "list.sorts.newest", field: "sent_on", dir: "desc" },
              { id: "heaviest", label: "Heaviest first", field: "weight", dir: "desc" },
            ],
            views: ["table"],
          },
        ],
        ["team", { views: ["table", "board"] }],
        // A bin lists the wooden crates only (`where`), and says what it is for when it holds none (`emptyHint`).
        [
          "bin",
          {
            defaultTab: "closed",
            where: [{ field: "kind", op: "eq", value: "wood" }],
            emptyHint: "Wooden crates waiting to be packed.",
          },
        ],
      ]),
    ),
  );
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "ship",
        name: "Shipping",
        sections: [
          {
            label: "Shipping",
            items: [
              { key: "parcel", label: "Parcels" },
              { key: "crate", label: "Crates" },
              { key: "team", label: "Teams" },
              { key: "ticket", label: "Tickets" },
              { key: "bin", label: "Bins" },
            ],
          },
        ],
      },
    ],
  });
});

beforeEach(() => {
  phone = false;
  setAdvancedFilters(false);
  parcelRepo.findAll.mockReset().mockResolvedValue(pageOf(parcelRows));
  parcelRepo.findById
    .mockReset()
    .mockImplementation(async (id: string) => parcelRows.find((r) => r.id === id) ?? null);
  parcelRepo.count.mockReset().mockResolvedValue(0);
  parcelService.aggregate.mockReset().mockResolvedValue({
    groups: GROUPS,
    total: { key: null, count: 159 },
    truncated: false,
  });
  parcelService.bulkDelete.mockReset().mockResolvedValue({ soft_deleted: 1 });
  crateRepo.findAll.mockReset().mockResolvedValue(pageOf(crateRows, 1));
  crateRepo.count.mockReset().mockResolvedValue(1);
  crateService.aggregate.mockReset().mockResolvedValue({
    groups: [{ key: "open", count: 1 }],
    total: { key: null, count: 1 },
    truncated: false,
  });
  binRepo.findAll.mockReset().mockResolvedValue(pageOf(crateRows, 1));
  binRepo.count.mockReset().mockResolvedValue(1);
  binService.aggregate.mockReset().mockResolvedValue({
    groups: [
      { key: "open", count: 1 },
      { key: "closed", count: 2 },
    ],
    total: { key: null, count: 3 },
    truncated: false,
  });
  teamRepo.findAll.mockReset().mockResolvedValue(pageOf(teamRows, 1));
  teamRepo.count.mockReset().mockResolvedValue(1);
  ticketRepo.findAll
    .mockReset()
    .mockResolvedValue(pageOf([{ id: TICKET, name: "Printer jam", status: "draft" }], 1));
  ticketRepo.findById
    .mockReset()
    .mockResolvedValue({ id: TICKET, name: "Printer jam", status: "draft" });
});

afterEach(() => cleanup());

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderAt(url: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [url] }) });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ModalsProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return router;
}

const shown = (text: string) =>
  waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 5000 });

const tabRow = () => screen.getByRole("tablist", { name: /^Views of/ });
const tab = (name: string) =>
  within(tabRow())
    .getAllByRole("tab")
    .find((t) => t.getAttribute("data-tab") === name) as HTMLElement;
const countOf = (name: string) => tab(name).querySelector("[data-count]")?.textContent;
/** The wire of the last list read. */
const lastWire = (r: ReturnType<typeof repo>) =>
  (r.findAll.mock.calls.at(-1)?.[1] ?? {}) as Record<string, string>;

describe("status tabs", () => {
  it("groups states into the resource's tabs, counted from one aggregate", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    expect(
      within(tabRow())
        .getAllByRole("tab")
        .map((t) => t.getAttribute("data-tab")),
    ).toEqual(["all", "waiting", "to_send", "sent", "lost"]);
    // "To send" is two states: packed and labelled, summed.
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    expect(countOf("waiting")).toBe("3");
    // "All" shows no count at all: the footer says how many rows the list holds.
    expect(countOf("all")).toBeUndefined();
    expect(tab("all").hasAttribute("data-empty")).toBe(false);
    expect(parcelService.aggregate).toHaveBeenCalledWith({ groupBy: "status" }, expect.anything());
  });

  it("keeps a tab that holds nothing in its place, dimmed and without a number", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    expect(tab("lost").hasAttribute("data-empty")).toBe(true);
    expect(countOf("lost")).toBeUndefined();
    expect(tab("lost").textContent).toBe("Lost");
  });

  it("draws an attention tab's count as a pill, in full past 99", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("sent")).toBe("150"));
    const pill = tab("sent").querySelector("[data-count]") as HTMLElement;
    const plain = tab("waiting").querySelector("[data-count]") as HTMLElement;
    expect(pill.className).not.toBe(plain.className);
  });

  it("leaves out a tab whose hidden rule says so, and draws it once it holds rows", async () => {
    parcelRepo.count.mockResolvedValue(0);
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    expect(
      within(tabRow())
        .getAllByRole("tab")
        .map((t) => t.getAttribute("data-tab")),
    ).toEqual(["all", "waiting", "to_send", "sent", "lost"]);
    cleanup();
    parcelRepo.count.mockResolvedValue(4);
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("drone")).toBe("4"));
  });

  it("keeps a hidden tab in the row while the list stands on it", async () => {
    parcelRepo.count.mockResolvedValue(0);
    await renderAt(`${paths.list("ship", "parcel")}?tab=drone`);
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    expect(tab("drone").getAttribute("aria-selected")).toBe("true");
  });

  it("counts within the search, not the whole table", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    fireEvent.change(screen.getByRole("textbox", { name: /Search/ }), {
      target: { value: "anvil" },
    });
    await waitFor(
      () =>
        expect(parcelService.aggregate).toHaveBeenCalledWith(
          { groupBy: "status" },
          expect.objectContaining({ search: "anvil" }),
        ),
      { timeout: 3000 },
    );
  });

  it("puts the chosen tab in the URL, and opens on the tab a link names", async () => {
    const router = await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    fireEvent.click(tab("to_send"));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "to_send" }));
    await waitFor(() => expect(lastWire(parcelRepo)["status[in]"]).toBe("packed,labelled"));
    expect(tab("to_send").getAttribute("aria-selected")).toBe("true");
    cleanup();

    await renderAt(`${paths.list("ship", "parcel")}?tab=lost`);
    await shown("PX-1");
    expect(tab("lost").getAttribute("aria-selected")).toBe("true");
    expect(lastWire(parcelRepo)["status[eq]"]).toBe("lost");
  });

  it("opens a tab in its own order until the reader picks one", async () => {
    await renderAt(`${paths.list("ship", "parcel")}?tab=waiting`);
    await shown("PX-1");
    // The queue reads oldest first; the rest of the list newest first.
    await waitFor(() => expect(lastWire(parcelRepo)["sent_on[orderby]"]).toBe("asc"));
    fireEvent.click(tab("all"));
    await waitFor(() => expect(lastWire(parcelRepo)["status[eq]"]).toBeUndefined());
    expect(lastWire(parcelRepo)["sent_on[orderby]"]).toBe("desc");
    // An order the reader picks holds whatever tab they open.
    fireEvent.click(screen.getByRole("button", { name: "Sort: Newest" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Heaviest first" }));
    await waitFor(() => expect(lastWire(parcelRepo)["weight[orderby]"]).toBe("desc"));
    fireEvent.click(tab("waiting"));
    await waitFor(() => expect(lastWire(parcelRepo)["status[eq]"]).toBe("waiting"));
    expect(lastWire(parcelRepo)["weight[orderby]"]).toBe("desc");
    expect(lastWire(parcelRepo)["sent_on[orderby]"]).toBeUndefined();
  });

  it("gives a list with no tabs of its own one per state, now counted", async () => {
    await renderAt(paths.list("ship", "crate"));
    await shown("Oak box");
    await waitFor(() => expect(countOf("open")).toBe("1"));
    expect(
      within(tabRow())
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["All", "Open1", "Closed"]);
  });

  it("opens on the resource's defaultTab when it holds rows", async () => {
    const router = await renderAt(paths.list("ship", "bin"));
    await waitFor(() => expect(countOf("closed")).toBe("2"));
    expect(tab("closed").getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(lastWire(binRepo)["status[eq]"]).toBe("closed"));
    // Moving off it names the tab in the address, so "All" stays chosen.
    fireEvent.click(tab("all"));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "all" }));
    await waitFor(() => expect(tab("all").getAttribute("aria-selected")).toBe("true"));
    expect(lastWire(binRepo)["status[eq]"]).toBeUndefined();
  });

  it("opens on the first tab when the defaultTab holds nothing", async () => {
    binService.aggregate.mockResolvedValue({
      groups: [{ key: "open", count: 1 }],
      total: { key: null, count: 1 },
      truncated: false,
    });
    await renderAt(paths.list("ship", "bin"));
    await waitFor(() => expect(countOf("open")).toBe("1"));
    await waitFor(() => expect(tab("all").getAttribute("aria-selected")).toBe("true"));
    await waitFor(() => expect(lastWire(binRepo)["status[eq]"]).toBeUndefined());
  });

  it("opens on the first tab when the counts cannot be read", async () => {
    binService.aggregate.mockRejectedValue(new Error("no aggregate"));
    binRepo.count.mockRejectedValue(new Error("no count"));
    binRepo.findAll.mockImplementation(async (query: { limit?: number }) => {
      if (query?.limit === 1) throw new Error("no list either");
      return pageOf(crateRows, 1);
    });
    await renderAt(paths.list("ship", "bin"));
    await waitFor(() => expect(binService.aggregate).toHaveBeenCalled());
    await waitFor(() => expect(tab("all").getAttribute("aria-selected")).toBe("true"));
  });

  it("lets a ?tab= in the address win over the defaultTab", async () => {
    await renderAt(`${paths.list("ship", "bin")}?tab=open`);
    await waitFor(() => expect(countOf("closed")).toBe("2"));
    expect(tab("open").getAttribute("aria-selected")).toBe("true");
    expect(lastWire(binRepo)["status[eq]"]).toBe("open");
    cleanup();

    await renderAt(`${paths.list("ship", "bin")}?tab=all`);
    await waitFor(() => expect(countOf("closed")).toBe("2"));
    expect(tab("all").getAttribute("aria-selected")).toBe("true");
    expect(lastWire(binRepo)["status[eq]"]).toBeUndefined();
  });

  it("draws no tab row for a list with one tab", async () => {
    await renderAt(paths.list("ship", "team"));
    await shown("Ops");
    expect(screen.queryByRole("tablist", { name: /^Views of/ })).toBeNull();
  });

  it("counts each tab through its list's total when there is no aggregate or count", async () => {
    parcelService.aggregate.mockRejectedValue(new Error("no aggregate"));
    parcelRepo.count.mockRejectedValue(new Error("no count"));
    parcelRepo.findAll.mockImplementation(
      async (query: { limit?: number }, wire: Record<string, string>) =>
        query?.limit === 1
          ? pageOf([], wire["status[in]"] === "packed,labelled" ? 6 : 1)
          : pageOf(parcelRows),
    );
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    expect(countOf("waiting")).toBe("1");
    expect(countOf("all")).toBeUndefined();
  });

  it("keeps the tabs but drops the numbers when counting fails", async () => {
    parcelService.aggregate.mockRejectedValue(new Error("no aggregate"));
    parcelRepo.count.mockRejectedValue(new Error("no count"));
    parcelRepo.findAll.mockImplementation(async (query: { limit?: number }) => {
      if (query?.limit === 1) throw new Error("no list either");
      return pageOf(parcelRows);
    });
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    await waitFor(() => expect(parcelService.aggregate).toHaveBeenCalled());
    expect(within(tabRow()).getAllByRole("tab")).toHaveLength(5);
    expect(tabRow().querySelector("[data-count]")).toBeNull();
  });

  it("counts again after an action changes the records", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(countOf("to_send")).toBe("6"));
    const before = parcelService.aggregate.mock.calls.length;
    fireEvent.click(screen.getAllByLabelText("Select row")[0] as Element);
    fireEvent.click(await screen.findByText("Delete selected"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(parcelService.bulkDelete).toHaveBeenCalled());
    await waitFor(() => expect(parcelService.aggregate.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("a list of one slice of an entity", () => {
  it("reads only the slice the resource names, in its rows and its counts, without a chip for it", async () => {
    await renderAt(paths.list("ship", "bin"));
    await waitFor(() => expect(countOf("closed")).toBe("2"));
    await waitFor(() => expect(lastWire(binRepo)["kind[eq]"]).toBe("wood"));
    for (const [, wire] of binService.aggregate.mock.calls)
      expect((wire as Record<string, string>)["kind[eq]"]).toBe("wood");
    // The slice is the list itself, not a filter someone set: no chip says it and nothing clears it.
    expect(screen.queryByLabelText(/^Remove the .* filter$/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  });

  it("says what an empty list is for, and offers to make its first record", async () => {
    binRepo.findAll.mockResolvedValue(pageOf([], 0));
    binService.aggregate.mockResolvedValue({
      groups: [],
      total: { key: null, count: 0 },
      truncated: false,
    });
    await renderAt(paths.list("ship", "bin"));
    await shown("Wooden crates waiting to be packed.");
    const table = document.querySelector("table.bb-table") as HTMLElement;
    expect(within(table).getByRole("button", { name: "New bin" })).toBeTruthy();
  });
});

describe("named filters, chips and the sort", () => {
  it("puts the first three filters in the toolbar and the rest behind More filters", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    expect(
      Array.from(document.querySelectorAll("[data-filter]")).map((b) =>
        b.getAttribute("data-filter"),
      ),
    ).toEqual(["carrier", "sent_on", "ticket_id"]);
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    const more = await screen.findByRole("dialog");
    expect(within(more).getByText("Fragile")).toBeTruthy();
    expect(within(more).getByText("Weight")).toBeTruthy();
    expect(within(more).queryByText("Carrier")).toBeNull();
    // On a laptop the search keeps its "/" hint.
    const search = screen.getByRole("textbox", { name: /Search/ });
    expect(search.parentElement?.querySelector("kbd")).not.toBeNull();
  });

  it("says each filter in force as a chip, with the rows left, and clears them all", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    fireEvent.click(screen.getByRole("button", { name: "Carrier" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Post" }));

    await waitFor(() => expect(screen.getByLabelText("Remove the Carrier filter")).toBeTruthy());
    expect(screen.getAllByText("Carrier: Post").length).toBeGreaterThan(0);
    expect(screen.getByText("88 results")).toBeTruthy();
    await waitFor(() => expect(lastWire(parcelRepo)["carrier[eq]"]).toBe("post"));
    // The counts follow the filter too.
    await waitFor(() =>
      expect(parcelService.aggregate).toHaveBeenLastCalledWith(
        { groupBy: "status" },
        expect.objectContaining({ "carrier[eq]": "post" }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(screen.queryByLabelText("Remove the Carrier filter")).toBeNull());
    await waitFor(() => expect(lastWire(parcelRepo)["carrier[eq]"]).toBeUndefined());
    expect(screen.queryByText("88 results")).toBeNull();
  });

  it("names the order in force and changes it from the sort control", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    // The resource's own opening order, said in words.
    expect(lastWire(parcelRepo)["sent_on[orderby]"]).toBe("desc");
    fireEvent.click(screen.getByRole("button", { name: "Sort: Newest" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Heaviest first" }));
    await waitFor(() => expect(lastWire(parcelRepo)["weight[orderby]"]).toBe("desc"));
    expect(screen.getByRole("button", { name: "Sort: Heaviest first" })).toBeTruthy();
  });

  it("keeps the condition builder out of sight unless a product turns it on", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    expect(screen.queryByLabelText("Filters")).toBeNull();
    cleanup();

    setAdvancedFilters(true);
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    fireEvent.click(screen.getByLabelText("Filters"));
    await waitFor(() => expect(screen.getByText("Add condition")).toBeTruthy());
  });

  it("offers a list's enum and date fields when it names no filters, not the status its tabs choose", async () => {
    await renderAt(paths.list("ship", "crate"));
    await shown("Oak box");
    expect(
      Array.from(document.querySelectorAll("[data-filter]")).map((b) =>
        b.getAttribute("data-filter"),
      ),
    ).toEqual(["kind", "opened_on"]);
    // Derived orders: newest and oldest on its date, then by name.
    fireEvent.click(screen.getByRole("button", { name: /^Sort: / }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual([
      "Name A–Z",
      "Name Z–A",
    ]);
  });

  it("moves sort and filters into bottom sheets on a phone, with a full-width search", async () => {
    phone = true;
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    // No toolbar filter buttons and no "/" hint on a phone.
    expect(document.querySelector("[data-filter]")).toBeNull();
    const search = screen.getByRole("textbox", { name: /Search/ });
    expect(search.parentElement?.querySelector("kbd")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(within(sheet).getByText("Carrier")).toBeTruthy();
    expect(within(sheet).getByText("Weight")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Courier" }));
    await waitFor(() => expect(lastWire(parcelRepo)["carrier[eq]"]).toBe("courier"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Show results" }));

    // The button says only "Sort": a long order name would be cut off. The order in force is ticked inside.
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    const sorts = await screen.findByRole("dialog", { name: "Sort by" });
    expect(within(sorts).getByRole("button", { name: "Newest" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(sorts).getByRole("button", { name: "Heaviest first" }));
    await waitFor(() => expect(lastWire(parcelRepo)["weight[orderby]"]).toBe("desc"));
  });

  it("sizes the phone sheets to their content, capped and scrolling inside", async () => {
    phone = true;
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    const sorts = await screen.findByRole("dialog", { name: "Sort by" });
    // The sheet's own box carries the height rule (auto height, at most 85% of the screen, scrolls inside),
    // and its header the grab handle. jsdom lays nothing out, so the CSS values themselves are not checked.
    expect(sorts.className).toMatch(/sheet/);
    expect(sorts.querySelector("header, [class*='sheetHeader']")?.className).toMatch(/sheetHeader/);
  });
});

describe("a list that cannot be read", () => {
  it("shows only the error card where the list was: no table, empty state or card around it", async () => {
    parcelRepo.findAll.mockRejectedValue(new Error("boom"));
    await renderAt(paths.list("ship", "parcel"));
    await waitFor(() => expect(document.querySelector("[data-load-error]")).not.toBeNull(), {
      timeout: 5000,
    });
    expect(screen.getAllByText(/couldn't load parcels/i)).toHaveLength(1);
    // Neither the table, nor its empty state, nor its footer.
    expect(document.querySelector("table")).toBeNull();
    expect(document.querySelector(".bb-empty-mark")).toBeNull();
    expect(screen.queryByText(/Rows per page/i)).toBeNull();
    // And the error is not nested in the list's own card.
    expect(document.querySelector("[data-load-error]")?.closest(".mantine-Paper-root")).toBeNull();
    // The tabs and the toolbar stay, so the reader can retry or change the question.
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /Search/ })).toBeTruthy();
  });
});

describe("the toolbar's width", () => {
  /** Reports `width` for every element the page observes, as a laid-out browser would. */
  const measured = (width: number) => {
    window.ResizeObserver = class {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [
            {
              target,
              contentRect: {
                width,
                height: 40,
                x: 0,
                y: 0,
                top: 0,
                left: 0,
                right: width,
                bottom: 40,
              },
              borderBoxSize: [{ inlineSize: width, blockSize: 40 }],
              contentBoxSize: [{ inlineSize: width, blockSize: 40 }],
            } as unknown as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  };
  const original = window.ResizeObserver;
  afterEach(() => {
    window.ResizeObserver = original;
  });
  const toolbarFilters = () =>
    Array.from(document.querySelectorAll("[data-filter]")).map((b) =>
      b.getAttribute("data-filter"),
    );

  it("moves the filters that would wrap the row behind More filters", async () => {
    measured(860);
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    // The sort button shows only the order in force, so two filters fit beside it.
    await waitFor(() => expect(toolbarFilters()).toEqual(["carrier", "sent_on"]));
    // Nothing is lost: the ones that did not fit are in the popover with the rest.
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    const more = await screen.findByRole("dialog");
    for (const name of ["Ticket", "Fragile", "Weight"]) {
      expect(within(more).getByText(name)).toBeTruthy();
    }
    expect(within(more).queryByText("Carrier")).toBeNull();
    expect(within(more).queryByText("Sent on")).toBeNull();
  });

  it("keeps three filters in the toolbar where the row has the room", async () => {
    measured(1400);
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    await waitFor(() => expect(toolbarFilters()).toEqual(["carrier", "sent_on", "ticket_id"]));
  });
});

describe("views", () => {
  it("offers only the views a resource names", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    // A table alone needs no switch.
    expect(screen.queryByRole("tab", { name: "Table" })).toBeNull();
    expect(screen.queryByText("Board")).toBeNull();
    cleanup();

    // A team names table and board; it hangs under a team but did not name its tree.
    await renderAt(paths.list("ship", "team"));
    await shown("Ops");
    expect(screen.getByRole("tab", { name: "Board" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Tree" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Calendar" })).toBeNull();
    cleanup();

    // A crate names none: the table, nothing else.
    await renderAt(paths.list("ship", "crate"));
    await shown("Oak box");
    expect(screen.queryByRole("tab", { name: "Board" })).toBeNull();
  });
});

describe("raw data stays hidden", () => {
  const raw = [TICKET, TICKET.slice(0, 8), OWNER, OWNER.slice(0, 8), "shop.order"];

  it("prints no id, version or morph type in the list, and names the record a key points at", async () => {
    await renderAt(paths.list("ship", "parcel"));
    await shown("PX-1");
    await shown("Printer jam");
    const text = document.body.textContent ?? "";
    for (const r of raw) expect(text, `printed ${r}`).not.toContain(r);
    expect(screen.queryByText("Version")).toBeNull();
    expect(screen.queryByText("Owner type")).toBeNull();
  });

  it("prints none of them on the record either", async () => {
    await renderAt(paths.record("ship", "parcel", "p-1"));
    await shown("Printer jam");
    const text = document.body.textContent ?? "";
    for (const r of raw) expect(text, `printed ${r}`).not.toContain(r);
    expect(screen.queryByText("Version")).toBeNull();
    expect(screen.queryByText("Owner type")).toBeNull();
    expect(screen.queryByText("Owner")).toBeNull();
  });
});
