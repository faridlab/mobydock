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
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { gadgetFields, generatedSources } from "@/test/fixtures";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/**
 * A list's anatomy on the engine's own list screen: the record's picture in its name cell, the line under the
 * name never repeated as a column, the columns that give way to the room the list has, and the "+n columns"
 * hint that opens the column picker. The list's width is mocked: jsdom lays nothing out.
 */

const rows = [
  {
    id: "g-1",
    name: "Anvil",
    sku: "AN-1",
    photo_url: "/anvil.webp",
    price_amount: 74000,
    stock: 100,
    status: "active",
    maker: "Forge & Co",
    made_on: "2026-03-02",
  },
  {
    id: "g-2",
    name: "Bellows",
    sku: "BE-2",
    photo_url: null,
    price_amount: 12500,
    stock: 4,
    status: "paused",
    maker: "Forge & Co",
    made_on: null,
  },
];
const gadgetRepo = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
};
const gadgetService = { aggregate: vi.fn() };

let room = 0;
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
  window.scrollTo = () => {};

  const built = buildResources(
    generatedSources(
      [
        {
          module: "fixture_shop",
          entity: "Gadget",
          schema: gadgetFields,
          repository: gadgetRepo,
          service: gadgetService,
        },
      ],
      new Map<string, Record<string, unknown>>([
        [
          "gadget",
          {
            listSchema: gadgetFields.pick({
              name: true,
              sku: true,
              price_amount: true,
              stock: true,
              maker: true,
              made_on: true,
              status: true,
            }),
            identity: {
              title: (r: Record<string, unknown>) => String(r.name ?? ""),
              // The code is said under the name, so it is not a column too.
              subtitle: (r: Record<string, unknown>) => String(r.sku ?? ""),
              image: (r: Record<string, unknown>) => (r.photo_url as string | null) ?? null,
              status: "status",
            },
            columnPriority: { stock: 1, maker: 2 },
            views: ["table"],
            filters: [],
          },
        ],
      ]),
    ),
  );
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [{ label: "Shop", items: [{ key: "gadget", label: "Gadgets" }] }],
      },
    ],
  });
});

beforeEach(() => {
  room = 0;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: room, height: 20, top: 0, left: 0, right: room, bottom: 20, x: 0, y: 0 }) as DOMRect;
  gadgetRepo.findAll.mockReset().mockResolvedValue({
    data: rows,
    total: rows.length,
    page: 1,
    limit: 25,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  gadgetRepo.findById.mockReset().mockResolvedValue(rows[0]);
  gadgetRepo.count.mockReset().mockResolvedValue(rows.length);
  gadgetService.aggregate.mockReset().mockResolvedValue({
    groups: [
      { key: "active", count: 1 },
      { key: "paused", count: 1 },
    ],
    total: { key: null, count: 2 },
    truncated: false,
  });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderList(width: number) {
  room = width;
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.list("shop", "gadget")] }),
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
  await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0), {
    timeout: 5000,
  });
}

const headerTexts = () =>
  [...document.querySelectorAll("table.bb-table thead th .bb-th-label")].map((e) => e.textContent);

describe("the name cell", () => {
  it("draws the record's photo before its name, and the grey tile for one without", async () => {
    await renderList(1400);
    const first = screen.getByText("Anvil").closest("tr") as HTMLElement;
    expect(first.querySelector("img")?.getAttribute("src")).toBe("/anvil.webp");
    const second = screen.getByText("Bellows").closest("tr") as HTMLElement;
    expect(within(second).getByRole("img", { name: "No photo" })).toBeTruthy();
    // The line under the name, on one line with the whole of it on hover.
    expect(within(first).getByText("AN-1").getAttribute("title")).toBe("AN-1");
  });

  it("does not repeat what the line under the name says as a column", async () => {
    await renderList(1400);
    expect(headerTexts()).not.toContain("SKU");
    expect(headerTexts()).toEqual(expect.arrayContaining(["Price", "Stock", "Maker"]));
  });
});

describe("a list short of room", () => {
  it("hides the columns that matter least and says how many, and the hint opens the column picker", async () => {
    await renderList(760);
    // The day (3) and the maker (2) go; the price, the stock and the state stay.
    await waitFor(() => expect(document.querySelector("[data-cols-hint]")).toBeTruthy());
    expect(headerTexts()).not.toContain("Made on");
    expect(headerTexts()).not.toContain("Maker");
    expect(headerTexts()).toEqual(expect.arrayContaining(["Price", "Stock"]));
    const hint = document.querySelector("[data-cols-hint]") as HTMLElement;
    expect(hint.textContent).toBe("+2 columns");
    expect(document.querySelector("[data-column-picker]")).toBeNull();
    fireEvent.click(hint);
    const picker = document.querySelector("[data-column-picker]") as HTMLElement;
    expect(picker).toBeTruthy();
    // What was hidden to fit is unticked, with a line saying why.
    const maker = within(picker).getByLabelText("Maker") as HTMLInputElement;
    expect(maker.checked).toBe(false);
    expect(within(picker).getByText(/hidden to fit the list/)).toBeTruthy();
    // Ticking it brings it back, and nothing else is traded for it.
    fireEvent.click(maker);
    await waitFor(() => expect(headerTexts()).toContain("Maker"));
    expect(headerTexts()).toEqual(expect.arrayContaining(["Price", "Stock"]));
  });
});
