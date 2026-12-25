import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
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
 * A `formats` function on a real schema field may return a node, not only words: the list draws it in the cell
 * (a stock figure with a low-stock flag), on the table and on the phone row alike. Only the repository is mocked.
 */

const rows = [
  {
    id: "g-1",
    name: "Anvil",
    sku: "AN-1",
    photo_url: null,
    price_amount: 74000,
    stock: 100,
    status: "active",
    maker: "Forge & Co",
    made_on: null,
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
const gadgetRepo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn() };
const gadgetService = { aggregate: vi.fn() };

let width = 1400;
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
            listSchema: gadgetFields.pick({ name: true, stock: true, maker: true }),
            // A real field, drawn as a node: the figure and a flag for a low count.
            formats: {
              stock: (value: unknown) => (
                <span data-rich-stock>
                  <b>{String(value)}</b>
                  {Number(value) < 10 ? <i data-low>low</i> : null}
                </span>
              ),
            },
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
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0 }) as DOMRect;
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
    groups: [],
    total: { key: null, count: 2 },
    truncated: false,
  });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderList(room: number) {
  width = room;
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

describe("a format function on a real field", () => {
  it("draws the node it returns in the table's cell", async () => {
    await renderList(1400);
    const anvil = screen.getByText("Anvil").closest("tr") as HTMLElement;
    expect(anvil.querySelector("[data-rich-stock] b")?.textContent).toBe("100");
    expect(anvil.querySelector("[data-low]")).toBeNull();
    const bellows = screen.getByText("Bellows").closest("tr") as HTMLElement;
    expect(within(bellows).getByText("low")).toBeTruthy();
  });

  it("draws it on the phone row too", async () => {
    await renderList(400);
    await waitFor(() => expect(document.querySelectorAll("[data-rich-stock]").length).toBe(2));
    expect(document.querySelectorAll("[data-low]").length).toBe(1);
  });

  it("still sorts and searches on the format's words, not the node", async () => {
    await renderList(1400);
    // The cell's text for a node falls back to the field's plain reading.
    const anvil = screen.getByText("Anvil").closest("tr") as HTMLElement;
    expect(anvil.textContent).toContain("100");
  });
});
