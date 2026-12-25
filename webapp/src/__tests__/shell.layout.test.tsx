/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { IconBox, IconReceipt, IconSettings, IconUsers } from "@tabler/icons-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";
import { paletteFilter } from "@/components/nav/GlobalSearch";
import { SIDEBAR_WIDTH } from "@/components/shell/AppSidebar";
import { initialsOf, railRuns } from "@/components/shell/Rail";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { chooseAppearance, chosenAppearance, resetAppearance } from "@/lib/appearance";
import { useBrand } from "@/lib/brand";
import { chosenLocale, resetI18n } from "@/lib/i18n";
import { TOUCH_QUERY } from "@/lib/touch";
import { setAccountPath, setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { setMenuCounts } from "@/shell/counts";
import { setAppGroupNames, setHomeEntry, setProductMark } from "@/shell/mark";
import {
  setAppearanceChoice,
  setLanguageChoice,
  setLogoutConfirm,
  setSwitcherMenu,
  setUserMenu,
  setWorkspaceMenu,
  visibleEntries,
} from "@/shell/menus";
import { usePanel } from "@/shell/panel";
import { usePins } from "@/shell/pins";
import { useRecents } from "@/shell/recents";
import { setQuickCreates, setSearchedResources } from "@/shell/search";
import { wideWindow } from "@/test/fixtures";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/** Reads a style sheet from disk: under Vitest a `.css` import comes back empty. */
const sheet = (rel: string) =>
  readFileSync(path.resolve(import.meta.dirname, "..", rel), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const block = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

/**
 * The shell: an icon rail of apps, the chosen app's sidebar beside it, and no header.
 *
 * The rail is the only way between apps and back to the home screen, so what it offers is asserted against
 * the menu and the caller's permissions; the two menus a product fills in (the workspace's, under its name,
 * and the person's) are asserted to hold exactly what the product gave, plus the person and Log out.
 */
const logout = vi.fn();
let grants = new Set(["widget:read", "order:read"]);
// The language saved on the account: undefined is a backend that keeps none.
let accountLocale: string | null | undefined;
const saveAccountLocale = vi.fn();
// The screens below read the resources this file registers; the app's own registry is not fetched over them.
vi.mock("@/crud/loadResources", () => ({
  loadResources: async () => undefined,
  warmResources: () => undefined,
}));
vi.mock("@/auth/accountLocale", () => ({ saveAccountLocale: (l: string) => saveAccountLocale(l) }));
vi.mock("@/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: { id: "u-1", name: "Alex Morgan", email: "alex@example.test", locale: accountLocale },
    logout,
    can: (p: string) => grants.has(p),
    runs: () => true,
    isAuthenticated: () => true,
  }),
}));

const schemaOf = () => z.object({ id: z.string(), name: z.string() });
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

  const entity = (module: string, Entity: string) => {
    const lower = Entity.toLowerCase();
    const schema = schemaOf();
    return {
      schema: [
        `/src/generated/${module}/domain/entity/${Entity}.schema.ts`,
        {
          [`${lower}Schema`]: schema,
          [`create${Entity}Schema`]: schema.omit({ id: true }),
          [`update${Entity}Schema`]: schema.partial(),
        },
      ] as const,
      repo: [
        `/src/generated/${module}/infrastructure/repository/${Entity}RepositoryImpl.ts`,
        { [`get${Entity}Repository`]: () => repository() },
      ] as const,
    };
  };
  const all = [entity("shop", "Widget"), entity("shop", "Order"), entity("people", "Member")];
  const built = buildResources({
    schemas: Object.fromEntries(all.map((e) => e.schema)),
    repositories: Object.fromEntries(all.map((e) => e.repo)),
    apiClients: {},
    allSchemaPaths: all.map((e) => e.schema[0]),
    configs: new Map(),
  });
  // Permissions gate the apps: an app whose screens the caller cannot read is not offered.
  for (const d of built.resources) d.permissions = { read: `${d.name}:read` };
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        icon: IconBox,
        railGroup: "sell",
        sections: [
          { label: "Catalog", items: [{ key: "widget", label: "Widgets" }] },
          { label: "Sales", items: [{ key: "order", label: "Orders" }] },
        ],
      },
      {
        id: "sales",
        name: "Sales",
        icon: IconReceipt,
        railGroup: "sell",
        sections: [{ label: "Sales", items: [{ key: "order", label: "Orders" }] }],
      },
      {
        id: "people",
        name: "People",
        icon: IconUsers,
        sections: [{ label: "People", items: [{ key: "member", label: "Members" }] }],
      },
      {
        // Placed at the rail's foot, as a settings app is.
        id: "setup",
        name: "Setup",
        icon: IconSettings,
        rail: "foot",
        sections: [{ label: "Setup", items: [{ key: "widget", label: "Widgets" }] }],
      },
    ],
  });
  setAccountPath("/shop/widget");
});

afterEach(() => {
  cleanup();
  accountLocale = undefined;
  saveAccountLocale.mockReset();
  setWorkspaceMenu([]);
  setUserMenu([]);
  setLogoutConfirm(false);
  setSwitcherMenu([]);
  setLanguageChoice(true);
  setAppearanceChoice(true);
  resetAppearance();
  resetI18n();
  setMenuCounts({});
  localStorage.clear();
  useRecents.getState().reset();
  setQuickCreates(undefined);
  grants = new Set(["widget:read", "order:read"]);
});

const ctx = { auth: { isAuthenticated: () => true, can: (p: string) => grants.has(p) } };

// Menus open and close at once here. With their fade, a menu just used stays in the page for a moment: the next
// query can find an item of it, and the click lands on a node that has left, or the reopened menu is still
// hidden when it is looked for. How long that moment lasts depends on the machine's load, so a run under load
// failed now and then.
const instantMenus = {
  components: { Menu: { defaultProps: { transitionProps: { duration: 0 } } } },
};

async function renderAt(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  render(
    <MantineProvider theme={instantMenus}>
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

const rail = () => screen.getByRole("navigation", { name: "Apps" });
const menuItems = () =>
  Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) => e.textContent?.trim());

describe("the icon rail", () => {
  it("offers home and every app the caller can read, and marks the one in use", async () => {
    await renderAt(paths.list("shop", "widget"));
    const links = within(rail())
      .getAllByRole("link")
      .map((a) => a.getAttribute("aria-label"));
    // The product's tile leads (home), then the readable apps in the menu's order; People is left out (see the
    // next test).
    expect(links).toEqual(["Home", "Shop", "Sales", "Setup"]);
    expect(within(rail()).getByRole("link", { name: "Shop" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(rail()).getByRole("link", { name: "Sales" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("does not offer an app whose screens the caller cannot read", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(within(rail()).queryByRole("link", { name: "People" })).toBeNull();
  });
});

describe("the app sidebar", () => {
  it("lists the chosen app's screens under its sections, and marks the one open", async () => {
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).getByText("Catalog")).toBeTruthy();
    expect(within(side).getByText("Sales")).toBeTruthy();
    expect(within(side).getByRole("link", { name: "Widgets" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(side).getByRole("link", { name: "Orders" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("shows no app name over nothing when the caller may open none of the app's screens", async () => {
    // A deep link into an app the caller has no screens in: only the way home is left.
    await renderAt(paths.app("people"));
    const side = screen.getByRole("complementary");
    expect(within(side).getByRole("link", { name: "Home" })).toBeTruthy();
    expect(within(side).queryByText("People")).toBeNull();
    expect(within(side).queryByRole("link", { name: "Members" })).toBeNull();
    cleanup();
    // With the permission the name returns, over its screens.
    grants = new Set(["widget:read", "order:read", "member:read"]);
    await renderAt(paths.app("people"));
    const own = screen.getByRole("complementary", { name: "People" });
    expect(within(own).getByText("People")).toBeTruthy();
    expect(within(own).getByRole("link", { name: "Members" })).toBeTruthy();
  });

  it("searches from a box under the sidebar's title: a button that opens the palette, not a field", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(screen.queryByRole("searchbox")).toBeNull();
    const side = screen.getByRole("complementary", { name: "Shop" });
    const box = within(side).getByRole("button", { name: "Search" });
    expect(box.getAttribute("aria-haspopup")).toBe("dialog");
    expect(box.textContent).toContain("Search…");
  });

  it("leads home from the top of every sidebar, named as the product calls it", async () => {
    setHomeEntry({ label: "Dashboard" });
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    const home = within(side).getByRole("link", { name: "Dashboard" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.getAttribute("aria-current")).toBeNull();
    cleanup();
    await renderAt("/");
    const homeSide = screen.getByRole("complementary", { name: "Apps" });
    expect(
      within(homeSide).getByRole("link", { name: "Dashboard" }).getAttribute("aria-current"),
    ).toBe("page");
    setHomeEntry({ label: "Home" });
  });

  it("groups the apps on the home screen under the names the product gives their groups", async () => {
    setAppGroupNames({ sell: "Selling" });
    await renderAt("/");
    const side = screen.getByRole("complementary", { name: "Apps" });
    const selling = within(side).getByRole("region", { name: "Selling" });
    expect(
      within(selling)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Shop", "Sales"]);
    // The foot's app comes last, in a group of its own.
    const links = within(side)
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(links[links.length - 1]).toBe("Setup");
    setAppGroupNames({});
  });

  it("lists the apps on the home screen", async () => {
    await renderAt("/");
    const side = screen.getByRole("complementary", { name: "Apps" });
    expect(within(side).getByRole("link", { name: "Shop" })).toBeTruthy();
    expect(within(side).getByRole("link", { name: "Sales" })).toBeTruthy();
    expect(within(side).queryByRole("link", { name: "People" })).toBeNull();
  });
});

describe("the sidebar's title", () => {
  it("shows what kind of workspace it is under its name, when the brand says", async () => {
    useBrand.setState({ name: "Toko Maju", subtitle: "Tools & machinery" });
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).getByText("Toko Maju")).toBeTruthy();
    expect(within(side).getByText("Tools & machinery")).toBeTruthy();
    useBrand.setState({ subtitle: "" });
    cleanup();
    await renderAt(paths.list("shop", "widget"));
    expect(screen.queryByText("Tools & machinery")).toBeNull();
  });

  it("names the workspace, as plain text while the product gives it no menu", async () => {
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).queryByRole("button", { name: /workspace menu/ })).toBeNull();
    // The app's name moved under the title, as a heading above its screens.
    // The sidebar is its title, its search box, then its body.
    const body = side.querySelector("div:nth-of-type(3)") as HTMLElement;
    expect(within(body).getAllByText("Shop").length).toBeGreaterThan(0);
  });

  it("opens the workspace's details and the workspaces to switch to", async () => {
    setSwitcherMenu([
      {
        key: "details",
        card: {
          title: "Toko Maju",
          lines: [
            {
              key: "address",
              text: "toko-maju.example.test",
              href: "https://toko-maju.example.test",
              newTab: true,
            },
          ],
        },
      },
      { key: "d1", divider: true },
      { key: "stores", heading: "Stores" },
      { key: "this", label: "Toko Maju", description: "This store", checked: true, to: "/" },
      { key: "others", label: "Your other stores", soon: true },
    ]);
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    await waitFor(() => expect(screen.getByText("Stores")).toBeTruthy());
    // Read from the DOM: jsdom leaves a Mantine dropdown hidden, so a role query cannot see inside it.
    const address = screen.getByText("toko-maju.example.test").closest("a") as HTMLAnchorElement;
    expect(address.getAttribute("href")).toBe("https://toko-maju.example.test");
    expect(address.getAttribute("target")).toBe("_blank");
    expect(menuItems()).toEqual(["Toko MajuThis store", "Your other storesSoon"]);
    const current = Array.from(document.querySelectorAll('[role="menuitem"]'))[0];
    expect(current.getAttribute("aria-current")).toBe("true");
  });
});

describe("the search palette", () => {
  afterEach(() => setSearchedResources([]));

  it("finds records of the resources the product searches, and opens one as a tab of the panel", async () => {
    setSearchedResources(["widget"]);
    // The fixture builds a fresh repository on each call: stand one in whose search answers a widget.
    const d = getResource("widget") as AnyResourceDescriptor;
    const original = d.repository;
    const findAll = vi
      .fn()
      .mockResolvedValue({ ...page, data: [{ id: "w-9", name: "Blue widget" }], total: 1 });
    d.repository = (() => ({ ...original(), findAll })) as typeof d.repository;
    onTestFinished(() => {
      d.repository = original;
    });
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Shop" })).getByRole("button", {
        name: "Search",
      }),
    );
    const box = await screen.findByPlaceholderText("Search screens and records…");
    fireEvent.change(box, { target: { value: "blue" } });
    // The palette marks the typed words inside a name, so the name is read whole from its button.
    const hit = await waitFor(
      () => {
        const found = Array.from(document.querySelectorAll("button")).find((b) =>
          b.textContent?.includes("Blue widget"),
        );
        if (!found) throw new Error("no record yet");
        return found;
      },
      { timeout: 3000 },
    );
    // Asked through the resource's own list search.
    expect(JSON.stringify(findAll.mock.calls.at(-1) ?? [])).toContain("blue");
    fireEvent.click(hit);
    await waitFor(() =>
      expect(usePanel.getState().tabs.map((tab) => tab.key)).toEqual(["widget:w-9"]),
    );
  });

  /** Open the palette from the sidebar's Search button. */
  const openPalette = async () => {
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Shop" })).getByRole("button", {
        name: "Search",
      }),
    );
    return screen.findByPlaceholderText(/^Search screens/);
  };
  const paletteLabels = () =>
    Array.from(document.querySelectorAll("[data-palette-action]")).map((a) =>
      a.textContent?.trim(),
    );

  it("lists only the screens the caller may read", async () => {
    // The caller reads widgets alone: orders and members have no screen for them in the palette.
    grants = new Set(["widget:read"]);
    await renderAt(paths.list("shop", "widget"));
    const box = await openPalette();
    fireEvent.change(box, { target: { value: "e" } });
    await waitFor(() => expect(paletteLabels().join("|")).toContain("Widgets"));
    const labels = paletteLabels().join("|");
    expect(labels).not.toContain("Orders");
    expect(labels).not.toContain("Members");
  });

  it("lists a screen once the caller may read it", async () => {
    grants = new Set(["widget:read", "order:read"]);
    await renderAt(paths.list("shop", "widget"));
    const box = await openPalette();
    // Typed, the palette lists the matching screens ("e" is in all three names).
    fireEvent.change(box, { target: { value: "e" } });
    await waitFor(() => expect(paletteLabels().join("|")).toContain("Orders"));
  });

  it("looks records up only in resources the caller may read", async () => {
    grants = new Set(["widget:read"]);
    setSearchedResources(["widget", "order"]);
    const asked = vi.fn().mockResolvedValue({ ...page, data: [], total: 0 });
    for (const name of ["widget", "order"]) {
      const d = getResource(name) as AnyResourceDescriptor;
      const original = d.repository;
      d.repository = (() => ({
        ...original(),
        findAll: (...a: unknown[]) => asked(name, a),
      })) as typeof d.repository;
      onTestFinished(() => {
        d.repository = original;
      });
    }
    await renderAt(paths.list("shop", "widget"));
    const box = await openPalette();
    fireEvent.change(box, { target: { value: "blue" } });
    await new Promise((r) => setTimeout(r, 600));
    const searchedBy = (name: string) =>
      asked.mock.calls.filter(([n, a]) => n === name && JSON.stringify(a).includes("blue"));
    // The order list is not read by this caller: the palette never asks it.
    expect(searchedBy("order")).toHaveLength(0);
    expect(searchedBy("widget").length).toBeGreaterThan(0);
  });

  it("offers a quick action only where the caller may create, and not for a screen they cannot open", async () => {
    grants = new Set(["widget:read", "order:read", "order:create"]);
    const widget = getResource("widget") as AnyResourceDescriptor;
    const order = getResource("order") as AnyResourceDescriptor;
    const before = [widget.permissions, order.permissions];
    widget.permissions = { read: "widget:read", create: "widget:create" };
    order.permissions = { read: "order:read", create: "order:create" };
    onTestFinished(() => {
      widget.permissions = before[0];
      order.permissions = before[1];
    });
    setQuickCreates(["widget", "order"]);
    await renderAt(paths.list("shop", "widget"));
    await openPalette();
    const labels = paletteLabels();
    expect(labels.some((l) => l?.startsWith("New order"))).toBe(true);
    expect(labels.some((l) => l?.startsWith("New widget"))).toBe(false);
  });

  it("does not look into a resource whose service has no search", async () => {
    setSearchedResources(["widget"]);
    const d = getResource("widget") as AnyResourceDescriptor;
    const original = d.repository;
    const findAll = vi
      .fn()
      .mockResolvedValue({ ...page, data: [{ id: "w-9", name: "Blue widget" }], total: 1 });
    d.repository = (() => ({ ...original(), findAll })) as typeof d.repository;
    d.search = false;
    onTestFinished(() => {
      d.repository = original;
      d.search = undefined;
    });
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Shop" })).getByRole("button", {
        name: "Search",
      }),
    );
    const box = await screen.findByPlaceholderText(/^Search screens/);
    fireEvent.change(box, { target: { value: "blue" } });
    await new Promise((r) => setTimeout(r, 600));
    // The open list reads its own rows; none of the reads is the palette searching for the typed word.
    expect(JSON.stringify(findAll.mock.calls)).not.toContain("blue");
  });
});

describe("the palette's sections", () => {
  afterEach(() => setSearchedResources([]));

  it("heads records and screens as sections, explains its keys, and jumps a section with Tab", async () => {
    setSearchedResources(["widget"]);
    const d = getResource("widget") as AnyResourceDescriptor;
    const original = d.repository;
    const findAll = vi.fn().mockResolvedValue({
      ...page,
      data: [
        { id: "w-1", name: "Widget one" },
        { id: "w-2", name: "Widget two" },
      ],
      total: 2,
    });
    d.repository = (() => ({ ...original(), findAll })) as typeof d.repository;
    onTestFinished(() => {
      d.repository = original;
    });
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Shop" })).getByRole("button", {
        name: "Search",
      }),
    );
    const box = await screen.findByPlaceholderText("Search screens and records…");
    fireEvent.change(box, { target: { value: "widget" } });
    await waitFor(
      () =>
        expect(document.querySelectorAll("[data-palette-action]").length).toBeGreaterThanOrEqual(3),
      { timeout: 3000 },
    );
    const labels = Array.from(document.querySelectorAll(".mantine-Spotlight-actionsGroup")).map(
      // Mantine draws a section's label from this variable.
      (g) => (g as HTMLElement).style.getPropertyValue("--spotlight-label").replace(/'/g, ""),
    );
    expect(labels).toEqual(["Widgets", "Screens"]);
    expect(screen.getByText("next section")).toBeTruthy();

    const actions = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-palette-action]"));
    const selected = () => actions().findIndex((a) => a.hasAttribute("data-selected"));
    // Two sections start at entries 0 (records) and 2 (screens). Wherever the selection stands, Tab moves it to
    // the other section's first entry, and Shift+Tab brings it back.
    const start = Math.max(0, selected());
    const other = start >= 2 ? 0 : 2;
    fireEvent.keyDown(box, { key: "Tab" });
    await waitFor(() => expect(selected()).toBe(other));
    fireEvent.keyDown(box, { key: "Tab", shiftKey: true });
    await waitFor(() => expect(selected()).toBe(other === 0 ? 2 : 0));
  });
});

describe("the palette before anything is typed, and with a short query", () => {
  afterEach(() => setSearchedResources([]));

  const openPaletteFor = async (placeholder: string) => {
    fireEvent.click(
      within(screen.getByRole("complementary", { name: "Shop" })).getByRole("button", {
        name: "Search",
      }),
    );
    return screen.findByPlaceholderText(placeholder);
  };
  const sections = () =>
    Array.from(document.querySelectorAll(".mantine-Spotlight-actionsGroup")).map((g) =>
      (g as HTMLElement).style.getPropertyValue("--spotlight-label").replace(/'/g, ""),
    );
  const labelsIn = () =>
    Array.from(document.querySelectorAll("[data-palette-action]")).map((a) =>
      a.textContent?.trim(),
    );

  it("offers what was opened last and the main resources' 'New …', not every screen A to Z", async () => {
    setSearchedResources(["widget"]);
    await renderAt(paths.list("shop", "widget"));
    await openPaletteFor("Search screens and records…");
    await waitFor(() => expect(sections()).toEqual(["Recently opened", "Quick actions"]));
    const all = labelsIn().join("|");
    // The screen just visited, and a way to make a widget; the other screens are not listed.
    expect(all).toContain("Widgets");
    expect(all).toContain("New widget");
    expect(all).not.toContain("Members");
  });

  it("lists every screen once something is typed", async () => {
    setSearchedResources(["widget"]);
    await renderAt(paths.list("shop", "widget"));
    const box = await openPaletteFor("Search screens and records…");
    await waitFor(() => expect(sections()).toContain("Recently opened"));
    fireEvent.change(box, { target: { value: "ord" } });
    await waitFor(() => expect(sections()).toEqual(["Screens"]));
    expect(labelsIn().join("|")).toContain("Orders");
  });

  it("falls back to the screens for a person with nothing recent and no quick actions", async () => {
    await renderAt(paths.list("shop", "widget"));
    // Clear what the visit noted, as a first run would have it.
    useRecents.getState().reset();
    await openPaletteFor("Search screens…");
    await waitFor(() => expect(sections()).toEqual(["Screens"]));
  });

  it("offers a 'New …' only to one who may write the resource", async () => {
    setSearchedResources(["widget"]);
    const d = getResource("widget") as AnyResourceDescriptor;
    const before = d.permissions;
    d.permissions = { read: "widget:read", write: "widget:write" };
    onTestFinished(() => {
      d.permissions = before;
    });
    await renderAt(paths.list("shop", "widget"));
    await openPaletteFor("Search screens and records…");
    await waitFor(() => expect(sections()).toContain("Recently opened"));
    expect(sections()).not.toContain("Quick actions");
  });

  it("names the quick actions a product chooses, apart from the resources it searches", async () => {
    setSearchedResources([]);
    setQuickCreates(["order"]);
    await renderAt(paths.list("shop", "widget"));
    await openPaletteFor("Search screens…");
    await waitFor(() => expect(sections()).toContain("Quick actions"));
    expect(labelsIn().join("|")).toContain("New order");
    expect(labelsIn().join("|")).not.toContain("New widget");
  });

  const answerWidgets = () => {
    const d = getResource("widget") as AnyResourceDescriptor;
    const original = d.repository;
    const findAll = vi.fn().mockResolvedValue({
      ...page,
      data: [{ id: "w-1", name: "Widget one" }],
      total: 1,
    });
    d.repository = (() => ({ ...original(), findAll })) as typeof d.repository;
    onTestFinished(() => {
      d.repository = original;
    });
  };

  it("keeps records first by default, even for a short query", async () => {
    setSearchedResources(["widget"]);
    answerWidgets();
    await renderAt(paths.list("shop", "widget"));
    const box = await openPaletteFor("Search screens and records…");
    fireEvent.change(box, { target: { value: "wi" } });
    await waitFor(() => expect(sections()).toEqual(["Widgets", "Screens"]), { timeout: 3000 });
  });

  it("lists the screens first for a query shorter than the product asks, then the records ahead of them", async () => {
    setSearchedResources(["widget"], { screensFirstBelow: 4 });
    answerWidgets();
    await renderAt(paths.list("shop", "widget"));
    const box = await openPaletteFor("Search screens and records…");
    fireEvent.change(box, { target: { value: "wid" } });
    await waitFor(() => expect(sections()).toEqual(["Screens", "Widgets"]), { timeout: 3000 });
    fireEvent.change(box, { target: { value: "widg" } });
    await waitFor(() => expect(sections()).toEqual(["Widgets", "Screens"]), { timeout: 3000 });
  });
});

describe("paletteFilter", () => {
  const screenAction = { id: "orders", label: "Orders", keywords: ["order"] };
  const records = { group: "Widgets", actions: [{ id: "record:widget:1", label: "SKU-77" }] };

  it("matches screens by name and keeps the records the server matched", () => {
    expect(paletteFilter("ord", [records, screenAction])).toEqual([records, screenAction]);
    expect(paletteFilter("sku", [records, screenAction])).toEqual([records]);
  });

  it("shows only screens before anything is typed", () => {
    expect(paletteFilter("", [records, screenAction])).toEqual([screenAction]);
  });
});

describe("pinned screens and the row menu", () => {
  const side = () => screen.getByRole("complementary", { name: "Shop" });

  it("pins a screen to the top of the sidebar from its menu, and unpins it there", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(within(side()).queryByRole("region", { name: "Pinned" })).toBeNull();
    // One control a row, not a pin beside the menu: pinning lives in the menu.
    expect(within(side()).queryByRole("button", { name: "Pin Orders" })).toBeNull();
    fireEvent.click(within(side()).getByRole("button", { name: "Orders: more" }));
    fireEvent.click(await screen.findByText("Pin to top"));
    const pinned = await within(side()).findByRole("region", { name: "Pinned" });
    expect(
      within(pinned)
        .getByRole("link", { name: /Orders/ })
        .getAttribute("href"),
    ).toBe(paths.item("shop", { key: "order" }));
    fireEvent.click(within(pinned).getByRole("button", { name: "Orders: more" }));
    fireEvent.click(await screen.findByText("Unpin"));
    await waitFor(() =>
      expect(within(side()).queryByRole("region", { name: "Pinned" })).toBeNull(),
    );
    expect(usePins.getState().pins).toEqual([]);
  });

  it("offers pin, open in a new tab and copy link, with the screen's full address", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await renderAt(paths.list("shop", "widget"));
    const more = () => within(side()).getByRole("button", { name: "Widgets: more" });

    fireEvent.click(more());
    fireEvent.click(await screen.findByText("Pin to top"));
    await waitFor(() =>
      expect(usePins.getState().pins).toEqual([{ appId: "shop", key: "widget" }]),
    );

    fireEvent.click(within(side()).getAllByRole("button", { name: "Widgets: more" })[0]);
    fireEvent.click(await screen.findByText("Open in new tab"));
    expect(open).toHaveBeenCalledWith(paths.list("shop", "widget"), "_blank", "noopener");

    fireEvent.click(within(side()).getAllByRole("button", { name: "Widgets: more" })[0]);
    fireEvent.click(await screen.findByText("Copy link"));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}${paths.list("shop", "widget")}`,
    );
    open.mockRestore();
  });
});

describe("the record panel", () => {
  // A wide window, where the panel stands beside the screen and its tabs follow the person across screens.
  let narrowAgain: () => void = () => {};
  beforeEach(() => {
    narrowAgain = wideWindow();
  });
  afterEach(() => narrowAgain());

  it("shows the open records as tabs, folds away, and comes back from its toggle", async () => {
    usePanel.getState().open("widget", "w-1");
    await renderAt(paths.list("shop", "widget"));
    const panel = await screen.findByRole("tablist", { name: "Open records" });
    const tab = within(panel).getByRole("tab");
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(tab.textContent).toMatch(/^Widget · w-1/);
    fireEvent.click(screen.getByRole("button", { name: "Hide panel" }));
    await waitFor(() => expect(usePanel.getState().collapsed).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: "Show open records (1)" }));
    await waitFor(() => expect(usePanel.getState().collapsed).toBe(false));
  });

  it("closes a tab from its cross", async () => {
    usePanel.getState().open("widget", "w-1");
    usePanel.getState().open("widget", "w-2");
    await renderAt(paths.list("shop", "widget"));
    const panel = await screen.findByRole("tablist", { name: "Open records" });
    expect(within(panel).getAllByRole("tab")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /^Close Widget · w-2/ }));
    await waitFor(() => expect(usePanel.getState().tabs.map((t) => t.id)).toEqual(["w-1"]));
  });
});

describe("the phone bar", () => {
  const bar = () =>
    screen.getByRole("button", { name: "Open sidebar" }).parentElement as HTMLElement;

  it("names the workspace and the app open, beside the drawer button and the search", async () => {
    useBrand.setState({ name: "Toko Maju", subtitle: "Tools" });
    await renderAt(paths.list("shop", "widget"));
    expect(within(bar()).getByText("Toko Maju")).toBeTruthy();
    expect(within(bar()).getByText("Shop")).toBeTruthy();
    expect(within(bar()).getByRole("button", { name: "Search" })).toBeTruthy();
    useBrand.setState({ subtitle: "" });
  });

  it("holds the inbox bell, so what is unread is in sight with the drawer shut", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(within(bar()).getByRole("button", { name: "Inbox" })).toBeTruthy();
  });

  it("names the home entry on the home screen", async () => {
    setHomeEntry({ label: "Dashboard" });
    await renderAt("/");
    expect(within(bar()).getByText("Dashboard")).toBeTruthy();
    setHomeEntry({ label: "Home" });
  });
});

describe("the phone's drawer", () => {
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }));
    // Not just any dialog: the search palette is one of the page too.
    await waitFor(() => expect(document.querySelector(".mantine-Drawer-content")).toBeTruthy());
    return document.querySelector(".mantine-Drawer-content") as HTMLElement;
  };

  it("is one column on the home screen: the sidebar lists the apps, with no rail beside it", async () => {
    await renderAt("/");
    const drawer = await open();
    expect(drawer.querySelector("nav[data-labelled]")).toBeNull();
    expect(drawer.querySelectorAll("aside")).toHaveLength(1);
    // The person's menu is still in the drawer, at its foot.
    expect(drawer.querySelector("[class*=drawerFoot] button")).toBeTruthy();
  });

  it("names each app once", async () => {
    await renderAt("/");
    const drawer = await open();
    for (const name of ["Shop", "Sales", "Setup"]) {
      expect(within(drawer).getAllByRole("link", { name })).toHaveLength(1);
      // The name is drawn beside the icon, not only held as a label.
      expect(within(drawer).getAllByText(name)).toHaveLength(1);
    }
    // An app the caller cannot read stays out.
    expect(within(drawer).queryByText("People")).toBeNull();
  });

  it("heads the runs with the names the product gives their groups", async () => {
    setAppGroupNames({ sell: "Selling" });
    await renderAt("/");
    const drawer = await open();
    expect(within(drawer).getByText("Selling")).toBeTruthy();
    setAppGroupNames({});
  });

  it("keeps the chosen app's screens in the sidebar beside the labelled rail", async () => {
    await renderAt(paths.list("shop", "widget"));
    const drawer = await open();
    expect(within(drawer).getByRole("link", { name: "Widgets" })).toBeTruthy();
    expect(
      within(drawer).getByText("Sales", { selector: ".railName, [class*='railName']" }),
    ).toBeTruthy();
  });
});

describe("the phone's drawer on a narrow screen", () => {
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }));
    await waitFor(() => expect(document.querySelector(".mantine-Drawer-content")).toBeTruthy());
    return document.querySelector(".mantine-Drawer-content") as HTMLElement;
  };

  it("is as wide as the screen less a gutter, never past a comfortable width", async () => {
    await renderAt("/");
    const drawer = await open();
    // Mantine hands the size to its sheet as a custom property; a fixed number would overrun a 375px phone.
    const size = drawer.closest(".mantine-Drawer-root")?.getAttribute("style") ?? "";
    expect(size).toContain("--drawer-size");
    expect(size).toMatch(/min\(calc\(100vw - 24px\), 360px\)/);
  });

  it("lets the rail grow to its longest name up to a share of the drawer, and the sidebar shrink", () => {
    const css = sheet("components/shell/shell.module.css");
    const rail = block(css, ".rail[data-labelled]");
    expect(rail).toMatch(/width:\s*max-content/);
    expect(rail).toMatch(/max-width:\s*\d+%/);
    // The sidebar beside it may go below its content, so the workspace's name can end in an ellipsis.
    expect(block(css, ".drawerBody .sidebar")).toMatch(/min-width:\s*0/);
    // A rail name wraps to a second line, then ends in an ellipsis, instead of being cut at the first.
    const name = block(css, ".railName");
    expect(name).toMatch(/-webkit-line-clamp:\s*2/);
    expect(name).not.toMatch(/white-space:\s*nowrap/);
    expect(block(css, ".railBtnNamed")).toMatch(/height:\s*auto/);
  });

  const hoverTile = async (scope: HTMLElement) => {
    const tile = within(scope).getAllByRole("link", { name: "Home" })[0];
    fireEvent.mouseEnter(tile);
    fireEvent.mouseOver(tile);
    // Longer than the tooltip's own open delay.
    await new Promise((r) => setTimeout(r, 450));
  };
  const tooltips = () => document.querySelectorAll('[role="tooltip"]');

  it("shows the logo's name as a tooltip on the desktop rail where a pointer hovers (control)", async () => {
    await renderAt("/");
    await hoverTile(rail());
    expect(tooltips().length).toBeGreaterThan(0);
  });

  it("shows no tooltip on the logo when the drawer opens, nor for any rail name written beside its icon", async () => {
    await renderAt("/");
    const drawer = await open();
    await hoverTile(drawer);
    expect(tooltips()).toHaveLength(0);
  });

  it("shows no tooltip where nothing hovers (a phone)", async () => {
    const before = window.matchMedia;
    window.matchMedia = (q: string) =>
      ({
        matches: q === TOUCH_QUERY,
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        onchange: null,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList;
    onTestFinished(() => {
      window.matchMedia = before;
    });
    await renderAt("/");
    await hoverTile(rail());
    expect(tooltips()).toHaveLength(0);
  });
});

describe("the product's tile", () => {
  afterEach(() => setProductMark({ label: "Home" }));

  it("leads home with a house while the product gives no mark", async () => {
    await renderAt(paths.list("shop", "widget"));
    const first = within(rail()).getAllByRole("link")[0];
    expect(first.getAttribute("href")).toBe("/");
    expect(first.getAttribute("aria-label")).toBe("Home");
    expect(first.querySelector("img")).toBeNull();
  });

  it("shows the product's logo and still leads home", async () => {
    setProductMark({ label: "Acme home", src: "/acme.png" });
    await renderAt(paths.list("shop", "widget"));
    const tile = within(rail()).getAllByRole("link")[0];
    expect(tile.getAttribute("aria-label")).toBe("Acme home");
    expect(tile.getAttribute("href")).toBe("/");
    expect(tile.querySelector("img")?.getAttribute("src")).toBe("/acme.png");
  });

  it("swaps to the product's dark image when the look is dark, and back when it is light", async () => {
    setProductMark({ label: "Acme home", src: "/acme.png", darkSrc: "/acme-dark.png" });
    await renderAt(paths.list("shop", "widget"));
    const image = () => within(rail()).getAllByRole("link")[0].querySelector("img");
    expect(image()?.getAttribute("src")).toBe("/acme.png");
    act(() => chooseAppearance("dark"));
    await waitFor(() => expect(image()?.getAttribute("src")).toBe("/acme-dark.png"));
    act(() => chooseAppearance("light"));
    await waitFor(() => expect(image()?.getAttribute("src")).toBe("/acme.png"));
  });

  it("keeps the one image in the dark look when the product gives no dark one", async () => {
    setProductMark({ label: "Acme home", src: "/acme.png" });
    chooseAppearance("dark");
    await renderAt(paths.list("shop", "widget"));
    expect(within(rail()).getAllByRole("link")[0].querySelector("img")?.getAttribute("src")).toBe(
      "/acme.png",
    );
  });
});

describe("the workspace's one menu", () => {
  it("holds the switcher entries, a line, then the workspace's actions, leaving out one whose condition fails", async () => {
    setSwitcherMenu([{ key: "this", label: "Toko Maju", checked: true, to: "/" }]);
    setWorkspaceMenu([
      { key: "settings", label: "Store settings", to: "/shop/widget", icon: IconSettings },
      {
        key: "switch",
        label: "Switch store",
        href: "https://example.test/stores",
        when: () => false,
      },
    ]);
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    await waitFor(() => expect(menuItems()).toContain("Store settings"));
    expect(menuItems()).toEqual(["Toko Maju", "Store settings"]);
    expect(document.querySelectorAll(".mantine-Menu-divider").length).toBe(1);
  });

  it("opens an entry's screen with the search it names, so a menu item can open a dialog or a tab", async () => {
    setWorkspaceMenu([
      { key: "invite", label: "Invite", to: "/shop/widget", search: { invite: 1, tab: "people" } },
    ]);
    const router = await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Invite" }));
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ invite: 1, tab: "people" }),
    );
  });

  it("opens with only workspace entries, without a stray line on top", async () => {
    setWorkspaceMenu([{ key: "settings", label: "Store settings", to: "/shop/widget" }]);
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    await waitFor(() => expect(menuItems()).toEqual(["Store settings"]));
    expect(document.querySelectorAll(".mantine-Menu-divider").length).toBe(0);
  });
});

describe("the person's menu", () => {
  it("offers their own account and Log out when the product gives it nothing", async () => {
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Log out"));
    expect(menuItems()).toEqual(["My account", "Language", "Appearance", "Log out"]);
  });

  it("names the person, lists the product's entries in place of the default, and ends with Log out", async () => {
    setUserMenu([
      { key: "settings", label: "Settings", to: "/shop/widget" },
      { key: "d1", divider: true },
      { key: "changelog", label: "Changelog", soon: true },
    ]);
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Log out"));
    expect(screen.getByText("alex@example.test")).toBeTruthy();
    expect(menuItems()).toEqual(["Settings", "ChangelogSoon", "Language", "Appearance", "Log out"]);
    // A planned entry shows but does nothing.
    const soon = Array.from(document.querySelectorAll('[role="menuitem"]')).find((e) =>
      e.textContent?.startsWith("Changelog"),
    );
    expect(soon?.hasAttribute("disabled") || soon?.getAttribute("data-disabled") === "true").toBe(
      true,
    );

    const out = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.textContent?.trim() === "Log out",
    );
    fireEvent.click(out as Element);
    expect(logout).toHaveBeenCalled();
  });

  it("asks before logging out when the product turns the confirm on, and logs out only on yes", async () => {
    setLogoutConfirm(true);
    logout.mockClear();
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Log out"));
    const out = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.textContent?.trim() === "Log out",
    );
    fireEvent.click(out as Element);
    expect(await screen.findByText("Log out?")).toBeTruthy();
    expect(screen.getByText("You will need to sign in again to open the app.")).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
    const confirm = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Log out",
    );
    fireEvent.click(confirm as Element);
    await waitFor(() => expect(logout).toHaveBeenCalled());
  });

  it("switches the whole interface to the language the person picks, and keeps the choice in the browser", async () => {
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Language"));
    const language = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.textContent?.trim() === "Language",
    ) as Element;
    fireEvent.mouseEnter(language);
    fireEvent.click(language);
    await waitFor(() => expect(menuItems()).toContain("Bahasa Indonesia"));
    // Each language is named in itself, and the one in use is ticked.
    expect(menuItems()).toContain("English");
    const ticked = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.getAttribute("aria-current") === "true" || e.querySelector("svg.tabler-icon-check"),
    );
    expect(ticked?.textContent).toContain("English");

    const id = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.textContent?.trim() === "Bahasa Indonesia",
    ) as Element;
    fireEvent.click(id);

    expect(chosenLocale()).toBe("id");
    expect(localStorage.getItem("bb.locale")).toBe("id");
    expect(document.documentElement.lang).toBe("id");
    // The interface's own words follow at once: the rail is now "Aplikasi", and the person's menu reads "Keluar".
    const indonesianRail = screen.getByRole("navigation", { name: "Aplikasi" });
    fireEvent.click(within(indonesianRail).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Keluar"));
  });

  async function pickIndonesian() {
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Language"));
    const language = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (e) => e.textContent?.trim() === "Language",
    ) as Element;
    fireEvent.mouseEnter(language);
    fireEvent.click(language);
    await waitFor(() => expect(menuItems()).toContain("Bahasa Indonesia"));
    fireEvent.click(
      Array.from(document.querySelectorAll('[role="menuitem"]')).find(
        (e) => e.textContent?.trim() === "Bahasa Indonesia",
      ) as Element,
    );
  }

  it("also saves the pick on the account when the session's user carries a language, null included", async () => {
    accountLocale = null;
    await pickIndonesian();
    expect(chosenLocale()).toBe("id");
    expect(saveAccountLocale).toHaveBeenCalledWith("id");
  });

  it("keeps the pick in the browser only when the session's user carries no language", async () => {
    await pickIndonesian();
    expect(chosenLocale()).toBe("id");
    expect(saveAccountLocale).not.toHaveBeenCalled();
  });

  it("leaves the Language entry out for a product that has one fixed language", async () => {
    setLanguageChoice(false);
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Log out"));
    expect(menuItems()).toEqual(["My account", "Appearance", "Log out"]);
  });

  it("repaints the whole interface in the look the person picks, and keeps the choice in the browser", async () => {
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Appearance"));
    const entry = (name: string) =>
      Array.from(document.querySelectorAll('[role="menuitem"]')).find(
        (e) => e.textContent?.trim() === name,
      ) as Element;
    fireEvent.mouseEnter(entry("Appearance"));
    fireEvent.click(entry("Appearance"));
    await waitFor(() => expect(menuItems()).toContain("Dark"));
    // System, Light and Dark, with the one in use (Light, until a pick) ticked.
    expect(menuItems()).toEqual(expect.arrayContaining(["System", "Light", "Dark"]));
    expect(entry("Light").getAttribute("aria-current")).toBe("true");
    expect(entry("Dark").getAttribute("aria-current")).toBeNull();

    fireEvent.click(entry("Dark"));
    expect(chosenAppearance()).toBe("dark");
    expect(localStorage.getItem("bb.appearance")).toBe("dark");
    expect(document.documentElement.getAttribute("data-mantine-color-scheme")).toBe("dark");

    // Reopened, the menu ticks the pick, and reads in the interface's language.
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Appearance"));
    fireEvent.mouseEnter(entry("Appearance"));
    fireEvent.click(entry("Appearance"));
    await waitFor(() => expect(menuItems()).toContain("Light"));
    expect(entry("Dark").getAttribute("aria-current")).toBe("true");
    expect(entry("Light").getAttribute("aria-current")).toBeNull();
  });

  it("leaves the Appearance entry out for a product with a light-only design, and keeps the interface light", async () => {
    chooseAppearance("dark");
    setAppearanceChoice(false);
    await renderAt(paths.list("shop", "widget"));
    fireEvent.click(within(rail()).getByRole("button", { name: "Alex Morgan" }));
    await waitFor(() => expect(menuItems()).toContain("Log out"));
    expect(menuItems()).toEqual(["My account", "Language", "Log out"]);
    expect(document.documentElement.getAttribute("data-mantine-color-scheme")).toBe("light");
  });
});

describe("the rail's foot", () => {
  it("places an app marked for the foot after the inbox, not among the apps", async () => {
    await renderAt(paths.list("shop", "widget"));
    const links = within(rail())
      .getAllByRole("link")
      .map((a) => a.getAttribute("aria-label"));
    expect(links).toEqual(["Home", "Shop", "Sales", "Setup"]);
    const inbox = within(rail()).getByRole("button", { name: "Inbox" });
    const setup = within(rail()).getByRole("link", { name: "Setup" });
    // The foot app follows the inbox in the document, so it sits below it.
    expect(inbox.compareDocumentPosition(setup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("visibleEntries", () => {
  it("drops entries whose condition fails and never leaves a stray divider", () => {
    const out = visibleEntries([
      { key: "d0", divider: true },
      { key: "a", label: "A" },
      { key: "d1", divider: true },
      { key: "hidden", label: "Hidden", when: () => false },
      { key: "d2", divider: true },
      { key: "b", label: "B" },
      { key: "d3", divider: true },
    ]);
    expect(out.map((e) => e.key)).toEqual(["a", "d1", "b"]);
  });

  it("drops a submenu left empty, and keeps a planned one", () => {
    const out = visibleEntries([
      { key: "sub", label: "Sub", children: [{ key: "x", label: "X", when: () => false }] },
      { key: "learn", label: "Learn more", soon: true, children: [] },
      { key: "switch", label: "Switch", children: [{ key: "y", label: "Y" }] },
    ]);
    expect(out.map((e) => e.key)).toEqual(["learn", "switch"]);
  });

  it("keeps a live submenu whose stand-in entries are all hidden", () => {
    const out = visibleEntries([
      {
        key: "switch",
        label: "Switch",
        children: [{ key: "x", label: "X", when: () => false }],
        useChildren: () => undefined,
      },
    ]);
    expect(out.map((e) => e.key)).toEqual(["switch"]);
  });
});

describe("an entry with an action", () => {
  it("runs the action when chosen, in place of a link", async () => {
    const action = vi.fn();
    setWorkspaceMenu([
      { key: "open-b", label: "Open Beta", href: "https://beta.example.test/", action },
    ]);
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    const item = await screen.findByText("Open Beta");
    fireEvent.click(item.closest("button") as Element);
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("a live submenu", () => {
  const openSwitch = async () => {
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    fireEvent.click(within(side).getByRole("button", { name: /workspace menu/ }));
    const target = await screen.findByText("Switch workspace");
    fireEvent.mouseEnter(target.closest("button") as Element);
    fireEvent.click(target.closest("button") as Element);
  };

  it("shows what its hook answers", async () => {
    setWorkspaceMenu([
      {
        key: "switch",
        label: "Switch workspace",
        children: [{ key: "stand-in", label: "Loading workspaces" }],
        useChildren: () => [
          { key: "a", label: "Alpha", checked: true, to: "/" },
          { key: "b", label: "Beta", href: "https://beta.example.test/" },
        ],
      },
    ]);
    await openSwitch();
    await waitFor(() => expect(menuItems()).toContain("Beta"));
    expect(menuItems()).not.toContain("Loading workspaces");
  });

  it("shows its stand-in entries until the hook answers", async () => {
    setWorkspaceMenu([
      {
        key: "switch",
        label: "Switch workspace",
        children: [{ key: "stand-in", label: "This workspace", checked: true, to: "/" }],
        useChildren: () => undefined,
      },
    ]);
    await openSwitch();
    await waitFor(() => expect(menuItems()).toContain("This workspace"));
  });
});

describe("the sidebar's groups and counts", () => {
  it("shows a live count beside an item, and nothing where the count is zero", async () => {
    setMenuCounts({ widget: () => 3, order: () => 0 });
    await renderAt(paths.list("shop", "widget"));
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).getByRole("link", { name: /^Widgets\s*3$/ })).toBeTruthy();
    // A zero is not shown: the row reads as its label alone.
    expect(within(side).getByRole("link", { name: /^Orders$/ })).toBeTruthy();
  });

  it("folds a group away from its heading, and remembers it", async () => {
    await renderAt(paths.list("shop", "widget"));
    let side = screen.getByRole("complementary", { name: "Shop" });
    const head = within(side).getByRole("button", { name: "Sales" });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(within(side).queryByRole("link", { name: "Orders" })).toBeNull();
    // The other group is untouched.
    expect(within(side).getByRole("link", { name: "Widgets" })).toBeTruthy();

    cleanup();
    await renderAt(paths.list("shop", "widget"));
    side = screen.getByRole("complementary", { name: "Shop" });
    expect(within(side).getByRole("button", { name: "Sales" }).getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(within(side).queryByRole("link", { name: "Orders" })).toBeNull();
  });
});

describe("the sidebar's width", () => {
  const handle = () => screen.getByRole("separator", { name: "Resize sidebar" });
  const width = () => Number(handle().getAttribute("aria-valuenow"));

  it("moves with the keys, stays within its bounds, is kept, and returns to the default on a double-click", async () => {
    await renderAt(paths.list("shop", "widget"));
    expect(width()).toBe(SIDEBAR_WIDTH.initial);

    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(width()).toBe(SIDEBAR_WIDTH.initial + 16);
    const side = screen.getByRole("complementary", { name: "Shop" });
    expect(side.style.width).toBe(`${SIDEBAR_WIDTH.initial + 16}px`);
    expect(localStorage.getItem("bb.sidebar.width")).toBe(String(SIDEBAR_WIDTH.initial + 16));

    fireEvent.keyDown(handle(), { key: "End" });
    expect(width()).toBe(SIDEBAR_WIDTH.max);
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(width()).toBe(SIDEBAR_WIDTH.max);
    fireEvent.keyDown(handle(), { key: "Home" });
    expect(width()).toBe(SIDEBAR_WIDTH.min);

    cleanup();
    await renderAt(paths.list("shop", "widget"));
    expect(width()).toBe(SIDEBAR_WIDTH.min);
    fireEvent.doubleClick(handle());
    expect(width()).toBe(SIDEBAR_WIDTH.initial);
  });
});

describe("railRuns", () => {
  it("groups consecutive apps of one function, in menu order", () => {
    const app = (id: string, railGroup?: string) => ({ id, name: id, sections: [], railGroup });
    const runs = railRuns([
      app("catalog", "sell"),
      app("orders", "sell"),
      app("customers", "people"),
      app("affiliate", "people"),
      app("content", "site"),
      app("misc"),
    ]);
    expect(runs.map((r) => r.map((a) => a.id))).toEqual([
      ["catalog", "orders"],
      ["customers", "affiliate"],
      ["content"],
      ["misc"],
    ]);
  });
});

describe("initialsOf", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initialsOf("Alex Morgan")).toBe("AM");
    expect(initialsOf("  budi  ")).toBe("B");
    expect(initialsOf("Ana Maria Lopez")).toBe("AL");
    expect(initialsOf(undefined)).toBe("?");
  });
});
