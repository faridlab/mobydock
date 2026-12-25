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
import { createElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { resetStatusTones, setStatusTones } from "@/components/theme/tone";
import { buildResources } from "@/crud/buildResources";
import { setColumnFilters } from "@/crud/columnFilters";
import { getResource, registerResources } from "@/crud/registry";
import { setTransferPages } from "@/crud/transferPages";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { usePanel } from "@/shell/panel";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

// The verb transport a bulk move calls; every other export of the module stays real.
const verbs = vi.hoisted(() => ({ send: vi.fn(), calls: [] as Record<string, unknown>[] }));
vi.mock("@/crud/verbCall", async (original) => ({
  ...(await original<typeof import("@/crud/verbCall")>()),
  sendVerb: verbs.send,
  // A record's own action, run from a row's menu, goes through this hook.
  useVerbCall: () => ({
    mutateAsync: async (call: Record<string, unknown>) => {
      verbs.calls.push(call);
      return null;
    },
    error: null,
  }),
}));

/**
 * The list screen, end to end, on a fixture entity.
 *
 * Everything between the menu and the data source is the real thing: the router resolves the menu key,
 * the registry hands back the descriptor, the list page builds its query, columns, selection and dialogs.
 * Only the repository and the service behind it are replaced, by mocks that record how they were asked.
 *
 * The unit tests either side of this one check the wire format and the row mapping in isolation. Neither
 * would notice the failures that actually break a list: rows that arrive but never reach the screen, a
 * button that fires a write without asking, a search that asks the server once per keystroke.
 */
const widgetSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  status: z.enum(["active", "inactive"]),
  currency: z.string(),
});

// A lookup with nothing to group by: no status field, nothing but a name.
const regionSchema = z.object({ id: z.string(), name: z.string() });

// An area hangs under an area (`parent_id`) and opens in its tree (`defaultView`); one is kept out of sight.
const areaSchema = z.object({
  id: z.string(),
  name: z.string(),
  parent_id: z.string().nullable().optional(),
  is_visible: z.boolean(),
});
const areaRows = [
  { id: "a-1", name: "Jawa", parent_id: null, is_visible: true },
  { id: "a-2", name: "Bandung", parent_id: "a-1", is_visible: false },
  { id: "a-3", name: "Bali", parent_id: null, is_visible: true },
];
const areaRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

// A crate points at a region and has a colour nobody fills in; a pallet is the same, but keeps its empty colour column.
const crateSchema = z.object({
  id: z.string(),
  name: z.string(),
  region_id: z.string().nullable().optional(),
  colour: z.string().nullable().optional(),
  size: z.string(),
});
const crateRows = [
  { id: "c-1", name: "Crate A", region_id: "r-1", colour: null, size: "Large" },
  { id: "c-2", name: "Crate B", region_id: "r-1", colour: null, size: "Small" },
];
const crateRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };
const palletRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

// A kit carries its parts: rows with children, read with the rows (`nested`).
const kitSchema = z.object({ id: z.string(), name: z.string(), grade: z.string() });
const part = (id: string, label: string, sku: string, price: number, lead = false) => ({
  id,
  label,
  sku,
  price,
  is_default: lead,
});
const kitRows = [
  {
    id: "k-1",
    name: "Toolbox",
    grade: "Pro",
    parts: [
      part("p-2", "Wrench", "WR-2", 300),
      part("p-1", "Hammer", "HM-1", 100, true),
      part("p-3", "Pliers", "PL-3", 200),
      part("p-4", "Saw", "SW-4", 400),
    ],
  },
  { id: "k-2", name: "Single", grade: "Basic", parts: [part("p-9", "Only", "ON-9", 50, true)] },
];
const kitRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };
const partStock = vi.fn();
// A gauge's service has no search: `search: false` takes the box (and its "/" key) off its list.
const gaugeSchema = z.object({ id: z.string(), name: z.string() });
const gaugeRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };
// A lamp draws its own status cell (a switch) and marks under its name.
const lampSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["on", "off"]),
});
const lampRows = [
  { id: "l-1", name: "Desk lamp", status: "on", fragile: true },
  { id: "l-2", name: "Floor lamp", status: "off", fragile: false },
];
const lampRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };
const regionRows = [
  { id: "r-1", name: "Aceh" },
  { id: "r-2", name: "Bali" },
];

const rows = [
  { id: "w-1", code: "ANV01", name: "Anvil", status: "active", currency: "IDR" },
  { id: "w-2", code: "BEL02", name: "Bellows", status: "inactive", currency: "IDR" },
];
const pageOf = (data: unknown[], total = 88) => ({
  data,
  total,
  page: 1,
  limit: 25,
  totalPages: Math.ceil(total / 25),
  hasNext: true,
  hasPrev: false,
});

const regionRepository = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  delete: vi.fn(),
};
const repository = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  delete: vi.fn(),
};
const service = {
  getDeleted: vi.fn(),
  bulkDelete: vi.fn(),
  bulkUpdate: vi.fn(),
  restore: vi.fn(),
  forceDelete: vi.fn(),
  emptyTrash: vi.fn(),
  restoreAll: vi.fn(),
};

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
  window.scrollTo = () => {};

  const built = buildResources({
    schemas: {
      "/src/generated/shop/domain/entity/Widget.schema.ts": {
        widgetSchema,
        createWidgetSchema: widgetSchema.omit({ id: true }),
        updateWidgetSchema: widgetSchema.partial(),
        // A text format applies to the list's cell; a format that returns markup keeps the plain reading.
        widgetFormats: {
          currency: (value: unknown) => `Rp (${String(value)})`,
          code: (value: unknown) => <b>{String(value)}</b>,
        },
      },
      "/src/generated/shop/domain/entity/Region.schema.ts": {
        regionSchema,
        createRegionSchema: regionSchema.omit({ id: true }),
        updateRegionSchema: regionSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Area.schema.ts": {
        areaSchema,
        createAreaSchema: areaSchema.omit({ id: true }),
        updateAreaSchema: areaSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Crate.schema.ts": {
        crateSchema,
        createCrateSchema: crateSchema.omit({ id: true }),
        updateCrateSchema: crateSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Pallet.schema.ts": {
        palletSchema: crateSchema,
        createPalletSchema: crateSchema.omit({ id: true }),
        updatePalletSchema: crateSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Gauge.schema.ts": {
        gaugeSchema,
        createGaugeSchema: gaugeSchema.omit({ id: true }),
        updateGaugeSchema: gaugeSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Lamp.schema.ts": {
        lampSchema,
        createLampSchema: lampSchema.omit({ id: true }),
        updateLampSchema: lampSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Kit.schema.ts": {
        kitSchema,
        createKitSchema: kitSchema.omit({ id: true }),
        updateKitSchema: kitSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/WidgetRepositoryImpl.ts": {
        getWidgetRepository: () => repository,
      },
      "/src/generated/shop/infrastructure/repository/RegionRepositoryImpl.ts": {
        getRegionRepository: () => regionRepository,
      },
      "/src/generated/shop/infrastructure/repository/CrateRepositoryImpl.ts": {
        getCrateRepository: () => crateRepository,
      },
      "/src/generated/shop/infrastructure/repository/PalletRepositoryImpl.ts": {
        getPalletRepository: () => palletRepository,
      },
      "/src/generated/shop/infrastructure/repository/GaugeRepositoryImpl.ts": {
        getGaugeRepository: () => gaugeRepository,
      },
      "/src/generated/shop/infrastructure/repository/LampRepositoryImpl.ts": {
        getLampRepository: () => lampRepository,
      },
      "/src/generated/shop/infrastructure/repository/KitRepositoryImpl.ts": {
        getKitRepository: () => kitRepository,
      },
      "/src/generated/shop/infrastructure/repository/AreaRepositoryImpl.ts": {
        getAreaRepository: () => areaRepository,
      },
    },
    apiClients: {
      "/src/generated/shop/infrastructure/api/WidgetApiClient.ts": {
        getWidgetApiClient: () => service,
      },
    },
    allSchemaPaths: [
      "/src/generated/shop/domain/entity/Widget.schema.ts",
      "/src/generated/shop/domain/entity/Region.schema.ts",
      "/src/generated/shop/domain/entity/Kit.schema.ts",
      "/src/generated/shop/domain/entity/Gauge.schema.ts",
      "/src/generated/shop/domain/entity/Lamp.schema.ts",
      "/src/generated/shop/domain/entity/Area.schema.ts",
      "/src/generated/shop/domain/entity/Crate.schema.ts",
      "/src/generated/shop/domain/entity/Pallet.schema.ts",
    ],
    configs: new Map([
      // Board, calendar and timeline are offered only where a resource names them.
      [
        "widget",
        {
          views: ["table", "board", "calendar", "timeline"],
          // An inactive widget keeps its currency: its cell shows it read-only, with the reason.
          editors: {
            currency: {
              locked: (row: Record<string, unknown>) =>
                row.status === "inactive" ? "An inactive widget keeps its currency" : undefined,
            },
          },
        },
      ],
      [
        "region",
        {
          views: ["table", "board"],
          // The list's button names the thing in the resource's own words.
          createLabel: "Add a region",
          // A move that asks to be in the row's menu, beside View and Edit.
          actions: [
            {
              id: "close",
              label: "Close region",
              inMenu: true,
              verb: { path: (row: Record<string, unknown>) => `api/v1/regions/${row.id}/close` },
              confirm: "Nobody can ship there afterwards.",
            },
          ],
        },
      ],
      ["crate", { listFields: ["colour", "size"] }],
      ["pallet", { listFields: ["colour", "size"], keepEmpty: ["colour"] }],
      ["area", { defaultView: "Tree" }],
      ["gauge", { search: false }],
      [
        "lamp",
        {
          // Two moves that each fit one state: with one lamp ticked the bar offers only the one it takes.
          bulkActions: [
            {
              id: "switch-on",
              label: "Switch on",
              when: (row: Record<string, unknown>) => row.status === "off",
              each: { path: (row: Record<string, unknown>) => `api/v1/lamps/${row.id}/on` },
            },
            {
              id: "switch-off",
              label: "Switch off",
              when: (row: Record<string, unknown>) => row.status === "on",
              each: { path: (row: Record<string, unknown>) => `api/v1/lamps/${row.id}/off` },
            },
          ],
          formats: {
            status: (value: unknown, row: Record<string, unknown>) => (
              <button type="button" aria-pressed={value === "on"}>
                {`Switch ${String(row.name)}`}
              </button>
            ),
          },
          identity: {
            marks: (row: Record<string, unknown>) =>
              row.fragile ? <span data-lamp-mark>Fragile</span> : null,
          },
        },
      ],
      [
        "kit",
        {
          // A kit has no tree, so asking for one opens the table (the kit test reads its rows there).
          defaultView: "Tree",
          // A kit has no batch service, so a selection column exists only because it has a move of its own.
          bulkActions: [
            {
              id: "archive",
              label: "Archive",
              each: { path: (row: Record<string, unknown>) => `api/v1/kits/${row.id}/archive` },
            },
            // A move with a dialog of its own: the list hands it the rows and clears the selection when it is done.
            {
              id: "reprice",
              label: "Reprice",
              dialog: ({
                rows,
                opened,
                onDone,
              }: {
                rows: readonly { id: string; name: string }[];
                opened: boolean;
                onDone: () => void;
              }) =>
                opened ? (
                  <div role="dialog" aria-label="Reprice kits">
                    <span>{`Own dialog for ${rows.map((r) => r.name).join(" and ")}`}</span>
                    <button type="button" onClick={onDone}>
                      Saved it
                    </button>
                  </div>
                ) : null,
            },
          ],
          nested: {
            include: "parts",
            of: (row: Record<string, unknown>) => row.parts as Record<string, unknown>[],
            noun: { one: "part", many: "parts" },
            key: (c: Record<string, unknown>) => String(c.id),
            title: (c: Record<string, unknown>) => String(c.label),
            sub: (c: Record<string, unknown>) => String(c.sku),
            // A tag the resource draws itself (a badge in its own colour).
            tag: (c: Record<string, unknown>) =>
              c.is_default ? createElement("em", null, "Main") : undefined,
            order: (a: Record<string, unknown>, b: Record<string, unknown>) =>
              Number(b.is_default) - Number(a.is_default),
            showSingle: false,
            columns: [
              {
                id: "price",
                header: "Price",
                numeric: true,
                child: (c: Record<string, unknown>) => `P${String(c.price)}`,
                parent: (all: readonly Record<string, unknown>[]) => `${all.length} prices`,
              },
              {
                id: "stock",
                header: "Stock",
                numeric: true,
                child: (c: Record<string, unknown>) => `S${String(c.stock ?? "?")}`,
              },
              // Drawn in the kit's own Grade column, read with the row it hangs under.
              {
                id: "grade",
                column: "grade",
                header: "Grade",
                child: (c: Record<string, unknown>, row: Record<string, unknown>) =>
                  `${String(row.name)}/${String(c.label)}`,
              },
            ],
            enrich: (children: readonly Record<string, unknown>[]) => partStock(children),
          },
        },
      ],
    ]),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [
          {
            label: "Catalog",
            items: [
              { key: "widget", label: "Widgets" },
              { key: "region", label: "Regions" },
              { key: "crate", label: "Crates" },
              { key: "pallet", label: "Pallets" },
              { key: "kit", label: "Kits" },
              { key: "gauge", label: "Gauges" },
              { key: "lamp", label: "Lamps" },
              { key: "area", label: "Areas" },
            ],
          },
        ],
      },
    ],
  });
});

beforeEach(() => {
  repository.findAll.mockReset().mockResolvedValue(pageOf(rows));
  repository.findById.mockReset().mockResolvedValue(undefined);
  repository.count.mockReset().mockResolvedValue(rows.length);
  repository.delete.mockReset().mockResolvedValue(undefined);
  regionRepository.findAll.mockReset().mockResolvedValue(pageOf(regionRows, 2));
  regionRepository.findById.mockReset().mockResolvedValue(undefined);
  regionRepository.count.mockReset().mockResolvedValue(regionRows.length);
  regionRepository.delete.mockReset().mockResolvedValue(undefined);
  kitRepository.findAll.mockReset().mockResolvedValue(pageOf(kitRows, 2));
  gaugeRepository.findAll.mockReset().mockResolvedValue(pageOf([{ id: "g-1", name: "Dial" }], 1));
  gaugeRepository.count.mockReset().mockResolvedValue(1);
  lampRepository.findAll.mockReset().mockResolvedValue(pageOf(lampRows, 2));
  lampRepository.count.mockReset().mockResolvedValue(lampRows.length);
  areaRepository.findAll.mockReset().mockResolvedValue(pageOf(areaRows, 3));
  areaRepository.count.mockReset().mockResolvedValue(areaRows.length);
  kitRepository.count.mockReset().mockResolvedValue(kitRows.length);
  for (const repo of [crateRepository, palletRepository]) {
    repo.findAll.mockReset().mockResolvedValue(pageOf(crateRows, 2));
    repo.findById.mockReset().mockResolvedValue(undefined);
    repo.count.mockReset().mockResolvedValue(crateRows.length);
  }
  regionRepository.findById
    .mockReset()
    .mockImplementation(async (id: string) => regionRows.find((r) => r.id === id));
  partStock
    .mockReset()
    .mockImplementation(async (children: readonly { id: string }[]) =>
      Object.fromEntries(children.map((c, i) => [c.id, { stock: 10 + i }])),
    );
  service.getDeleted.mockReset().mockResolvedValue(pageOf(rows, 2));
  service.bulkDelete.mockReset().mockResolvedValue({ soft_deleted: 1 });
  verbs.send.mockReset().mockResolvedValue(null);
  verbs.calls.length = 0;
});

afterEach(() => {
  cleanup();
  setTransferPages({ import: false, export: false });
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderList(resource = "widget", where?: Parameters<typeof paths.list>[2]) {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.list("shop", resource, where)] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        {/* main.tsx mounts the modals manager around the router; confirm dialogs need it. */}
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

const rowsShown = async () =>
  waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0), { timeout: 5000 });

const openMenu = async () => {
  fireEvent.click(screen.getByLabelText("More list options"));
  // The item also says how many columns are hidden, and reads "Hide column picker" while the picker is
  // open, so match either start.
  await screen.findByText(/^(Choose columns|Hide column picker)/, undefined, { timeout: 5000 });
};

describe("a wired list screen", () => {
  it("puts the rows on the screen, titled by the label field with the code beneath", async () => {
    await renderList();
    await rowsShown();
    expect(screen.getAllByText("Bellows").length).toBeGreaterThan(0);
    expect(screen.getAllByText("ANV01").length).toBeGreaterThan(0);
  });

  it("colours a row's state by the tones the product set for this resource, read off the stored value", async () => {
    setStatusTones({ active: "warn" }, "widget");
    setStatusTones({ active: "bad" }, "region");
    try {
      await renderList();
      await rowsShown();
      const pills = await waitFor(() => {
        const found = screen
          .getAllByText("Active")
          .map((n) => n.closest("span"))
          .filter((n): n is HTMLElement => Boolean(n?.style.color));
        expect(found.length).toBeGreaterThan(0);
        return found;
      });
      for (const pill of pills) expect(pill.style.color).toBe("var(--bb-warn)");
    } finally {
      resetStatusTones();
    }
  });

  it("reads a cell through the resource's own format, as the record does", async () => {
    await renderList();
    await rowsShown();
    // The raw value is IDR; the resource says how it reads.
    await waitFor(() => expect(screen.getAllByText("Rp (IDR)").length).toBe(rows.length));
    expect(screen.queryByText("IDR")).toBeNull();
    // A format that returns markup cannot be a cell's text, so that column keeps its plain reading.
    expect(screen.getAllByText("ANV01").length).toBeGreaterThan(0);
  });

  it("offers no import or export entry while no page serves one", async () => {
    // The paths exist, the pages do not: an entry would open "Record not found" on every list.
    await renderList();
    await rowsShown();
    await openMenu();
    expect(screen.queryByText("Export to a file")).toBeNull();
    expect(screen.queryByText("Import from a file")).toBeNull();
    // The group holds only the trash, which this soft-deleting resource has.
    expect(menuItems().map((i) => i.textContent)).toContain("Trash");
  });

  it("offers the export entry once a product turns it on, and opens the export dialog over the list", async () => {
    setTransferPages({ export: true });
    const router = await renderList();
    await rowsShown();
    await openMenu();
    // Import needs a resource whose service takes it (`imports`); this one says nothing.
    expect(screen.queryByText("Import from a file")).toBeNull();

    fireEvent.click(screen.getByText("Export to a file"));
    expect(await screen.findByText("Export Widgets")).toBeTruthy();
    expect(screen.getByText("Data to export")).toBeTruthy();
    expect(screen.getByText("Excel (.xlsx)")).toBeTruthy();
    // Nothing is ticked, so "only the selected" waits for a selection.
    expect(screen.getByText("Select widgets in the table first")).toBeTruthy();
    expect(router.state.location.pathname).toBe(paths.list("shop", "widget"));
  });

  it("offers the draft Calendar and Timeline views while drafts are shown", async () => {
    // The control for the build-mode test: the same list, with drafts on, has both.
    await renderList();
    await rowsShown();
    expect(screen.getAllByText("Calendar").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Timeline").length).toBeGreaterThan(0);
  });

  it("reports the server's total, not the size of the page in hand", async () => {
    await renderList();
    await rowsShown();
    // Two rows were returned out of 88. Counting the page would say "2".
    await waitFor(() => expect(screen.getAllByText(/88/).length).toBeGreaterThan(0));
  });

  it("says so when the read fails, rather than showing an empty list", async () => {
    repository.findAll.mockRejectedValue(new Error("boom"));
    await renderList();
    await waitFor(() => expect(screen.getAllByText(/couldn't load widgets/i).length).toBe(1), {
      timeout: 5000,
    });
    expect(screen.queryByText("boom")).toBeNull();
    expect(screen.queryByText(/No widgets match this view/i)).toBeNull();
  });

  it("identifies each column by the field behind it", async () => {
    await renderList();
    await rowsShown();
    // The title column is headed by the singular, not the plural minus an "s", and no column is headed by
    // the placeholder used for an unresolved slot.
    expect(screen.getByRole("columnheader", { name: /^Widget\b/ })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "—" })).toBeNull();
  });

  it("lets rows be selected, which is the only way the bulk actions are reachable", async () => {
    await renderList();
    await rowsShown();
    const boxes = screen.getAllByLabelText("Select row");
    expect(boxes.length).toBe(rows.length);
    expect(
      screen.queryByText("Delete selected"),
      "bulk bar shows with nothing selected",
    ).toBeNull();

    fireEvent.click(boxes[0] as Element);

    await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());
    expect(screen.getByText("Edit selected")).toBeTruthy();
    expect(screen.getByText("Delete selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear selection" })).toBeTruthy();
  });

  it("confirms before a bulk delete instead of firing it from the button", async () => {
    await renderList();
    await rowsShown();
    fireEvent.click(screen.getAllByLabelText("Select row")[0] as Element);
    await waitFor(() => expect(screen.getByText("Delete selected")).toBeTruthy());

    fireEvent.click(screen.getByText("Delete selected"));

    await waitFor(() =>
      expect(screen.getByText(/will be moved to trash/i), "no confirm dialog").toBeTruthy(),
    );
    expect(service.bulkDelete, "deleted before confirming").not.toHaveBeenCalled();
  });

  it("offers a schema-derived field picker for a bulk edit", async () => {
    await renderList();
    await rowsShown();
    fireEvent.click(screen.getAllByLabelText("Select row")[0] as Element);
    await waitFor(() => expect(screen.getByText("Edit selected")).toBeTruthy());

    fireEvent.click(screen.getByText("Edit selected"));

    await waitFor(() => expect(screen.getByText(/Set one field to the same value/i)).toBeTruthy());
    expect(screen.getByText("Apply to 1")).toBeTruthy();
  });

  it("opens the resource's own bulk-edit dialog in place of the generic one, with the selected rows", async () => {
    const d = getResource("widget") as { bulkEdit?: unknown };
    const seen: string[][] = [];
    d.bulkEdit = ({ rows, opened }: { rows: { id: string; name: string }[]; opened: boolean }) => {
      if (opened) seen.push(rows.map((r) => r.id));
      return opened ? <div>Own bulk edit of {rows.length}</div> : null;
    };
    try {
      await renderList();
      await rowsShown();
      fireEvent.click(screen.getAllByLabelText("Select row")[0] as Element);
      await waitFor(() => expect(screen.getByText("Edit selected")).toBeTruthy());

      fireEvent.click(screen.getByText("Edit selected"));

      await waitFor(() => expect(screen.getByText("Own bulk edit of 1")).toBeTruthy());
      expect(
        screen.queryByText(/Set one field to the same value/i),
        "generic dialog too",
      ).toBeNull();
      expect(seen.at(-1)).toHaveLength(1);
    } finally {
      delete d.bulkEdit;
    }
  });

  it("offers a resource's report in the menu, and lays out what it reads", async () => {
    const d = getResource("widget") as { report?: unknown };
    d.report = {
      load: async () => ({
        updatedAt: "2026-11-10T14:00:00Z",
        figures: [
          { label: "Total widgets", value: 24, note: "+2 this month", trend: "up" },
          { label: "Without parts", value: 2, note: "needs a look", trend: "down" },
        ],
        ranking: {
          title: "Parts per widget",
          items: [
            { key: "a", label: "Anvil", value: 412 },
            { key: "b", label: "Bolt", value: 63 },
          ],
        },
        periods: {
          title: "Added",
          subtitle: "last 2 months",
          items: [
            { key: "10", tick: "Oct", value: 1 },
            { key: "11", tick: "Nov", value: 2 },
          ],
          caption: "Nov: 2 new",
        },
        link: {
          label: "See 2 widgets without parts",
          where: [{ field: "id", op: "in", value: "w1,w2" }],
        },
      }),
    };
    try {
      const router = await renderList();
      await rowsShown();
      await openMenu();
      fireEvent.click(menuItems().find((i) => i.textContent === "Report") as Element);

      await waitFor(() =>
        expect(screen.getByRole("heading", { level: 1, name: "Widgets report" })).toBeTruthy(),
      );
      expect(await screen.findByText("Total widgets")).toBeTruthy();
      expect(screen.getByText("+2 this month").getAttribute("data-trend")).toBe("up");
      expect(screen.getByText("Parts per widget")).toBeTruthy();
      expect(screen.getByText("Nov: 2 new")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /See 2 widgets without parts/ }));
      await waitFor(() =>
        expect(router.state.location.pathname).toBe(paths.list("shop", "widget")),
      );
      expect(router.state.location.href).toContain("w1");
    } finally {
      delete d.report;
    }
  });

  it("has no report where the resource reads none", async () => {
    await renderList();
    await rowsShown();
    await openMenu();
    expect(menuItems().some((i) => i.textContent === "Report")).toBe(false);
  });

  it("reads the trash through the service when the menu's trash entry is chosen", async () => {
    await renderList();
    await rowsShown();
    expect(service.getDeleted, "trash read first").not.toHaveBeenCalled();
    // The trash is a rarely opened second read of the list: it waits in the ⋮ menu, not the heading.
    expect(screen.queryByRole("button", { name: "Trash" })).toBeNull();

    await openMenu();
    fireEvent.click(menuItems().find((i) => i.textContent === "Trash") as Element);

    // Deleted rows come from a separate read, not a filter on the live one.
    await waitFor(() => expect(service.getDeleted).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Restore all")).toBeTruthy());
    expect(screen.getByText("Empty trash")).toBeTruthy();
    expect(screen.getByText("Trash Widgets")).toBeTruthy();

    // The way back out is in plain sight, named by the list it goes to.
    fireEvent.click(screen.getByRole("button", { name: "Records" }));
    await waitFor(() => expect(screen.queryByText("Restore all")).toBeNull());
  });

  it("acts on a single row from the kebab menu, and Duplicate opens a seeded create form", async () => {
    const router = await renderList();
    await rowsShown();

    const kebabs = screen.getAllByLabelText("Row actions");
    expect(kebabs.length).toBe(rows.length);

    fireEvent.click(kebabs[0] as Element);
    await waitFor(() => expect(screen.getByText("Duplicate")).toBeTruthy());
    for (const label of ["View", "Edit", "Duplicate", "Delete"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }

    // Duplicate opens a create form seeded from the source rather than writing a copy.
    fireEvent.click(screen.getByText("Duplicate"));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(paths.create("shop", "widget")),
    );
    expect(router.state.location.searchStr).toContain("from=w-1");
  });

  it("offers a trash row its own actions", async () => {
    await renderList();
    await rowsShown();
    await openMenu();
    fireEvent.click(menuItems().find((i) => i.textContent === "Trash") as Element);
    await waitFor(() => expect(screen.getByText("Restore all")).toBeTruthy());

    await waitFor(() => expect(screen.getAllByLabelText("Row actions").length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByLabelText("Row actions")[0] as Element);
    await waitFor(() => expect(screen.getByText("Restore")).toBeTruthy());
    expect(screen.getByText("Delete permanently")).toBeTruthy();
    expect(screen.queryByText("Edit")).toBe(null);
    expect(screen.queryByText("Duplicate")).toBe(null);
  });

  it('names the record a delete dialog is about to bin, rather than "undefined"', async () => {
    await renderList();
    await rowsShown();

    fireEvent.click((await screen.findAllByLabelText("Row actions"))[0] as Element);
    await waitFor(() => expect(screen.getByText("Delete")).toBeTruthy());
    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => expect(screen.getByText(/will be moved to trash/)).toBeTruthy());
    expect(screen.queryByText(/"undefined"/), 'the dialog named the record "undefined"').toBeNull();
    expect(screen.getByText(/"Anvil" will be moved to trash/)).toBeTruthy();
  });

  it("gives a row whose status the schema never listed a board column of its own", async () => {
    // A record can carry a value the enum does not declare: a status retired from the schema, or one added
    // to the service ahead of it. The board drew a column per declared status and placed a card only where
    // the two matched exactly, so such a record was present in every other view and absent here.
    repository.findAll.mockResolvedValue(
      pageOf([{ ...rows[0], status: "receivership" }, rows[1]], 2),
    );
    await renderList();
    await rowsShown();

    fireEvent.click(screen.getByText("Board"));

    await waitFor(() => expect(screen.getByRole("region", { name: "Active" })).toBeTruthy());
    expect(screen.getByRole("region", { name: "Inactive" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Receivership" })).toBeTruthy();
    expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0);
  });

  it("asks once for a typed word, not once per keystroke", async () => {
    await renderList();
    await rowsShown();
    const before = repository.findAll.mock.calls.length;

    const box = screen.getByPlaceholderText(/^Search /i);
    // One key at a time, quicker than the debounce: back-to-back in one tick would batch into a single
    // read even with no debounce at all, and prove nothing.
    for (const value of ["A", "An", "Anv", "Anvi"]) {
      fireEvent.change(box, { target: { value } });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    const searched = () =>
      repository.findAll.mock.calls.slice(before).filter((c) => JSON.stringify(c).includes("Anvi"));
    await waitFor(() => expect(searched().length).toBeGreaterThan(0), { timeout: 5000 });

    // One read for the word, not four: each keystroke used to change the query key, so a four-letter search
    // asked the server four times and threw three answers away.
    const sent = repository.findAll.mock.calls.slice(before);
    expect(sent.length, `sent ${sent.length} reads`).toBe(1);
    expect(JSON.stringify(sent[0])).toContain("Anvi");
  });

  it("re-reads the list where it stands when reloaded, rather than starting it over", async () => {
    await renderList();
    await rowsShown();

    fireEvent.change(screen.getByPlaceholderText(/^Search /i), { target: { value: "Anvil" } });
    await waitFor(
      () =>
        expect(repository.findAll.mock.calls.some((c) => JSON.stringify(c).includes("Anvil"))).toBe(
          true,
        ),
      { timeout: 5000 },
    );

    // The button ignores clicks while a read is in flight, so let the narrowed read settle first.
    const reload = screen.getByRole("button", { name: "Reload" });
    await waitFor(() => expect(reload.hasAttribute("data-loading")).toBe(false));

    const before = repository.findAll.mock.calls.length;
    const narrowed = JSON.stringify(repository.findAll.mock.calls[before - 1]);

    fireEvent.click(reload);

    await waitFor(() => expect(repository.findAll.mock.calls.length).toBeGreaterThan(before));
    // The same list: the search survives and the page is not reset to the first one. This is the
    // difference between the button and a browser reload.
    expect(JSON.stringify(repository.findAll.mock.calls.at(-1))).toBe(narrowed);
  });
});

/**
 * The list toolbar: what it offers and where.
 *
 * Everything a person can do TO the list, rather than to a record in it, sits in one place: the search
 * box, a reload, a filter control that says how many filters are in force, and one menu behind the ⋮.
 * These go through the real screen because the risk in gathering them up was never the menu but the wiring
 * underneath: row height had to move out of the table and be handed back down.
 *
 * Menu items are read from the DOM by text, not by role: a Mantine dropdown is positioned by floating-ui,
 * which in jsdom measures every element as zero-sized and leaves the dropdown carrying `display: none`, so
 * Testing Library reports its items as inaccessible and no `*ByRole("menuitem")` query can see them.
 */
const menuItems = () => Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[];
const menuItem = (text: string | RegExp) => {
  const match = menuItems().find((i) =>
    typeof text === "string" ? i.textContent === text : text.test(i.textContent ?? ""),
  );
  if (!match) {
    throw new Error(
      `no menu item matching ${text}; saw: ${menuItems()
        .map((i) => i.textContent)
        .join(" | ")}`,
    );
  }
  return match;
};

describe("opening a row", () => {
  const original = usePanel.getState().open;
  afterEach(() => usePanel.setState({ open: original }));

  it("opens the record once from a click on its title", async () => {
    const open = vi.fn();
    usePanel.setState({ open });
    await renderList();
    await rowsShown();
    fireEvent.click(screen.getAllByText("Anvil")[0]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("widget", "w-1");
  });

  it("shows a value read-only, with the reason, in a row its editor locks", async () => {
    await renderList();
    await rowsShown();
    const locked = document.querySelectorAll("[data-locked-cell]");
    expect(locked.length).toBeGreaterThan(0);
    expect(locked[0]?.getAttribute("title")).toBe("An inactive widget keeps its currency");
    expect(locked[0]?.closest("[data-editable-cell]")).toBeNull();
    // The other row still edits its currency in place.
    expect(screen.getAllByText("Rp (IDR)").some((el) => el.closest("[data-editable-cell]"))).toBe(
      true,
    );
  });

  it("does not open the record from a click on an editable cell", async () => {
    const open = vi.fn();
    usePanel.setState({ open });
    await renderList();
    await rowsShown();
    fireEvent.click(screen.getAllByText("Rp (IDR)")[0]);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("the list toolbar", () => {
  it("keeps one options menu, in the toolbar, and none between it and the table", async () => {
    await renderList();
    await rowsShown();
    // Two menus offering the same options, one under the other, is the thing this guards against.
    expect(screen.queryByLabelText("Table options"), "the table's own menu is back").toBeNull();
    expect(screen.getByLabelText("Reload")).toBeTruthy();
    // The condition builder is opt-in, so no funnel opens it by default.
    expect(screen.queryByLabelText("Filters")).toBeNull();
    expect(screen.getAllByLabelText("More list options").length).toBe(1);
  });

  it("leads with columns, then row height, then moving records", async () => {
    setTransferPages({ import: true, export: true });
    const d = getResource("widget") as { imports?: boolean };
    d.imports = true;
    try {
      await renderList();
      await rowsShown();
      await openMenu();
      expect(menuItems().map((i) => i.textContent)).toEqual([
        "Choose columns (1 hidden)",
        "Comfortable",
        "Compact",
        "Trash",
        "Import from a file",
        "Export to a file",
      ]);
    } finally {
      delete d.imports;
    }
  });

  it("changes the rows the table draws, not just the tick beside the menu item", async () => {
    await renderList();
    await rowsShown();
    const table = document.querySelector("table");
    const before = table?.getAttribute("style") ?? "";

    await openMenu();
    fireEvent.click(menuItem("Compact"));

    // Row height lives on this screen and has to reach the table it draws.
    await waitFor(() => expect(table?.getAttribute("style")).not.toBe(before));

    // And the menu agrees about which one is on.
    await openMenu();
    await waitFor(() => expect(menuItem("Compact").style.fontWeight).toBe("600"));
  });

  it("opens the column picker from the menu, and says what it is hiding", async () => {
    await renderList();
    await rowsShown();
    expect(screen.queryByRole("checkbox", { name: "Currency" })).toBeNull();
    expect(screen.getAllByText("Rp (IDR)").length).toBe(rows.length);

    await openMenu();
    fireEvent.click(menuItem(/Choose columns/));

    const box = await screen.findByRole("checkbox", { name: "Currency" });
    fireEvent.click(box);
    // The column is really gone from the table, not just unticked.
    await waitFor(() => expect(screen.queryAllByText("Rp (IDR)").length).toBe(0));

    // Hiding a column is reported where the picker is opened from, so a column missing from the table is
    // explained without hunting for the reason.
    await openMenu();
    await waitFor(() => expect(menuItem(/column picker \(2 hidden\)/)).toBeTruthy());
  });

  it("hides a column from its own header menu", async () => {
    await renderList();
    await rowsShown();
    expect(screen.getAllByText("Rp (IDR)").length).toBe(rows.length);

    const header = screen.getByRole("columnheader", { name: /Currency/ });
    fireEvent.click(within(header).getByLabelText("Column options"));
    await screen.findByText("Hide column", undefined, { timeout: 5000 });
    fireEvent.click(menuItem("Hide column"));

    // Gone from the table, and the picker counts it with the others it is hiding.
    await waitFor(() => expect(screen.queryAllByText("Rp (IDR)").length).toBe(0));
    await openMenu();
    await waitFor(() => expect(menuItem(/\(2 hidden\)/)).toBeTruthy());
  });

  it("shows the records on the board, even with no status to group them by", async () => {
    await renderList("region");
    await waitFor(() => expect(screen.getAllByText("Aceh").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByText("Board"));

    // The board drew one column per declared status, and a lookup like this declares none, so it came up
    // blank on a list that was not empty, with no empty state either to say why.
    await waitFor(() => expect(screen.getAllByText("Bali").length).toBeGreaterThan(0));
    // Nothing to group by is not the same as nothing to show: one column, named for the records in it, and
    // not named after a status this resource does not have. Rows carry a stand-in "Active" when their
    // schema declares no status field, which as a column title would invent a lifecycle for a lookup.
    expect(screen.getByRole("region", { name: "Regions" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Active" })).toBeNull();
  });

  it("offers Export only on the lists a product's rule names", async () => {
    setTransferPages({ export: (resource) => resource === "region" });
    await renderList();
    await rowsShown();
    await openMenu();
    expect(screen.queryByText("Export to a file")).toBeNull();
  });

  it("opens Import and Export as dialogs over the list, staying on it", async () => {
    setTransferPages({ import: true, export: true });
    const d = getResource("widget") as { imports?: boolean };
    d.imports = true;
    try {
      const router = await renderList();
      await rowsShown();

      await openMenu();
      fireEvent.click(menuItem("Import from a file"));
      expect(await screen.findByText("Import Widgets")).toBeTruthy();
      expect(screen.getByText("1. Download the template")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Import" }).hasAttribute("disabled")).toBe(true);
      expect(router.state.location.pathname).toBe(paths.list("shop", "widget"));
    } finally {
      delete d.imports;
    }
  });

  it("draws a row's children under it: the lead first, two shown, the rest behind Show more", async () => {
    await renderList("kit");
    await waitFor(() => expect(screen.getAllByText("Toolbox").length).toBeGreaterThan(0), {
      timeout: 5000,
    });

    // Asked for with the rows, in one read.
    const wire = kitRepository.findAll.mock.calls.at(-1)?.[1] as Record<string, string>;
    expect(wire.include).toBe("parts");

    // The lead child first with its tag, then the next; the other two wait behind the toggle.
    await screen.findByText("Hammer");
    expect(screen.getByText("Main")).toBeTruthy();
    expect(screen.getByText("Wrench")).toBeTruthy();
    expect(screen.queryByText("Pliers")).toBeNull();
    // The parent summarises all four, not only the two shown; each child's stock came in one read for the page.
    expect(screen.getByText("4 prices")).toBeTruthy();
    expect(partStock).toHaveBeenCalledTimes(1);
    await screen.findByText("S10");

    fireEvent.click(screen.getByRole("button", { name: "Show 2 more parts" }));
    expect(screen.getByText("Pliers")).toBeTruthy();
    expect(screen.getByText("Saw")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer parts" }));
    expect(screen.queryByText("Saw")).toBeNull();

    // A lone child is the row itself here, so it is not drawn twice.
    expect(screen.queryByText("Only")).toBeNull();
    // Children are never selectable: one tick box per row and one for the page.
    expect(screen.getAllByRole("checkbox")).toHaveLength(kitRows.length + 1);
  });

  it("draws a child's value in a column its row already has, and a tag the resource drew itself", async () => {
    await renderList("kit");
    await screen.findByText("Hammer", {}, { timeout: 5000 });
    // One Grade column, the row's own: the children's values go under it, not into a column of theirs.
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
    expect(headers.filter((h) => h.startsWith("Grade"))).toHaveLength(1);
    const at = headers.findIndex((h) => h.startsWith("Grade"));
    const cellOf = (text: string) => screen.getByText(text).closest("td") as HTMLTableCellElement;
    expect(cellOf("Pro").cellIndex).toBe(at);
    expect(cellOf("Toolbox/Hammer").cellIndex).toBe(at);
    expect(cellOf("Toolbox/Wrench").cellIndex).toBe(at);
    // The tag as the resource drew it, not inside the quiet pill.
    const tag = screen.getByText("Main");
    expect(tag.tagName).toBe("EM");
    expect(tag.closest(".bb-nested-tag")).toBeNull();
  });

  it("lets a resource draw its status cell itself, and marks under a row's name", async () => {
    await renderList("lamp");
    await screen.findByText("Desk lamp", {}, { timeout: 5000 });
    // The resource's own cell in the status column, instead of the state's pill.
    const own = screen.getByRole("button", { name: "Switch Desk lamp" });
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
    expect((own.closest("td") as HTMLTableCellElement).cellIndex).toBe(
      headers.findIndex((h) => h.startsWith("Status")),
    );
    expect(own.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Switch Floor lamp" })).toBeTruthy();
    // Marks under the name, only on the row that has them.
    const marks = document.querySelectorAll("[data-lamp-mark]");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.closest("[data-name-marks]")).toBeTruthy();
    expect(marks[0]?.closest("tr")?.textContent).toContain("Desk lamp");
  });

  it("offers one ticked row only the moves it takes, and several rows every move", async () => {
    await renderList("lamp");
    await screen.findByText("Desk lamp", {}, { timeout: 5000 });
    const boxes = screen.getAllByLabelText("Select row");
    // The desk lamp is on: Switch off, never Switch on.
    fireEvent.click(boxes[0] as Element);
    await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch on" })).toBeNull();
    // With the floor lamp (off) ticked too, both stay, each reaching the lamp it fits.
    fireEvent.click(boxes[1] as Element);
    await waitFor(() => expect(screen.getByText("2 selected")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Switch on" })).toBeTruthy();
  });

  it("opens a hierarchy in its tree, folded to its top level, an item under its parent, a hidden one dimmed and named", async () => {
    await renderList("area");
    await waitFor(
      () =>
        expect(screen.getByRole("tab", { name: "Tree" }).getAttribute("aria-selected")).toBe(
          "true",
        ),
      {
        timeout: 5000,
      },
    );
    // A long tree opens on its top level: what hangs under a branch waits until it is opened.
    await screen.findByText("Jawa");
    expect(screen.queryByText("Bandung")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open all" }));
    await screen.findByText("Bandung");
    // Kept out of sight, still listed, and said so.
    expect(screen.getByText("Hidden")).toBeTruthy();
    // The table is one click away.
    fireEvent.click(screen.getByRole("tab", { name: "Table" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Table" }).getAttribute("aria-selected")).toBe("true"),
    );
  });

  it("opens a linked condition in the table, the tree not offered, with its instant read and said in words", async () => {
    await renderList("area", [{ field: "created_at", op: "lt", value: "@now" }]);
    await screen.findByText("Jawa", {}, { timeout: 5000 });
    expect(screen.queryByRole("tab", { name: "Tree" })).toBeNull();
    const chip = document.querySelector("[data-linked-filter]") as HTMLElement;
    expect(chip.textContent).not.toContain("@now");
    expect(chip.textContent).toMatch(/before \d{2} \w{3} \d{4}/);
    const wires = areaRepository.findAll.mock.calls.map((call) => JSON.stringify(call));
    expect(wires.join()).toMatch(/"created_at\[lt\]":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"/);
  });

  it("reads every page of a tree before drawing it, so nothing past the first page is lost", async () => {
    // 150 areas, served 100 to a page as a capped service does.
    const many = Array.from({ length: 150 }, (_, i) => ({
      id: `m-${i + 1}`,
      name: `Area ${i + 1}`,
      parent_id: null,
      is_visible: true,
    }));
    areaRepository.findAll
      .mockReset()
      .mockImplementation(async (query: { page?: number; limit?: number }) => {
        const page = query.page ?? 1;
        const size = Math.min(query.limit ?? 100, 100);
        return {
          ...pageOf(many.slice((page - 1) * size, page * size), many.length),
          page,
          limit: size,
        };
      });

    await renderList("area");
    await screen.findByText("Area 150", {}, { timeout: 5000 });
    expect(screen.queryByText(/The first \d+ are drawn/)).toBeNull();
  });
});

describe("the selection column and the bulk bar", () => {
  it("draws no tick boxes on a list with nothing to do with a selection", async () => {
    // A region has no batch service and no move of its own.
    await renderList("region");
    await screen.findByText("Aceh", {}, { timeout: 5000 });
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("offers the generic edit and delete where the service can batch them", async () => {
    await renderList();
    await rowsShown();
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Select row" })[0]);
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    expect(within(bar).getByRole("button", { name: /Edit selected/ })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: /Delete selected/ })).toBeTruthy();
  });

  it("runs a move of the resource's own once for each selected row, and names the one the service refused", async () => {
    verbs.send.mockImplementation(async (call: { path: string }) => {
      if (call.path.endsWith("/k-2/archive")) throw new Error("Out of stock");
      return null;
    });
    await renderList("kit");
    await screen.findByText("Toolbox", {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    // No batch service: the bar holds the resource's own move, and no generic edit or delete.
    expect(within(bar).queryByRole("button", { name: /Delete selected/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Runs on 2 of the 2 selected.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive" }));
    await within(dialog).findByText(/1 done\. 1 refused\./);
    expect(verbs.send.mock.calls.map((c) => (c[0] as { path: string }).path)).toEqual([
      "api/v1/kits/k-1/archive",
      "api/v1/kits/k-2/archive",
    ]);
    // The refusal is said in the service's own words, beside the row it was for.
    expect(within(dialog).getByText("Out of stock", { exact: false })).toBeTruthy();
    expect(within(dialog).getByText("Single", { exact: false })).toBeTruthy();
  });
});

describe("a bulk move with a dialog of its own", () => {
  it("opens that dialog with the selected rows instead of the generic one, and clears the selection once it is done", async () => {
    await renderList("kit");
    await screen.findByText("Toolbox", {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    fireEvent.click(within(bar).getByRole("button", { name: "Reprice" }));
    const dialog = await screen.findByRole("dialog", { name: "Reprice kits" });
    expect(within(dialog).getByText(/^Own dialog for Toolbox and /)).toBeTruthy();
    expect(within(dialog).queryByText(/Runs on/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Saved it" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Selection actions" })).toBeNull(),
    );
  });
});

describe("the selection bar while a bulk dialog is open", () => {
  it("steps down while the dialog is open, so it never covers the dialog's foot, and returns with the selection", async () => {
    await renderList("kit");
    await screen.findByText("Toolbox", {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    fireEvent.click(within(bar).getByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Selection actions" })).toBeNull(),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: /^Cancel/ }));
    const back = await screen.findByRole("region", { name: "Selection actions" });
    expect(within(back).getByText("2 selected")).toBeTruthy();
  });
});

describe("what the list says about itself", () => {
  const headers = () => screen.queryAllByRole("columnheader").map((h) => h.textContent?.trim());

  it("words the create button as the resource asks, and keeps 'New …' for one that does not", async () => {
    await renderList("region");
    await screen.findByText("Aceh", {}, { timeout: 5000 });
    expect(screen.getByRole("button", { name: "Add a region" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^New region/ })).toBeNull();
    cleanup();
    await renderList();
    await rowsShown();
    expect(screen.getByRole("button", { name: /^New widget/i })).toBeTruthy();
  });

  it("offers a resource's own move in the row's menu, through the same dialog", async () => {
    await renderList("region");
    await screen.findByText("Aceh", {}, { timeout: 5000 });
    fireEvent.click(screen.getAllByRole("button", { name: "Row actions" })[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Close region" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Nobody can ship there afterwards.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Close region/ }));
    await waitFor(() =>
      expect(verbs.calls).toEqual([expect.objectContaining({ path: "api/v1/regions/r-1/close" })]),
    );
  });

  it("leaves out a column that is empty on the whole page, and offers it in the column picker", async () => {
    await renderList("crate");
    await screen.findByText("Crate A", {}, { timeout: 5000 });
    expect(headers().join("|")).toContain("Size");
    expect(headers().join("|")).not.toContain("Colour");
    fireEvent.click(screen.getByLabelText("More list options"));
    fireEvent.click(await screen.findByText(/^Choose columns/));
    // Offered, unticked, with the reason said; ticking it keeps it.
    const box = await screen.findByRole("checkbox", { name: "Colour" });
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(
      await screen.findByText(/Columns with nothing in them on this page are left out/),
    ).toBeTruthy();
    fireEvent.click(box);
    await waitFor(() => expect(headers().join("|")).toContain("Colour"));
  });

  it("keeps an empty column the resource names in keepEmpty", async () => {
    await renderList("pallet");
    await screen.findByText("Crate A", {}, { timeout: 5000 });
    expect(headers().join("|")).toContain("Colour");
  });

  it("names a filtered reference by its record, not by its id, in the linked-from banner", async () => {
    const router = buildRouter(ctx);
    router.update({
      context: ctx,
      history: createMemoryHistory({
        initialEntries: [`${paths.list("shop", "crate")}?where=region_id:eq:r-1`],
      }),
    });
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
    const banner = await screen.findByText(/Opened on a filter/, {}, { timeout: 5000 });
    const filter = await waitFor(
      () => {
        const el = document.querySelector<HTMLElement>('[data-linked-filter="region_id"]');
        if (!el || el.textContent?.includes("…")) throw new Error("not read yet");
        return el;
      },
      { timeout: 5000 },
    );
    expect(banner).toBeTruthy();
    expect(filter.textContent).toContain("Aceh");
    expect(filter.textContent).not.toContain("r-1");
    expect(regionRepository.findById).toHaveBeenCalledWith("r-1");
  });
});

describe("a list whose service has no search", () => {
  it('draws the search box and answers the "/" key on a list that has one (control)', async () => {
    await renderList();
    await rowsShown();
    expect(document.querySelector("[data-list-search]")).not.toBeNull();
    expect(screen.getByPlaceholderText(/^Search widgets/)).toBeTruthy();
  });

  it('draws no search box, and "/" focuses nothing, when the resource says `search: false`', async () => {
    await renderList("gauge");
    await screen.findByText("Dial", {}, { timeout: 5000 });
    expect(document.querySelector("[data-list-search]")).toBeNull();
    expect(screen.queryByPlaceholderText(/^Search gauges/)).toBeNull();
    const before = document.activeElement;
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(before);
    // The rest of the toolbar is untouched, and the list never asks the service to search.
    expect(screen.getByLabelText("More list options")).toBeTruthy();
    for (const call of gaugeRepository.findAll.mock.calls) {
      expect((call[0] as { search?: string }).search).toBeUndefined();
    }
  });
});

describe("selecting rows on a phone", () => {
  /** A window that reads as a phone: every `max-width` query matches. Returns the way back. */
  const phoneWindow = () => {
    const before = window.matchMedia;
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
    return () => {
      window.matchMedia = before;
    };
  };

  it("offers Select in the ⋮ menu of a list with something to do with a selection, and ticks every row", async () => {
    const restore = phoneWindow();
    try {
      await renderList("kit");
      await screen.findByText("Toolbox", {}, { timeout: 5000 });
      // No ticks and no bar until selection starts.
      expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0);
      expect(screen.queryByRole("region", { name: "Selection actions" })).toBeNull();

      fireEvent.click(screen.getByLabelText("More list options"));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Select" }));
      await waitFor(() => expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(2));
      // Nothing is ticked yet: the bar says so and offers a way out.
      const bar = await screen.findByRole("region", { name: "Selection actions" });
      expect(within(bar).getByText("Tap rows to select")).toBeTruthy();
      expect(within(bar).queryByRole("button", { name: "Archive" })).toBeNull();

      // A tap ticks a row (it does not open it); the bar then offers the moves.
      fireEvent.click(document.querySelectorAll("[data-phone-row]")[0]);
      await within(bar).findByText("1 selected");
      expect(within(bar).getByRole("button", { name: "Archive" })).toBeTruthy();

      // Clearing the selection leaves selection mode: no ticks, no bar.
      fireEvent.click(within(bar).getByRole("button", { name: "Clear selection" }));
      await waitFor(() => expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0));
      await waitFor(() =>
        expect(screen.queryByRole("region", { name: "Selection actions" })).toBeNull(),
      );
    } finally {
      restore();
    }
  });

  it("lets Cancel leave selection mode before anything is ticked", async () => {
    const restore = phoneWindow();
    try {
      await renderList("kit");
      await screen.findByText("Toolbox", {}, { timeout: 5000 });
      fireEvent.click(screen.getByLabelText("More list options"));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Select" }));
      const bar = await screen.findByRole("region", { name: "Selection actions" });
      fireEvent.click(within(bar).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0));
    } finally {
      restore();
    }
  });

  it("offers no Select to a list with nothing to do with a selection", async () => {
    const restore = phoneWindow();
    try {
      // A gauge has no service to batch with and no move of its own.
      await renderList("gauge");
      await screen.findByText("Dial", {}, { timeout: 5000 });
      fireEvent.click(screen.getByLabelText("More list options"));
      await screen.findByText(/^Choose columns/);
      expect(menuItems().map((i) => i.textContent)).not.toContain("Select");
    } finally {
      restore();
    }
  });

  it("does not offer Select on a wide list, which has tick boxes of its own", async () => {
    await renderList("kit");
    await screen.findByText("Toolbox", {}, { timeout: 5000 });
    fireEvent.click(screen.getByLabelText("More list options"));
    await screen.findByText(/^Choose columns/);
    expect(menuItems().map((i) => i.textContent)).not.toContain("Select");
  });
});

describe("a column's header menu", () => {
  const openColumnMenu = async (header: RegExp) => {
    fireEvent.click(
      within(screen.getByRole("columnheader", { name: header })).getByLabelText("Column options"),
    );
    await screen.findByText("Sort ascending", undefined, { timeout: 5000 });
  };

  afterEach(() => setColumnFilters("all"));

  it("offers a filter beside the sort, by default", async () => {
    await renderList();
    await rowsShown();
    await openColumnMenu(/^Status/);
    expect(screen.getByText("Filter")).toBeTruthy();
  });

  it("offers no filter the resource did not ask for when the webapp filters by name only", async () => {
    // A service that refuses a filter it was not told about answers 400: the menu must not build one.
    setColumnFilters("named");
    await renderList();
    await rowsShown();
    await openColumnMenu(/^Status/);
    expect(screen.queryByText("Filter")).toBeNull();
    // Sorting is not the switch's business.
    expect(screen.getByText("Sort descending")).toBeTruthy();
  });
});
