import { MantineProvider } from "@mantine/core";
import { IconHome, IconPackage } from "@tabler/icons-react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { openPalette, SearchPalette } from "@/components/nav/GlobalSearch";
import { queryClient } from "@/lib/query/queryClient";
import { type MenuDefinition, resetMenu, setMenu } from "@/menu";
import { LAYOUT_PRESETS, layoutPreset, resetLayout, setLayout } from "@/shell/layout";
import { setTabBar } from "@/shell/tabBar";
import { frameOf } from "../AppLayout";
import { theme } from "../theme/theme";
import { AppSidebar } from "./AppSidebar";
import { TabBar } from "./TabBar";

// A caller who may open everything except what asks for `audit:read`.
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((p) => p !== "audit:read"),
);

configure({ asyncUtilTimeout: 4000 });

/** Screens the caller lacks: the menu reads this each time it is drawn. */
const lockedKeys = new Set<string>();
const lockedIf = (key: string) => () => lockedKeys.has(key);

/** A neutral menu: two open apps, one whose every screen is locked, one at the foot. */
const MENU: MenuDefinition = {
  apps: [
    {
      id: "work",
      name: "Work",
      icon: IconPackage,
      sections: [
        {
          label: "Tickets",
          items: [
            { key: "ticket", label: "Tickets", to: "/work/ticket" },
            { key: "note", label: "Notes", to: "/work/note", locked: lockedIf("note") },
          ],
        },
        { label: "Planning", items: [{ key: "goal", label: "Goals", to: "/work/goal" }] },
      ],
    },
    {
      id: "org",
      name: "Org",
      sections: [
        {
          label: "Org",
          items: [
            { key: "team", label: "Teams", to: "/org/team" },
            { key: "audit", label: "Audit", to: "/org/audit", locked: () => true },
          ],
        },
      ],
    },
    {
      id: "vault",
      name: "Vault",
      sections: [
        {
          label: "Vault",
          items: [
            { key: "secret", label: "Secrets", to: "/vault/secret", locked: () => true },
            { key: "key", label: "Keys", to: "/vault/key", locked: () => true },
          ],
        },
      ],
    },
    {
      id: "system",
      name: "System",
      rail: "foot",
      sections: [{ label: "System", items: [{ key: "worker", label: "Workers", to: "/sys/w" }] }],
    },
  ],
};

async function show(path: string, node: ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <>{node}</> }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider theme={theme}>
        <RouterProvider router={router} />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  setMenu(MENU);
});

afterEach(() => {
  cleanup();
  resetMenu();
  resetLayout();
  setTabBar([]);
  setCallerGrants(null);
  lockedKeys.clear();
});

describe("the rail-full layout preset", () => {
  it("is offered beside the others and chosen through setLayout, the rail frame staying the default", () => {
    expect(LAYOUT_PRESETS).toEqual(["rail", "rail-full", "sidebar-header"]);
    expect(layoutPreset()).toBe("rail");
    setLayout("rail-full");
    expect(layoutPreset()).toBe("rail-full");
  });

  it("draws a frame of its own, with the rail and a sidebar that lists every app at once", async () => {
    const Frame = frameOf("rail-full");
    expect(Frame).not.toBe(frameOf("rail"));
    await show("/work/ticket", <Frame />);
    const side = screen.getByRole("complementary", { name: "Navigation" });
    for (const name of ["Work", "Org", "Vault", "System"]) {
      expect(within(side).getByRole("heading", { name }), name).toBeTruthy();
    }
    // The rail stays beside it, naming each app.
    const rail = screen.getByRole("navigation", { name: "Apps" });
    expect(within(rail).getByRole("link", { name: "Work" })).toBeTruthy();
  });

  it("leaves the default frame listing only the open app's screens", async () => {
    const Frame = frameOf("rail");
    await show("/work/ticket", <Frame />);
    const side = screen.getByRole("complementary", { name: "Work" });
    expect(within(side).queryByRole("link", { name: "Teams" })).toBeNull();
  });
});

describe("the full sidebar", () => {
  it("lists every app under its own heading with its sections open, the foot apps last", async () => {
    await show("/work/ticket", <AppSidebar all />);
    const side = screen.getByRole("complementary", { name: "Navigation" });
    const headings = within(side)
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Work", "Org", "Vault", "System"]);
    for (const label of ["Tickets", "Goals", "Teams", "Secrets", "Workers"]) {
      expect(within(side).getByRole("link", { name: new RegExp(`^${label}`) }), label).toBeTruthy();
    }
    // A section's own heading is shown, except one that repeats its app's name.
    expect(within(side).getByText("Planning")).toBeTruthy();
    expect(side.querySelectorAll("[data-app] h2").length).toBe(4);
    expect(within(side).queryByText("Vault", { selector: "div" })).toBeNull();
  });

  it("marks a locked screen: muted, with a lock, a name that says so, and no row menu", async () => {
    lockedKeys.add("note");
    await show("/work/ticket", <AppSidebar all />);
    const side = screen.getByRole("complementary", { name: "Navigation" });
    const note = side.querySelector('a[href="/work/note"]') as HTMLElement;
    expect(note.getAttribute("data-locked")).toBe("true");
    expect(note.getAttribute("aria-label")).toBe("Notes (locked: you do not have access)");
    // Still a plain link to its own address, where the product says what is missing.
    expect(note.tagName).toBe("A");
    expect(within(side).queryByRole("button", { name: "Notes: more" })).toBeNull();
    // An open screen carries none of it, and has its row menu.
    const open = side.querySelector('a[href="/work/ticket"]') as HTMLElement;
    expect(open.hasAttribute("data-locked")).toBe(false);
    expect(within(side).getByRole("button", { name: "Tickets: more" })).toBeTruthy();
    expect(side.querySelectorAll("a[data-locked]").length).toBe(4);
  });

  it("marks the heading of an app whose every screen is locked", async () => {
    await show("/", <AppSidebar all />);
    const vault = document.querySelector('[data-app="vault"]') as HTMLElement;
    expect(vault.querySelector("svg.tabler-icon-lock")).toBeTruthy();
    expect(
      (document.querySelector('[data-app="org"]') as HTMLElement).querySelector(
        "h2 svg.tabler-icon-lock",
      ),
    ).toBeNull();
  });

  it("folds a group away and remembers it in this browser, every group starting open", async () => {
    await show("/", <AppSidebar all />);
    const side = screen.getByRole("complementary", { name: "Navigation" });
    expect(side.querySelector('a[href="/org/team"]')).toBeTruthy();
    fireEvent.click(within(side).getByRole("button", { name: "Collapse Org" }));
    expect(side.querySelector('a[href="/org/team"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem("bb.sidebar.groupsCollapsed") ?? "[]")).toEqual(["org"]);
    cleanup();
    // A fresh draw (a reload) reads what was kept.
    await show("/", <AppSidebar all />);
    const again = screen.getByRole("complementary", { name: "Navigation" });
    expect(again.querySelector('a[href="/org/team"]')).toBeNull();
    expect(again.querySelector('a[href="/work/ticket"]')).toBeTruthy();
    fireEvent.click(within(again).getByRole("button", { name: "Expand Org" }));
    expect(again.querySelector('a[href="/org/team"]')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("bb.sidebar.groupsCollapsed") ?? "[]")).toEqual([]);
  });
});

describe("the rail", () => {
  it("marks an app whose every screen is locked, and no other", async () => {
    const Frame = frameOf("rail");
    await show("/work/ticket", <Frame />);
    const rail = screen.getByRole("navigation", { name: "Apps" });
    const vault = within(rail).getByRole("link", {
      name: "Vault (locked: you do not have access)",
    });
    expect(vault.getAttribute("data-locked")).toBe("true");
    expect(vault.querySelector("svg.tabler-icon-lock")).toBeTruthy();
    // An app with one open screen is not marked.
    expect(within(rail).getByRole("link", { name: "Org" }).hasAttribute("data-locked")).toBe(false);
  });
});

describe("the search palette", () => {
  it("lists a locked screen too, marked as locked", async () => {
    const router = createRouter({
      routeTree: createRootRoute({ component: SearchPalette }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MantineProvider theme={theme}>
          <RouterProvider router={router} />
        </MantineProvider>
      </QueryClientProvider>,
    );
    act(() => openPalette());
    await waitFor(() =>
      expect(document.querySelectorAll("[data-palette-action]").length).toBeGreaterThan(0),
    );
    const options = Array.from(document.querySelectorAll("[data-palette-action]"));
    const audit = options.find((o) => o.getAttribute("aria-label")?.startsWith("Audit"));
    expect(audit?.getAttribute("aria-label")).toBe("Audit (locked: you do not have access)");
    expect(audit?.getAttribute("data-locked")).toBe("true");
    const teams = options.find((o) => o.textContent?.startsWith("Teams"));
    expect(teams).toBeTruthy();
    expect(teams?.hasAttribute("data-locked")).toBe(false);
  });
});

describe("the phone's tab bar", () => {
  it("keeps a locked tab, marked with a lock and leading where it always did", async () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes("max-width: 639"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    setTabBar([
      { key: "home", label: "Home", icon: IconHome, to: "/" },
      {
        key: "note",
        label: "Notes",
        icon: IconPackage,
        to: "/work/note",
        locked: lockedIf("note"),
      },
    ]);
    lockedKeys.add("note");
    await show("/", <TabBar onMore={() => {}} />);
    const bar = screen.getByRole("navigation", { name: "Main screens" });
    const note = within(bar).getByRole("link", { name: "Notes (locked: you do not have access)" });
    expect(note.getAttribute("href")).toBe("/work/note");
    expect(note.getAttribute("data-locked")).toBe("true");
    expect(note.querySelector("svg.tabler-icon-lock")).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Home" }).hasAttribute("data-locked")).toBe(false);
  });
});
