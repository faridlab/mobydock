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

const account = vi.hoisted(() => ({ id: "u-1" }));
vi.mock("@/auth/AuthProvider", async () => {
  const signedIn = (await import("@/test/auth")).signedInAs();
  return { ...signedIn, useAuth: () => ({ ...signedIn.useAuth(), user: { id: account.id } }) };
});

/**
 * The columns a person chooses in a list are kept in this browser, per account and list, until they reset them.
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
                price_amount: true,
              }),
              columns: [
                { field: "maker", header: "Maker", defaultHidden: true },
                { field: "price_amount", header: "Price" },
              ],
              views: ["table"],
              actions: [
                { id: "archive", label: "Archive", inList: true, run: async () => undefined },
              ],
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
  account.id = "u-1";
  localStorage.clear();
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

const tick = async (name: string) => fireEvent.click(await screen.findByRole("checkbox", { name }));

/** Tick "Maker", untick "Price", and leave the list. */
async function chooseAndLeave() {
  await renderList();
  await openPicker();
  await tick("Maker");
  await tick("Price");
  await waitFor(() => expect(headers()).not.toContain("Price"));
  cleanup();
}

describe("the columns a person chose", () => {
  it("are still chosen when they come back to the list", async () => {
    await chooseAndLeave();
    await renderList();
    expect(headers()).toContain("Maker");
    expect(headers()).not.toContain("Price");
  });

  it("are not another account's", async () => {
    await chooseAndLeave();
    account.id = "u-2";
    await renderList();
    expect(headers()).not.toContain("Maker");
    expect(headers()).toContain("Price");
  });

  it("go back to the standard with Reset, and stay there", async () => {
    await chooseAndLeave();
    await renderList();
    await openPicker();
    fireEvent.click(await screen.findByRole("button", { name: "Reset" }));
    await waitFor(() => expect(headers()).toContain("Price"));
    expect(headers()).not.toContain("Maker");
    // Nothing left to reset.
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    cleanup();
    await renderList();
    expect(headers()).toContain("Price");
    expect(headers()).not.toContain("Maker");
  });

  it("offer no Reset while nothing was changed", async () => {
    await renderList();
    await openPicker();
    await screen.findByRole("checkbox", { name: "Maker" });
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });

  it("ignore a column the list no longer has, and whatever cannot be read", async () => {
    localStorage.setItem(
      "bb.columns.u-1.gadget",
      JSON.stringify({ hidden: { gone: true, maker: false }, asked: ["gone", "maker"] }),
    );
    await renderList();
    expect(headers()).toContain("Maker");
    cleanup();
    localStorage.setItem("bb.columns.u-1.gadget", "{not json");
    await renderList();
    expect(headers()).not.toContain("Maker");
    expect(headers()).toContain("Price");
  });
});

async function openMenu() {
  fireEvent.click(screen.getByLabelText("More list options"));
  await screen.findByRole("menu");
}

const menuItem = async (name: RegExp) =>
  waitFor(() => {
    const found = [...document.querySelectorAll('[role="menuitem"]')].find((e) =>
      name.test(e.textContent ?? ""),
    );
    expect(found).toBeTruthy();
    return found as HTMLElement;
  });

const rowStyle = () => document.querySelector("table.bb-table")?.getAttribute("style") ?? "";

describe("the row buttons' column", () => {
  it("is not one a person can switch off", async () => {
    await renderList();
    expect(headers()).toContain("Action");
    await openPicker();
    await screen.findByRole("checkbox", { name: "Maker" });
    expect(screen.queryByRole("checkbox", { name: "Action" })).toBeNull();
  });

  it("comes back for someone who switched it off before", async () => {
    localStorage.setItem("bb.columns.u-1.gadget", JSON.stringify({ hidden: { __next: true } }));
    await renderList();
    expect(headers()).toContain("Action");
    await openPicker();
    await screen.findByRole("checkbox", { name: "Maker" });
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });
});

describe("the row height a person chose", () => {
  it("is still chosen when they come back, until they reset it", async () => {
    await renderList();
    const standard = rowStyle();
    await openMenu();
    fireEvent.click(await menuItem(/^Compact$/));
    await waitFor(() => expect(rowStyle()).not.toBe(standard));
    const compact = rowStyle();
    cleanup();

    await renderList();
    expect(rowStyle()).toBe(compact);
    await openPicker();
    fireEvent.click(await screen.findByRole("button", { name: "Reset" }));
    await waitFor(() => expect(rowStyle()).toBe(standard));
    cleanup();

    await renderList();
    expect(rowStyle()).toBe(standard);
  });
});
