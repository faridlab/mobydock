import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { useBrand } from "@/lib/brand";
import { queryClient } from "@/lib/query/queryClient";
import { type MenuDefinition, resetMenu, setMenu } from "@/menu";
import { setShellBanner } from "@/shell/banner";
import { setMenuCounts } from "@/shell/counts";
import { layoutPreset, resetLayout, setLayout } from "@/shell/layout";
import { setProductMark } from "@/shell/mark";
import { frameOf } from "../AppLayout";
import { theme } from "../theme/theme";
import { appTarget, HeaderBar, NavSidebar, SidebarHeaderShell } from "./SidebarHeaderLayout";

// A caller who may open everything except the screens that ask for `audit:read`.
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((p) => p !== "audit:read"),
);

/** A neutral menu: an app of several screens in two sections, an app of one screen, one at the foot. */
const MENU: MenuDefinition = {
  apps: [
    {
      id: "work",
      name: "Work",
      sections: [
        {
          label: "Tickets",
          items: [
            { key: "ticket", label: "Tickets" },
            { key: "ticket-note", label: "Notes" },
          ],
        },
        { label: "Planning", items: [{ key: "goal", label: "Goals" }] },
      ],
    },
    {
      id: "desk",
      name: "Desk",
      sections: [{ label: "Desk", items: [{ key: "contract", label: "Contracts" }] }],
    },
    {
      id: "org",
      name: "Org",
      sections: [
        {
          label: "Org",
          items: [
            { key: "team", label: "Teams" },
            { key: "audit", label: "Audit", to: "/org/audit", permission: "audit:read" },
          ],
        },
      ],
    },
    // Every screen of this app is closed to the caller: the app is not offered.
    {
      id: "vault",
      name: "Vault",
      sections: [
        {
          label: "Vault",
          items: [
            { key: "secret", label: "Secrets", to: "/vault/secret", permission: "audit:read" },
          ],
        },
      ],
    },
    {
      id: "system",
      name: "System",
      rail: "foot",
      sections: [{ label: "System", items: [{ key: "worker", label: "Workers" }] }],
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
  setProductMark({ label: "Acme Admin" });
  setMenu(MENU);
  setMenuCounts({ work: () => 4, desk: () => 0, ticket: () => 2 });
});

afterEach(() => {
  cleanup();
  resetMenu();
  resetLayout();
  setShellBanner(null);
  setMenuCounts({});
  setCallerGrants(null);
  setProductMark({ label: "Home" });
});

describe("the layout extension point", () => {
  it("draws the icon rail unless the product picks another preset", () => {
    expect(layoutPreset()).toBe("rail");
    setLayout("sidebar-header");
    expect(layoutPreset()).toBe("sidebar-header");
    // A name the skeleton does not know keeps the default frame.
    setLayout("nonsense" as never);
    expect(layoutPreset()).toBe("rail");
  });

  it("gives each preset its own frame, the rail's staying the default", () => {
    expect(frameOf("sidebar-header")).toBe(SidebarHeaderShell);
    expect(frameOf("rail")).not.toBe(SidebarHeaderShell);
  });
});

describe("the band over every screen", () => {
  const Band = () => <aside role="status">Finish setting up</aside>;

  it("is drawn above the screen by both frames when a product names one", async () => {
    setShellBanner(Band);
    for (const preset of ["rail", "sidebar-header"] as const) {
      const Frame = frameOf(preset);
      await show("/work/ticket", <Frame />);
      expect(screen.getByRole("status").textContent).toBe("Finish setting up");
      cleanup();
    }
  });

  it("draws nothing while no band is named, or after it is removed", async () => {
    const Frame = frameOf("sidebar-header");
    await show("/work/ticket", <Frame />);
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    setShellBanner(Band);
    setShellBanner(null);
    await show("/work/ticket", <Frame />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("the labelled sidebar", () => {
  it("names every app the caller may open, opens the current one, and leaves the others folded", async () => {
    await show("/work/ticket", <NavSidebar />);
    const nav = screen.getByRole("navigation", { name: "Navigation" });
    const names = within(nav)
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(names).toContain("Home");
    expect(screen.getByRole("link", { name: /^Work/ }).hasAttribute("data-active")).toBe(true);
    // The open app's screens, with the one in view marked.
    expect(screen.getByRole("link", { name: /^Tickets/ })?.getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("link", { name: "Notes" }).hasAttribute("aria-current")).toBe(false);
    // Another app's screens are not listed.
    expect(screen.queryByRole("link", { name: "Teams" })).toBeNull();
    // An app none of whose screens the caller may open is not offered at all.
    expect(screen.queryByRole("link", { name: /Vault/ })).toBeNull();
  });

  it("heads each section of an app that has several, and leaves a single section unheaded", async () => {
    await show("/work/goal", <NavSidebar />);
    expect(screen.getByText("Tickets", { selector: "div" })).toBeTruthy();
    expect(screen.getByText("Planning", { selector: "div" })).toBeTruthy();
    cleanup();
    await show("/org/team", <NavSidebar />);
    // The screen behind a permission the caller lacks is left out, so Org has one screen left: its row leads
    // there and lists nothing under it.
    const org = screen.getByRole("link", { name: /^Org/ });
    expect(org.getAttribute("href")).toBe("/org/team");
    expect(org.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: "Audit" })).toBeNull();
    expect(screen.queryByText("Org", { selector: "div" })).toBeNull();
  });

  it("sends an app of one screen straight to it, with nothing to unfold", async () => {
    await show("/desk/contract", <NavSidebar />);
    const desk = screen.getByRole("link", { name: /^Desk/ });
    expect(desk?.getAttribute("href")).toBe("/desk/contract");
    expect(desk?.getAttribute("aria-current")).toBe("page");
    expect(desk.hasAttribute("aria-expanded")).toBe(false);
    expect(screen.queryByRole("link", { name: "Contracts" })).toBeNull();
    expect(appTarget(MENU.apps[1], MENU.apps[1].sections[0].items)).toBe("/desk/contract");
  });

  it("shows an app's live count beside it, and nothing for zero", async () => {
    await show("/", <NavSidebar />);
    expect(screen.getByRole("link", { name: /^Work/ }).textContent).toContain("Work4");
    expect(screen.getByRole("link", { name: /^Desk/ }).textContent).toMatch(/^Desk$/);
    // Home is the screen in view.
    expect(screen.getByRole("link", { name: "Home" })?.getAttribute("aria-current")).toBe("page");
  });

  it("puts an app placed at the rail's foot at the sidebar's foot", async () => {
    await show("/", <NavSidebar />);
    const links = screen.getAllByRole("link").map((a) => a.textContent);
    expect(links[links.length - 1]).toBe("System");
  });

  it("scrolls an open foot app's screens with the apps above, so none is pushed out of view", async () => {
    await show("/", <NavSidebar />);
    const system = screen.getByRole("link", { name: /^System/ });
    const work = screen.getByRole("link", { name: /^Work/ });
    // One scroll area holds both: the foot is inside the list, not a block of its own under it.
    const scroller = work.closest("nav > div");
    expect(scroller?.contains(system)).toBe(true);
  });

  it("heads the sidebar with the product's wide logo, else its name", async () => {
    setProductMark({ label: "Acme", src: "/acme.png", wordmark: "/acme-wide.svg" });
    await show("/", <NavSidebar />);
    const brand = screen.getByRole("link", { name: "Acme" });
    expect(brand.querySelector("img")?.getAttribute("src")).toBe("/acme-wide.svg");
    cleanup();
    setProductMark({ label: "Acme" });
    await show("/", <NavSidebar />);
    expect(screen.getByRole("link", { name: "Acme" }).textContent).toContain("Acme");
  });
});

describe("the header bar", () => {
  it("holds the search, the inbox and the person with the workspace they are in", async () => {
    useBrand.setState({ name: "Northwind", subtitle: "Main office" });
    await show("/", <HeaderBar />);
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("searchbox")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inbox" })).toBeTruthy();
    const person = screen.getByRole("button", { name: "Alex Morgan" });
    expect(person.textContent).toContain("Northwind · Main office");
    // Without a way to open the menu there is no menu button.
    expect(screen.queryByRole("button", { name: "Open sidebar" })).toBeNull();
  });

  it("offers the menu button when the frame folds the sidebar into a drawer", async () => {
    await show("/", <HeaderBar onOpenNav={() => {}} />);
    expect(screen.getByRole("button", { name: "Open sidebar" })).toBeTruthy();
  });
});
