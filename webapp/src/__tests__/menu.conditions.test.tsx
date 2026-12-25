import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { IconBox, IconSettings } from "@tabler/icons-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { refreshMenuConditions, resetAppOverviews, setAppOverviews, setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * Menu items shown only while a runtime condition holds (`when`), and where opening an app goes: its overview
 * when it has one, else its first screen (always for `landing: "first-item"`), as the shell draws them.
 */
vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/** The facts the conditions read, changed by the tests. */
const facts = { reports: false, billing: false };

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

  const schema = z.object({ id: z.string(), name: z.string() });
  const page = {
    data: [],
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  };
  const repository = () => ({
    findAll: vi.fn().mockResolvedValue(page),
    findById: vi.fn().mockResolvedValue(undefined),
    count: vi.fn().mockResolvedValue(0),
  });
  const path = "/src/generated/shop/domain/entity/Widget.schema.ts";
  const built = buildResources({
    schemas: {
      [path]: {
        widgetSchema: schema,
        createWidgetSchema: schema.omit({ id: true }),
        updateWidgetSchema: schema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/WidgetRepositoryImpl.ts": {
        getWidgetRepository: () => repository(),
      },
    },
    apiClients: {},
    allSchemaPaths: [path],
    configs: new Map(),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        icon: IconBox,
        sections: [
          {
            label: "Catalog",
            items: [
              { key: "widget", label: "Widgets" },
              { key: "reports", label: "Reports", to: "/", when: () => facts.reports },
            ],
          },
        ],
      },
      {
        id: "billing",
        name: "Billing",
        icon: IconBox,
        sections: [
          {
            label: "Billing",
            items: [{ key: "invoices", label: "Invoices", to: "/", when: () => facts.billing }],
          },
        ],
      },
      {
        id: "setup",
        name: "Setup",
        icon: IconSettings,
        landing: "first-item",
        sections: [
          {
            label: "Store",
            items: [
              { key: "hidden-first", label: "Hidden first", to: "/shop", when: () => false },
              { key: "start", label: "Start", to: "/shop/widget" },
            ],
          },
        ],
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  resetAppOverviews();
  facts.reports = false;
  facts.billing = false;
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderAt(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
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
  await screen.findByRole("navigation", { name: "Apps" }, { timeout: 5000 });
  return router;
}

const railLinks = () =>
  within(screen.getByRole("navigation", { name: "Apps" }))
    .getAllByRole("link")
    .map((a) => a.getAttribute("aria-label"));

describe("a menu item with a runtime condition", () => {
  it("is left out of the sidebar while its condition fails, and shows once the facts change and are refreshed", async () => {
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).queryByRole("link", { name: "Reports" })).toBeNull();

    facts.reports = true;
    act(() => refreshMenuConditions());
    await waitFor(() => expect(within(side).getByRole("link", { name: "Reports" })).toBeTruthy());
  });

  it("takes its app off the rail when it was the app's only screen, and puts it back after a refresh", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(railLinks()).not.toContain("Billing");

    facts.billing = true;
    act(() => refreshMenuConditions());
    await waitFor(() => expect(railLinks()).toContain("Billing"));
  });
});

describe("an app's landing", () => {
  it("opens the first screen the person may see when the app lands on its first item", async () => {
    const router = await renderAt("/setup");
    await waitFor(() => expect(router.state.location.pathname).toBe("/shop/widget"));
  });

  it("opens the app's overview when the product gave it one", async () => {
    setAppOverviews({
      shop: { actions: [{ key: "new", label: "New widget", to: "/shop/widget" }] },
    });
    const router = await renderAt("/shop");
    await screen.findByRole("heading", { name: "Shop", level: 1 });
    expect(screen.getByRole("button", { name: "New widget" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/shop");
  });

  it("opens the first screen of an app that has no overview, instead of a page of links", async () => {
    resetAppOverviews();
    const router = await renderAt("/shop");
    await waitFor(() => expect(router.state.location.pathname).toBe("/shop/widget"));
  });

  it("opens the first screen of an app told to land there, even when it has an overview", async () => {
    setAppOverviews({ setup: { actions: [{ key: "x", label: "X", to: "/" }] } });
    const router = await renderAt("/setup");
    await waitFor(() => expect(router.state.location.pathname).toBe("/shop/widget"));
  });
});
