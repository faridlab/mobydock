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
 * `columns[].defaultHidden`: a column the list offers in "Choose columns" and leaves off until someone ticks it,
 * whether or not `listSchema` names its field.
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
  setListLook({ listMenu: "header" });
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
                stock: true,
              }),
              columns: [
                { field: "maker", header: "Maker", defaultHidden: true },
                { field: "stock", header: "Stock", defaultHidden: true },
              ],
              views: ["table"],
              filters: [],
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

const headers = () =>
  [...document.querySelectorAll("table.bb-table thead th")].map((th) => th.textContent?.trim());

async function openPicker() {
  fireEvent.click(screen.getByLabelText("More list options"));
  const item = await waitFor(() => {
    const found = [...document.querySelectorAll('[role="menuitem"]')].find((e) =>
      /Choose columns/.test(e.textContent ?? ""),
    );
    expect(found).toBeTruthy();
    return found as HTMLElement;
  });
  fireEvent.click(item);
}

describe("a column that starts hidden", () => {
  it("is left off the table, listed or not", async () => {
    await renderList();
    expect(headers()).not.toContain("Maker");
    expect(headers()).not.toContain("Stock");
  });

  it("is offered unticked, and shows its values once ticked", async () => {
    await renderList();
    await openPicker();
    const maker = (await screen.findByRole("checkbox", { name: "Maker" })) as HTMLInputElement;
    expect(maker.checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "Stock" }) as HTMLInputElement).checked).toBe(
      false,
    );
    fireEvent.click(maker);
    await waitFor(() => expect(headers()).toContain("Maker"));
    expect(screen.getByText("Forge")).toBeTruthy();
    expect(headers()).not.toContain("Stock");
  });
});

describe("a column that starts hidden, on a phone", () => {
  const cardText = (selector: string) =>
    [...document.querySelectorAll(`${selector} .bb-phone-value`)].map((e) => e.textContent);

  it("is named on its own line once ticked, and the rest of the card stays as it was", async () => {
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ width: 375, height: 20, top: 0, left: 0, right: 375, bottom: 20, x: 0, y: 0 }) as DOMRect;
    await renderList();
    const before = cardText("[data-phone-meta]");
    await openPicker();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Maker" }));
    await waitFor(() => expect(cardText("[data-phone-named]")).toEqual(["Maker:Forge"]));
    expect(cardText("[data-phone-meta]")).toEqual(before);
  });
});
