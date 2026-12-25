import { MantineProvider } from "@mantine/core";
import { IconHome, IconMessage, IconPackage, IconReceipt } from "@tabler/icons-react";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { MasterDetail } from "@/components/inbox/MasterDetail";
import { SaveBar } from "@/components/save/SaveBar";
import { SaveScope, useSaveSection } from "@/components/save/SaveScope";
import { setMenuCounts } from "@/shell/counts";
import { activeTab, setTabBar, type TabBarItem, useTabBarHolds } from "@/shell/tabBar";
import { raisesKeyboard, TabBar } from "./TabBar";

const ITEMS: TabBarItem[] = [
  { key: "home", label: "Home", icon: IconHome, to: "/" },
  { key: "order", label: "Orders", icon: IconReceipt, to: "/sales/order", match: ["/sales"] },
  { key: "chat", label: "Chat", icon: IconMessage, to: "/people/chat" },
  { key: "item", label: "Items", icon: IconPackage, to: "/stock/item" },
];

let width = 375;

/** A window `width` pixels wide, as far as the media queries the bar reads can tell. */
function windowOf(px: number) {
  width = px;
  window.matchMedia = (q: string) => {
    const max = q.match(/max-width:\s*([\d.]+)px/);
    return {
      matches: max ? width <= Number(max[1]) : false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  };
}

async function show(path = "/", extra?: React.ReactNode, onMore = vi.fn()) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <>
          {extra}
          <input aria-label="Search" />
          <TabBar onMore={onMore} />
        </>
      ),
    }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
  await screen.findByLabelText("Search");
  return { onMore };
}

const bar = () => document.querySelector("[data-tab-bar]");

beforeEach(() => {
  setTabBar(ITEMS);
  setMenuCounts({ order: () => 3, chat: () => 0 });
  useTabBarHolds.setState({ holds: {} });
  windowOf(375);
});
afterEach(() => {
  cleanup();
  setCallerGrants(null);
  setMenuCounts({});
  setTabBar([]);
});

describe("the phone tab bar", () => {
  it("shows the product's tabs and More on a phone, under 640px", async () => {
    await show();
    expect(bar()).toBeTruthy();
    const links = screen.getAllByRole("link").map((a) => a.textContent);
    expect(links).toEqual(["Home", "3Orders", "Chat", "Items"]);
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
    expect(document.documentElement.style.getPropertyValue("--bb-tab-bar")).not.toBe("");
  });

  it("is not drawn at 640px and wider", async () => {
    windowOf(640);
    await show();
    expect(bar()).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--bb-tab-bar")).toBe("");
  });

  it("is not drawn when the product names no tabs", async () => {
    setTabBar([]);
    await show();
    expect(bar()).toBeNull();
  });

  it("counts only what waits: a count of 0 shows nothing", async () => {
    await show();
    const counts = [...document.querySelectorAll("[data-tab-count]")].map((c) => c.textContent);
    expect(counts).toEqual(["3"]);
  });

  it("marks the tab the screen belongs to, by the longest match", async () => {
    await show("/sales/order/42");
    expect(screen.getByRole("link", { name: /Orders/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
    expect(activeTab(ITEMS, "/")?.key).toBe("home");
    expect(activeTab(ITEMS, "/settings")).toBeUndefined();
  });

  it("leaves out a tab whose permission the caller lacks, and never asks its count", async () => {
    const chatCount = vi.fn(() => 2);
    setMenuCounts({ order: () => 3, chat: chatCount });
    setTabBar(ITEMS.map((i) => (i.key === "chat" ? { ...i, permission: "conversation:read" } : i)));
    setCallerGrants({ roles: ["staff"], permissions: new Set(["order:read"]) });
    await show();
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Home",
      "3Orders",
      "Items",
    ]);
    expect(chatCount).not.toHaveBeenCalled();
    cleanup();
    setCallerGrants({ roles: ["staff"], permissions: new Set(["conversation:read"]) });
    await show();
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toContain("2Chat");
  });

  it("leaves out a tab whose module the store does not run, and keeps it when the session names none", async () => {
    setTabBar(ITEMS.map((i) => (i.key === "chat" ? { ...i, module: "engagement" } : i)));
    setCallerGrants({ roles: ["staff"], contexts: ["commerce"] });
    await show();
    expect(screen.queryByRole("link", { name: "Chat" })).toBeNull();
    cleanup();
    setCallerGrants({ roles: ["staff"] });
    await show();
    expect(screen.getByRole("link", { name: "Chat" })).toBeTruthy();
  });

  it("leaves out a tab whose own condition answers false, read each time the bar is drawn", async () => {
    let allowed = false;
    setTabBar(ITEMS.map((i) => (i.key === "chat" ? { ...i, when: () => allowed } : i)));
    await show();
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Home",
      "3Orders",
      "Items",
    ]);
    cleanup();
    allowed = true;
    await show();
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toContain("Chat");
  });

  it("draws a tab with onPress as a button that acts instead of leading to a page, and never marks it", async () => {
    const press = vi.fn();
    setTabBar([
      ...ITEMS.slice(0, 2),
      { key: "find", label: "Find", icon: IconHome, onPress: press },
    ]);
    await show("/sales/order/42");
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "3Orders"]);
    const find = screen.getByRole("button", { name: "Find" });
    expect(find.getAttribute("data-active")).toBeNull();
    fireEvent.click(find);
    expect(press).toHaveBeenCalledTimes(1);
    expect(
      activeTab([{ key: "find", label: "Find", icon: IconHome, onPress: press }], "/"),
    ).toBeUndefined();
  });

  it("draws no bar when every tab is hidden", async () => {
    setTabBar(ITEMS.map((i) => ({ ...i, permission: "nothing:read" })));
    setCallerGrants({ roles: ["staff"], permissions: new Set() });
    await show();
    expect(bar()).toBeNull();
  });

  it("opens the drawer from More", async () => {
    const { onMore } = await show();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("steps aside while the person types, and comes back after", async () => {
    await show();
    const search = screen.getByLabelText("Search");
    await act(async () => {
      search.focus();
    });
    expect(bar()).toBeNull();
    await act(async () => {
      search.blur();
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(bar()).toBeTruthy();
  });

  it("stays away until a press that left a field has given its click, so the pressed button does not move", async () => {
    await show();
    const search = screen.getByLabelText("Search");
    await act(async () => {
      search.focus();
    });
    expect(bar()).toBeNull();
    // A form's button below the field: the press moves focus onto it before the press ends.
    const button = document.createElement("button");
    button.textContent = "Continue";
    document.body.appendChild(button);
    try {
      await act(async () => {
        fireEvent.pointerDown(button);
        fireEvent.mouseDown(button);
        button.focus();
        await new Promise((r) => setTimeout(r, 20));
      });
      // The press is still on its way: the page keeps its place.
      expect(bar()).toBeNull();
      await act(async () => {
        fireEvent.click(button);
        await new Promise((r) => setTimeout(r, 5));
      });
      expect(bar()).toBeTruthy();
    } finally {
      button.remove();
    }
  });

  it("stays hidden while an item fills a phone's screen, such as an open conversation", async () => {
    // The frame measures 375px: a phone, one pane at a time.
    const real = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ width: 375, height: 600, top: 0, left: 0, right: 375, bottom: 600 }) as DOMRect;
    try {
      await show(
        "/",
        <div style={{ width: 375 }}>
          <MasterDetail list={<p>Chats</p>} detail={<p>Thread</p>} />
        </div>,
      );
      await screen.findByText("Thread");
      expect(bar()).toBeNull();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = real;
    }
  });

  it("stays away while a pinned save bar shows, so the bar never jumps when a field is left", async () => {
    function Dirty() {
      useSaveSection({ id: "x", isDirty: true, save: () => {} });
      return null;
    }
    await show(
      "/",
      <SaveScope>
        <Dirty />
        <SaveBar />
      </SaveScope>,
    );
    expect(bar()).toBeNull();
    const search = screen.getByLabelText("Search");
    await act(async () => {
      search.focus();
    });
    await act(async () => {
      search.blur();
      await new Promise((r) => setTimeout(r, 5));
    });
    // Out of the field, and the bar is still away: nothing comes back under the thumb.
    expect(bar()).toBeNull();
  });

  it("knows which fields raise a keyboard", () => {
    const text = document.createElement("input");
    const box = document.createElement("input");
    box.type = "checkbox";
    const area = document.createElement("textarea");
    const div = document.createElement("div");
    expect(raisesKeyboard(text)).toBe(true);
    expect(raisesKeyboard(area)).toBe(true);
    expect(raisesKeyboard(box)).toBe(false);
    expect(raisesKeyboard(div)).toBe(false);
    expect(raisesKeyboard(null)).toBe(false);
  });
});
