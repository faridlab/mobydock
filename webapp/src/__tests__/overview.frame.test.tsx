import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { IconBox } from "@tabler/icons-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { ReportFigure, ReportList } from "@/features/home/Overview";
import { type AppOverview, resetAppOverviews, setAppOverviews, setMenu } from "@/menu";
import { buildRouter } from "@/router";

/**
 * The overview frame ("Ringkasan") as the router draws it on `/<app>`: the three slots in order, tiles counted
 * the way their list counts them and linking to that list, a calm tile when nothing waits, and every tile and
 * report keeping its own failure to itself.
 */
// The test registers its own resources and menu; the product's registry and shell setup (which gives the product's
// own overviews, replacing the ones set here) are not fetched over them when the router first loads.
vi.mock("@/crud/loadResources", () => ({
  loadResources: async () => undefined,
  loadShellSetup: async () => undefined,
  warmResources: () => undefined,
}));
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((permission) => permission !== "secret.read"),
);

/** How many widgets each status holds; asking for `broken` fails, as a service that cannot answer would. */
const byStatus: Record<string, number> = { open: 3, done: 0 };
const counted: Record<string, string>[] = [];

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

  const schema = z.object({
    id: z.string(),
    name: z.string(),
    status: z.enum(["open", "done", "broken"]),
  });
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
    // The list's own one-row page is the fallback count; it fails for `broken` too.
    findAll: vi.fn(async (_params: unknown, wire: Record<string, string> = {}) => {
      if (wire["status[eq]"] === "broken") throw new Error("The service could not list these.");
      return page;
    }),
    findById: vi.fn().mockResolvedValue(undefined),
    count: vi.fn(async (wire: Record<string, string>) => {
      counted.push(wire);
      const status = wire["status[eq]"];
      if (status === "broken") throw new Error("The service could not count these.");
      return status ? (byStatus[status] ?? 0) : 3;
    }),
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
        sections: [{ label: "Catalog", items: [{ key: "widget", label: "Widgets" }] }],
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  resetAppOverviews();
  counted.length = 0;
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function openShop(overview: AppOverview) {
  setAppOverviews({ shop: overview });
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: ["/shop"] }) });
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
  await screen.findByRole("heading", { name: "Shop", level: 1 }, { timeout: 5000 });
  return router;
}

const tile = (label: RegExp | string) => screen.getByText(label).closest("li") as HTMLElement;

describe("an app's overview", () => {
  it("shows its three slots in order, under the app's name, with no way back and no card repeating the title", async () => {
    await openShop({
      needsYou: [{ key: "open", label: "Open widgets", tab: { resource: "widget", id: "open" } }],
      reports: [
        {
          key: "total",
          title: "All widgets",
          useData: () => ({ data: 12 }),
          render: (n: number) => (
            <>
              <ReportFigure value={`${n} in all`} caption="every widget" />
              <ReportList
                label="Newest widgets"
                rows={[
                  {
                    key: "w1",
                    label: "Blue widget",
                    value: "3",
                    to: "/shop/widget/w1",
                    icon: IconBox,
                  },
                ]}
              />
            </>
          ),
        },
      ],
      actions: [
        { key: "new", label: "New widget", to: "/shop/widget/new" },
        { key: "list", label: "Every widget", to: "/shop/widget" },
      ],
    });
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings).toEqual(["Shop", "Needs you", "Reports", "All widgets", "Quick actions"]);
    expect(screen.queryByText(/dashboard/i)).toBeNull();
    expect(screen.getByText("12 in all")).toBeTruthy();
    // A report's short list opens each row's record.
    expect(screen.getByRole("link", { name: /Blue widget/ }).getAttribute("href")).toBe(
      "/shop/widget/w1",
    );
    // The first action is the filled pill, the rest quiet.
    const actions = within(screen.getByRole("region", { name: "Quick actions" })).getAllByRole(
      "button",
    );
    expect(actions.map((b) => b.getAttribute("data-variant"))).toEqual(["filled", "default"]);
  });

  it("counts a tab tile the way the list counts that tab, and links to the list opened on it", async () => {
    await openShop({
      needsYou: [{ key: "open", label: "Open widgets", tab: { resource: "widget", id: "open" } }],
    });
    const link = await screen.findByRole("link", { name: "Open widgets: 3" });
    expect(link.getAttribute("href")).toBe("/shop/widget?tab=open");
    expect(counted).toContainEqual({ "status[eq]": "open" });
  });

  it("links a tile of conditions to the list narrowed to them", async () => {
    await openShop({
      needsYou: [
        {
          key: "open",
          label: "Waiting widgets",
          where: { resource: "widget", conditions: [{ field: "status", op: "eq", value: "open" }] },
        },
      ],
    });
    const link = await screen.findByRole("link", { name: "Waiting widgets: 3" });
    expect(link.getAttribute("href")).toMatch(/^\/shop\/widget\?where=/);
  });

  it("keeps a tile with nothing waiting calm, and marks one with work in amber", async () => {
    await openShop({
      needsYou: [
        { key: "open", label: "Open widgets", tab: { resource: "widget", id: "open" } },
        { key: "done", label: "Done widgets", tab: { resource: "widget", id: "done" } },
      ],
    });
    await screen.findByRole("link", { name: "Done widgets: 0" });
    const calm = tile("Done widgets");
    expect(calm.hasAttribute("data-clear")).toBe(true);
    expect(calm.getAttribute("data-tone")).toBeNull();
    expect(tile("Open widgets").getAttribute("data-tone")).toBe("attention");
    // Something waits, so the section does not say all is clear.
    expect(screen.queryByText("Nothing is waiting for you.")).toBeNull();
  });

  it("says once that nothing waits when every tile counts zero, and keeps the tiles", async () => {
    await openShop({
      needsYou: [{ key: "done", label: "Done widgets", tab: { resource: "widget", id: "done" } }],
    });
    await screen.findByText("Nothing is waiting for you.");
    expect(screen.getByRole("link", { name: "Done widgets: 0" })).toBeTruthy();
  });

  it("shows a failing tile's own error while the other tiles and the reports still draw", async () => {
    await openShop({
      needsYou: [
        { key: "broken", label: "Broken widgets", tab: { resource: "widget", id: "broken" } },
        { key: "open", label: "Open widgets", tab: { resource: "widget", id: "open" } },
        {
          key: "throws",
          label: "Thrown widgets",
          to: "/shop/widget",
          useCount: () => {
            throw new Error("a count of the product's own blew up");
          },
        },
      ],
      reports: [
        {
          key: "fine",
          title: "Fine report",
          useData: () => ({ data: 1 }),
          render: () => <span>fine body</span>,
        },
        {
          key: "failed",
          title: "Failed report",
          useData: () => ({ data: undefined, error: new Error("no"), retry: () => {} }),
          render: () => <span>never</span>,
        },
        {
          key: "crash",
          title: "Crashing report",
          useData: () => ({ data: 1 }),
          render: () => {
            throw new Error("the report's own drawing blew up");
          },
        },
      ],
    });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await waitFor(() => expect(tile("Broken widgets").getAttribute("data-state")).toBe("error"));
    expect(within(tile("Broken widgets")).getByText("Couldn't count")).toBeTruthy();
    expect(within(tile("Broken widgets")).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(tile("Thrown widgets").getAttribute("data-state")).toBe("error");
    expect(await screen.findByRole("link", { name: "Open widgets: 3" })).toBeTruthy();

    expect(screen.getByText("fine body")).toBeTruthy();
    const failed = screen.getByRole("region", { name: "Failed report" });
    expect(within(failed).getByText("This report didn't load.")).toBeTruthy();
    const crashed = screen.getByRole("region", { name: "Crashing report" });
    expect(within(crashed).getByText("This report didn't load.")).toBeTruthy();
    quiet.mockRestore();
  });

  it("never says nothing waits while a tile could not be counted, and does not hide that tile", async () => {
    await openShop({
      needsYou: [
        { key: "done", label: "Done widgets", tab: { resource: "widget", id: "done" } },
        {
          key: "fault",
          label: "Broken widgets",
          tab: { resource: "widget", id: "broken" },
          hideWhenZero: true,
        },
      ],
    });
    await waitFor(() => expect(tile("Broken widgets").getAttribute("data-state")).toBe("error"));
    await screen.findByRole("link", { name: "Done widgets: 0" });
    expect(screen.queryByText("Nothing is waiting for you.")).toBeNull();
  });

  it("draws a report's empty and loading states for it", async () => {
    await openShop({
      reports: [
        {
          key: "empty",
          title: "Empty report",
          useData: () => ({ data: [] as number[] }),
          isEmpty: (d: number[]) => d.length === 0,
          empty: "No widgets sold yet.",
          render: () => <span>rows</span>,
        },
        {
          key: "slow",
          title: "Slow report",
          useData: () => ({ data: undefined, loading: true }),
          render: () => <span>rows</span>,
        },
      ],
    });
    expect(screen.getByText("No widgets sold yet.")).toBeTruthy();
    const slow = screen.getByRole("region", { name: "Slow report" });
    expect(within(slow).getByRole("status")).toBeTruthy();
  });

  it("hides a fault tile while it counts nothing, and leaves out what the person may not see", async () => {
    await openShop({
      needsYou: [
        {
          key: "fault",
          label: "Stuck widgets",
          tab: { resource: "widget", id: "done" },
          hideWhenZero: true,
          tone: "danger",
        },
        { key: "open", label: "Open widgets", tab: { resource: "widget", id: "open" } },
        {
          key: "secret",
          label: "Secret widgets",
          tab: { resource: "widget", id: "open" },
          permission: "secret.read",
        },
      ],
    });
    await screen.findByRole("link", { name: "Open widgets: 3" });
    expect(screen.queryByText("Stuck widgets")).toBeNull();
    expect(screen.queryByText("Secret widgets")).toBeNull();
  });

  it("links the app's full report pages from the head of the Reports section, leaving out one the person may not open", async () => {
    await openShop({
      reports: [
        {
          key: "total",
          title: "All widgets",
          useData: () => ({ data: 12 }),
          render: (n: number) => <span>{n} in all</span>,
        },
      ],
      reportPages: [
        { key: "sales", label: "Widget sales", to: "/shop/widget/sales" },
        {
          key: "secret",
          label: "Secret report",
          to: "/shop/widget/secret",
          permission: "secret.read",
        },
      ],
    });
    const nav = screen.getByRole("navigation", { name: "Full reports" });
    const link = within(nav).getByRole("link", { name: "Widget sales" });
    expect(link.getAttribute("href")).toBe("/shop/widget/sales");
    expect(within(nav).queryByRole("link", { name: "Secret report" })).toBeNull();
    // The links sit in the Reports section, beside its heading, above the cards.
    expect(screen.getByRole("region", { name: "Reports" }).contains(nav)).toBe(true);
  });

  it("draws the Reports section for report pages alone, and not at all when none may be opened", async () => {
    await openShop({
      reportPages: [{ key: "sales", label: "Widget sales", to: "/shop/widget/sales" }],
    });
    expect(screen.getByRole("heading", { name: "Reports", level: 2 })).toBeTruthy();
    cleanup();
    await openShop({
      reportPages: [
        {
          key: "secret",
          label: "Secret report",
          to: "/shop/widget/secret",
          permission: "secret.read",
        },
      ],
    });
    expect(screen.queryByRole("heading", { name: "Reports", level: 2 })).toBeNull();
  });

  it("reads its reports over the period the person picks", async () => {
    const seen: (string | undefined)[] = [];
    await openShop({
      periods: [
        { id: "7d", label: "7 days", days: 7 },
        { id: "30d", label: "30 days", days: 30 },
      ],
      defaultPeriod: "30d",
      reports: [
        {
          key: "sales",
          title: "Sales",
          byPeriod: true,
          useData: (p) => {
            seen.push(p?.id);
            return { data: p?.days ?? 0 };
          },
          render: (days: number) => <span>over {days} days</span>,
        },
      ],
    });
    expect(screen.getByText("over 30 days")).toBeTruthy();
    expect(screen.getByRole("button", { name: "30 days" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    screen.getByRole("button", { name: "7 days" }).click();
    await screen.findByText("over 7 days");
    expect(seen).toContain("7d");
  });
});
