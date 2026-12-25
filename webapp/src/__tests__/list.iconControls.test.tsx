import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildResources } from "@/crud/buildResources";
import { setListLook } from "@/crud/listLook";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { gadgetFields, generatedSources } from "@/test/fixtures";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/**
 * `ListLook.controls: "icons"`: the first filter stays beside the search as a select box, and the toolbar ends in
 * three icon buttons, Filter, Sort and the list's menu (moved there from the page header). The Filter popover adds
 * one field at a time and narrows the list at once; its icon carries how many filters are set.
 */

const rows = [
  {
    id: "g-1",
    name: "Anvil",
    sku: "AN-1",
    price_amount: 74000,
    stock: 100,
    status: "active",
    maker: "Forge",
  },
];
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn() };
// `getDeleted` makes the gadget soft-deleted, so it has a trash.
const service = { aggregate: vi.fn(), getDeleted: vi.fn() };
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
  setListLook({ listMenu: "header", controls: "icons", filtersInToolbar: 1 });
  registerResources(
    buildResources(
      generatedSources(
        [
          {
            module: "fixture_shop",
            entity: "Gadget",
            schema: gadgetFields,
            repository: repo,
            service,
          },
        ],
        new Map<string, Record<string, unknown>>([
          [
            "gadget",
            {
              listSchema: gadgetFields.pick({
                name: true,
                price_amount: true,
                stock: true,
                maker: true,
              }),
              views: ["table"],
              filters: [
                { field: "status", label: "Status" },
                { field: "stock", label: "Stock" },
                { field: "maker", label: "Maker" },
              ],
            },
          ],
        ]),
      ),
    ).resources,
  );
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

afterAll(() => setListLook({}));

beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 20, top: 0, left: 0, right: 1400, bottom: 20, x: 0, y: 0 }) as DOMRect;
  repo.findAll.mockReset().mockResolvedValue({
    data: rows,
    total: 1,
    page: 1,
    limit: 25,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  repo.findById.mockReset().mockResolvedValue(rows[0]);
  repo.count.mockReset().mockResolvedValue(1);
  service.aggregate.mockReset().mockResolvedValue({ groups: [], total: { key: null, count: 1 } });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

async function renderList() {
  const ctx = { auth: { isAuthenticated: () => true, can: () => true } };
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
          <RouterProvider router={router} />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
}

describe("a list whose controls are icons", () => {
  it("keeps the first filter by the search and ends the toolbar with filter, sort and the menu, in that order", async () => {
    await renderList();
    expect(document.querySelector('[data-filter="status"]')).not.toBeNull();
    expect(document.querySelector('[data-filter="stock"]')).toBeNull();
    const filter = document.querySelector("[data-list-filters]");
    const sort = document.querySelector("[data-list-sort]");
    const menu = document.querySelector('[data-list-menu="toolbar"]');
    expect(filter && sort && menu).toBeTruthy();
    expect(document.querySelector('[data-list-menu="header"]')).toBeNull();
    const order = [filter, sort, menu].map((el) =>
      [...document.querySelectorAll("button")].indexOf(el as HTMLButtonElement),
    );
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("adds a filter one field at a time, narrows the list at once and counts it on the icon", async () => {
    await renderList();
    fireEvent.click(document.querySelector("[data-list-filters]") as HTMLElement);
    await screen.findByText("No filter yet. Pick a field below.");
    const add = await screen.findByPlaceholderText("Add filter");
    fireEvent.click(add);
    fireEvent.click(await screen.findByRole("option", { name: "Stock", hidden: true }));
    const min = await screen.findByLabelText("Min");
    fireEvent.change(min, { target: { value: "5" } });
    await waitFor(() => {
      const last = JSON.stringify(repo.findAll.mock.calls.at(-1));
      expect(last).toContain("stock");
    });
    await waitFor(() => expect(document.querySelector("[data-filter-count]")).not.toBeNull());
  });
});
