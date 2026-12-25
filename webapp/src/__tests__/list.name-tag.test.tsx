import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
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

/**
 * The quiet word beside a record's name (`identity.tag`), and an action kept off the list (`inList: false`),
 * on the engine's own list screen. The list's width is mocked: jsdom lays nothing out.
 */

/** Set per test: whether the resource's one action is kept off the list. */
const keepOff = { action: true };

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
              subtitle: (r: Record<string, unknown>) => String(r.sku ?? ""),
              tag: (r: Record<string, unknown>) => (Number(r.stock) > 50 ? "Main" : undefined),
              status: "status",
            },
            actions: [
              {
                id: "feature",
                label: "Feature it",
                // A forward move: the one a list row offers, unless it is kept off the list.
                role: "forward",
                get inList() {
                  return keepOff.action ? false : undefined;
                },
                verb: { path: (r: Record<string, unknown>) => `gadgets/${String(r.id)}/feature` },
              },
            ],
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

describe("the name's tag", () => {
  it("sets the word beside the one record it names, and no other", async () => {
    await renderList(1400);
    const first = screen.getByText("Anvil").closest("tr") as HTMLElement;
    expect(first.querySelector("[data-name-tag]")?.textContent).toBe("Main");
    const second = screen.getByText("Bellows").closest("tr") as HTMLElement;
    expect(second.querySelector("[data-name-tag]")).toBeNull();
  });

  it("does not repeat the field it reads as a column", async () => {
    await renderList(1400);
    expect(headerTexts()).not.toContain("Stock");
    expect(headerTexts()).toEqual(expect.arrayContaining(["Price", "Maker"]));
  });
});

describe("the line under a name", () => {
  it("is cut by the room its cell has, not by the width of a shorter name above it", async () => {
    await renderList(1400);
    const line = document.querySelector('tbody [title="AN-1"]') as HTMLElement;
    expect(line.textContent).toBe("AN-1");
    // The box around the name and its line grows to fill the cell; jsdom lays nothing out, so the grow rule
    // itself is what is held here (the real widths are measured in a browser).
    expect(line.parentElement?.style.flexGrow).toBe("1");
    // Its own width still does not count toward the column's: a long code cannot push the columns off.
    expect(line.style.contain).toBe("inline-size");
  });
});

describe("an action kept off the list", () => {
  it("is not a row's next move, and leaves no next-move column", async () => {
    keepOff.action = true;
    await renderList(1400);
    expect(screen.queryByRole("button", { name: "Feature it" })).toBeNull();
    expect(document.querySelector('[data-pin="next"]')).toBeNull();
  });

  it("is offered on each row when the list may show it", async () => {
    keepOff.action = false;
    await renderList(1400);
    expect(screen.getAllByRole("button", { name: "Feature it" }).length).toBeGreaterThan(0);
  });
});
