import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { resetI18n, setLocale } from "@/lib/i18n";
import * as sound from "@/lib/notificationSound";
import {
  type InboxNotification,
  type InboxNotificationPage,
  setInboxNotifications,
} from "@/shell/inboxNotifications";
import {
  type InboxFeed,
  resetInboxLabels,
  setInboxBadge,
  setInboxLabels,
  setInboxMessages,
  setInboxPanel,
} from "@/shell/menus";
import { InboxMenu } from "./InboxMenu";
import { resetInboxAnnounced } from "./useInboxNotifications";

vi.mock("@mantine/notifications", () => ({
  notifications: { show: vi.fn(), hide: vi.fn() },
}));

/** The permissions the signed-in caller lacks. */
const denied = vi.hoisted(() => new Set<string>());
/** Who is signed in; a test changes it to sign another person in on the same page. */
const signedIn = vi.hoisted(() => ({ id: "u-1" }));
vi.mock("@/auth/AuthProvider", async () => {
  const base = (await import("@/test/auth")).signedInAs((p) => !denied.has(p));
  return {
    ...base,
    useAuth: () => {
      const auth = base.useAuth();
      return { ...auth, user: { ...auth.user, id: signedIn.id } };
    },
  };
});

beforeAll(() => {
  window.scrollTo = () => {};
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
});

afterEach(() => {
  cleanup();
  denied.clear();
  resetInboxLabels();
  setInboxBadge({ style: "dot" });
  setInboxPanel(null);
  setInboxNotifications(null);
  resetInboxAnnounced();
  signedIn.id = "u-1";
  vi.clearAllMocks();
  resetI18n();
});

/** The inbox in a registry that holds no notification or message resource, opened. */
async function openInbox() {
  const router = createRouter({
    routeTree: createRootRoute({ component: InboxMenu }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByLabelText(/Inbox|Kotak masuk/));
}

describe("the inbox panel", () => {
  it("is never wider than the screen it opens on", async () => {
    const router = createRouter({
      routeTree: createRootRoute({ component: InboxMenu }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    fireEvent.click(await screen.findByLabelText("Inbox"));
    const dropdown = await waitFor(() => {
      const el = document.querySelector<HTMLElement>(".mantine-Popover-dropdown");
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    // A fixed 380px ran off a phone; the panel takes the room there is, less a margin.
    expect(dropdown.style.width).toContain("100vw");
    expect(dropdown.style.width).toContain("380px");
  });

  it("opens as a sheet over the whole screen on a phone", async () => {
    const wide = window.matchMedia;
    window.matchMedia = (q: string) =>
      ({
        matches: q.includes("max-width: 639.98px"),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        onchange: null,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList;
    try {
      const router = createRouter({
        routeTree: createRootRoute({ component: InboxMenu }),
        history: createMemoryHistory({ initialEntries: ["/"] }),
      });
      await router.load();
      render(
        <MantineProvider>
          <QueryClientProvider client={new QueryClient()}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </MantineProvider>,
      );
      fireEvent.click(await screen.findByLabelText("Inbox"));
      const sheet = await screen.findByRole("dialog", { name: "Inbox" });
      expect(sheet).toBeTruthy();
      expect(document.querySelector(".mantine-Popover-dropdown")).toBeNull();
      // Nothing to show is said with a mark, not as one grey line.
      expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    } finally {
      window.matchMedia = wide;
    }
  });
});

describe("the inbox when a tab has nothing", () => {
  it("says in a sentence what will show up in each tab", async () => {
    await openInbox();
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    expect(screen.getByText("New activity on your account shows up here.")).toBeTruthy();
    fireEvent.click(await screen.findByText("Messages"));
    expect(await screen.findByText("No messages yet.")).toBeTruthy();
    expect(screen.getByText("Conversations show up here when someone writes to you.")).toBeTruthy();
  });

  it("says it in Indonesian too", async () => {
    setLocale("id");
    await openInbox();
    expect(await screen.findByText("Aktivitas baru di akunmu akan muncul di sini.")).toBeTruthy();
  });
});

describe("naming the messages tab", () => {
  it("reads Messages until a product names it", async () => {
    await openInbox();
    expect(await screen.findByRole("tab", { name: /Messages/ })).toBeTruthy();
  });

  it("takes a product's name for the tab, and keeps the tab", async () => {
    setInboxLabels({ messages: "Chats" });
    await openInbox();
    expect(await screen.findByRole("tab", { name: /Chats/ })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Messages/ })).toBeNull();
    // The tab still opens, and its empty state is the tab's own.
    fireEvent.click(await screen.findByText("Chats"));
    expect(await screen.findByText("No messages yet.")).toBeTruthy();
  });

  it("takes one name per language, and falls back to the engine's word for a language it lacks", async () => {
    setInboxLabels({ messages: { en: "Chats" } });
    setLocale("id");
    await openInbox();
    expect(await screen.findByRole("tab", { name: /Pesan/ })).toBeTruthy();
    cleanup();
    setLocale("en");
    await openInbox();
    expect(await screen.findByRole("tab", { name: /Chats/ })).toBeTruthy();
  });
});

describe("the inbox and what the caller may read", () => {
  /** A notification resource whose list is a spy, registered for the test. */
  const withNotifications = () => {
    const findAll = vi.fn().mockResolvedValue({ data: [], total: 0 });
    registerResources([
      {
        name: "notification",
        label: { singular: "Notification", plural: "Notifications" },
        permissions: { read: "notification:read" },
        repository: () => ({ findAll }),
        schema: {},
      } as unknown as AnyResourceDescriptor,
    ]);
    return findAll;
  };

  it("reads the notifications of a caller who may read them", async () => {
    const findAll = withNotifications();
    await openInbox();
    await waitFor(() => expect(findAll).toHaveBeenCalled());
  });

  it("never asks for a list the caller may not read: the tab is empty and the service is not called", async () => {
    const findAll = withNotifications();
    denied.add("notification:read");
    await openInbox();
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    expect(findAll).not.toHaveBeenCalled();
  });
});

describe("a messages source of the product's own", () => {
  const feed = (over: Partial<InboxFeed> = {}): InboxFeed => ({
    items: [
      {
        key: "r1",
        title: "Budi",
        body: "Is the drill in stock?",
        at: new Date().toISOString(),
        unread: true,
        to: "/chat/chat?room=r1",
      },
    ],
    total: 4,
    ...over,
  });

  it("lists the source's conversations in the messages tab and leads to the screen with all of them", async () => {
    const useFeed = vi.fn(() => feed());
    setInboxLabels({ messages: "Chat" });
    setInboxMessages({ useFeed, seeAllTo: "/chat/chat", plural: "chats" });
    await openInbox();
    fireEvent.click(await screen.findByText("Chat"));
    expect(await screen.findByText("Budi")).toBeTruthy();
    expect(screen.getByText("Is the drill in stock?")).toBeTruthy();
    expect(screen.getByText("See all chats (4)")).toBeTruthy();
    expect(useFeed).toHaveBeenCalled();
  });

  it("says when the source could not be read", async () => {
    setInboxMessages({
      useFeed: () => feed({ items: [], error: new Error("down") }),
      seeAllTo: "/c",
    });
    await openInbox();
    fireEvent.click(await screen.findByText("Messages"));
    expect(await screen.findByText("The messages could not be loaded.")).toBeTruthy();
  });

  it("is never read for a person without its permission: the tab is empty", async () => {
    const useFeed = vi.fn(() => feed());
    denied.add("transaction:read");
    setInboxMessages({ useFeed, seeAllTo: "/c", permission: "transaction:read" });
    await openInbox();
    fireEvent.click(await screen.findByText("Messages"));
    expect(await screen.findByText("No messages yet.")).toBeTruthy();
    expect(useFeed).not.toHaveBeenCalled();
  });
});

describe("the bell's count", () => {
  async function drawBell() {
    const router = createRouter({
      routeTree: createRootRoute({ component: InboxMenu }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
  }

  it("is a number on the bell when the product asks for one, adding what the product counts", async () => {
    setInboxBadge({ style: "count", useExtra: () => 3 });
    await drawBell();
    const bell = await screen.findByLabelText("Inbox, 3 unread");
    expect(bell.closest("[data-inbox-count]")?.getAttribute("data-inbox-count")).toBe("3");
    expect(await screen.findByText("3")).toBeTruthy();
  });

  it("takes the product's own count of notifications when it gives one", async () => {
    setInboxBadge({ style: "count", useNotifications: () => 12, useExtra: () => 3 });
    await drawBell();
    expect(await screen.findByLabelText("Inbox, 15 unread")).toBeTruthy();
    expect(await screen.findByText("15")).toBeTruthy();
  });

  it("says nothing at zero, and is a dot by default", async () => {
    setInboxBadge({ style: "count", useExtra: () => 0 });
    await drawBell();
    expect(await screen.findByLabelText("Inbox")).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("a product's own bell panel", () => {
  it("is drawn in the popover in place of the two tabs, and can close it", async () => {
    setInboxPanel(({ onClose }) => (
      <button type="button" onClick={onClose}>
        Own panel
      </button>
    ));
    await openInbox();
    fireEvent.click(await screen.findByText("Own panel"));
    expect(screen.queryByRole("tab", { name: /Notifications/ })).toBeNull();
    await waitFor(() => expect(screen.queryByText("Own panel")).toBeNull());
  });
});

describe("a notification source of the product's own", () => {
  const row = (key: string, over: Partial<InboxNotification> = {}): InboxNotification => ({
    key,
    title: `Title ${key}`,
    body: `Body ${key}`,
    at: new Date().toISOString(),
    unread: true,
    ...over,
  });

  /** A source whose page the test can change, as the server's answer moves between reads. */
  /** A client that does not read again after a failure, so a failed read shows at once. */
  const quiet = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

  function sourceOf(first: InboxNotificationPage, over: Record<string, unknown> = {}) {
    let page = first;
    const load = vi.fn(async () => page);
    const markRead = vi.fn(async (keys?: readonly string[]) => {
      page = {
        ...page,
        items: page.items.map((i) => (!keys || keys.includes(i.key) ? { ...i, unread: false } : i)),
        unread: keys ? Math.max(0, page.unread - keys.length) : 0,
      };
    });
    setInboxNotifications({ load, markRead, pollMs: 25, ...over });
    return {
      load,
      markRead,
      set: (next: InboxNotificationPage) => {
        page = next;
      },
    };
  }

  async function draw() {
    const router = createRouter({
      routeTree: createRootRoute({ component: InboxMenu }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(
      <MantineProvider>
        <QueryClientProvider client={quiet()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    return router;
  }

  it("counts the unread on the bell with the panel closed", async () => {
    setInboxBadge({ style: "count" });
    sourceOf({ items: [row("a"), row("b", { unread: false })], unread: 7 });
    await draw();
    expect(await screen.findByLabelText("Inbox, 7 unread")).toBeTruthy();
  });

  it("lists the rows with a mark on the unread ones, and an empty state when there are none", async () => {
    sourceOf({ items: [row("a"), row("b", { unread: false })], unread: 1 });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    expect(await screen.findByText("Title a")).toBeTruthy();
    expect(screen.getByText("Body b")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "Unread", hidden: true })).toHaveLength(1);
    cleanup();
    resetInboxAnnounced();
    sourceOf({ items: [], unread: 0 });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
  });

  it("marks a row read and opens its screen when it is clicked", async () => {
    const s = sourceOf({ items: [row("a", { to: "/orders/1" })], unread: 1 });
    const router = await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    fireEvent.click(await screen.findByText("Title a"));
    await waitFor(() => expect(s.markRead).toHaveBeenCalledWith(["a"]));
    await waitFor(() => expect(router.state.location.pathname).toBe("/orders/1"));
  });

  it("finds a row's screen when it is a function, and only marks read when there is none", async () => {
    const s = sourceOf({
      items: [row("a", { to: async () => "/found/9" }), row("b")],
      unread: 2,
    });
    const router = await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    fireEvent.click(await screen.findByText("Title b"));
    await waitFor(() => expect(s.markRead).toHaveBeenCalledWith(["b"]));
    expect(router.state.location.pathname).toBe("/");
    fireEvent.click(await screen.findByText("Title a"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/found/9"));
  });

  it("marks them all read from the panel, and drops the action once none is unread", async () => {
    setInboxBadge({ style: "count" });
    const s = sourceOf({ items: [row("a"), row("b")], unread: 2 });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox, 2 unread"));
    fireEvent.click(await screen.findByText("Mark all as read"));
    await waitFor(() => expect(s.markRead).toHaveBeenCalledWith(undefined));
    await waitFor(() => expect(screen.queryByText("Mark all as read")).toBeNull());
    expect(await screen.findByLabelText("Inbox")).toBeTruthy();
  });

  it("says the action in Indonesian too", async () => {
    setLocale("id");
    sourceOf({ items: [row("a")], unread: 1 });
    await draw();
    fireEvent.click(await screen.findByLabelText(/Kotak masuk/));
    expect(await screen.findByText("Tandai semua dibaca")).toBeTruthy();
  });

  it("says when the source could not be read", async () => {
    setInboxNotifications({
      load: async () => Promise.reject(new Error("down")),
      markRead: async () => {},
      pollMs: 0,
    });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    expect(await screen.findByText("The notifications could not be loaded.")).toBeTruthy();
  });

  it("is never read for a person without its permission", async () => {
    denied.add("alerts:read");
    const s = sourceOf({ items: [row("a")], unread: 1 }, { permission: "alerts:read" });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    expect(await screen.findByText("No notifications yet.")).toBeTruthy();
    expect(s.load).not.toHaveBeenCalled();
  });

  it("shows a link to every notification only when the product names the screen", async () => {
    sourceOf({ items: [row("a")], unread: 1 });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    await screen.findByText("Title a");
    expect(screen.queryByText(/See all/)).toBeNull();
    cleanup();
    resetInboxAnnounced();
    sourceOf({ items: [row("a")], unread: 1, total: 12 }, { seeAllTo: "/all", plural: "alerts" });
    await draw();
    fireEvent.click(await screen.findByLabelText("Inbox"));
    expect(await screen.findByText("See all alerts (12)")).toBeTruthy();
  });

  describe("a message for what arrives", () => {
    it("is shown once for a notification that arrives after the app opened, never for those already there", async () => {
      const toast = vi.fn((n: InboxNotification) =>
        n.type === "order" ? { title: "New order", message: n.title, to: "/orders/2" } : null,
      );
      const s = sourceOf({ items: [row("old", { type: "order" })], unread: 1 }, { toast });
      await draw();
      await waitFor(() => expect(s.load).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 80));
      expect(notifications.show).not.toHaveBeenCalled();

      s.set({ items: [row("new", { type: "order" }), row("old", { type: "order" })], unread: 2 });
      await waitFor(() => expect(notifications.show).toHaveBeenCalledTimes(1));
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ id: "inbox-new", title: "New order", message: "Title new" }),
      );
      // Later reads of the same page announce nothing more.
      await new Promise((r) => setTimeout(r, 120));
      expect(notifications.show).toHaveBeenCalledTimes(1);
    });

    it("is skipped for a kind the product gives no message, and for one already read", async () => {
      const s = sourceOf(
        { items: [], unread: 0 },
        { toast: (n: InboxNotification) => (n.type === "order" ? { title: "New order" } : null) },
      );
      await draw();
      await waitFor(() => expect(s.load).toHaveBeenCalled());
      s.set({
        items: [row("c", { type: "chat" }), row("d", { type: "order", unread: false })],
        unread: 1,
      });
      await new Promise((r) => setTimeout(r, 120));
      expect(notifications.show).not.toHaveBeenCalled();
    });

    it("asks for the notification sound once for the messages that ask for it, and not for the others", async () => {
      sound.resetNotificationSound();
      const play = vi.spyOn(sound, "playNotificationSound").mockImplementation(() => {});
      const s = sourceOf(
        { items: [], unread: 0 },
        {
          toast: (n: InboxNotification) =>
            n.type === "order" ? { title: "New order", sound: true } : { title: "Chat" },
        },
      );
      await draw();
      await waitFor(() => expect(s.load).toHaveBeenCalled());
      s.set({ items: [row("c", { type: "chat" })], unread: 1 });
      await waitFor(() => expect(notifications.show).toHaveBeenCalledTimes(1));
      expect(play).not.toHaveBeenCalled();

      s.set({
        items: [
          row("o1", { type: "order" }),
          row("o2", { type: "order" }),
          row("c", { type: "chat" }),
        ],
        unread: 3,
      });
      await waitFor(() => expect(notifications.show).toHaveBeenCalledTimes(3));
      expect(play).toHaveBeenCalledTimes(1);
      play.mockRestore();
    });

    it("starts again for another person who signs in on the same page, so their unread items are not announced as new", async () => {
      const toast = () => ({ title: "New" });
      const first = sourceOf({ items: [row("mine")], unread: 1 }, { toast });
      await draw();
      await waitFor(() => expect(first.load).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 80));
      cleanup();

      // The first person signs out and another signs in without the page being reloaded.
      signedIn.id = "u-2";
      sourceOf({ items: [row("theirs-1"), row("theirs-2")], unread: 2 }, { toast });
      await draw();
      await new Promise((r) => setTimeout(r, 120));
      expect(notifications.show).not.toHaveBeenCalled();
    });

    it("is announced once however many bells are drawn", async () => {
      const s = sourceOf({ items: [], unread: 0 }, { toast: () => ({ title: "New" }) });
      const router = createRouter({
        routeTree: createRootRoute({
          component: () => (
            <>
              <InboxMenu />
              <InboxMenu />
            </>
          ),
        }),
        history: createMemoryHistory({ initialEntries: ["/"] }),
      });
      await router.load();
      render(
        <MantineProvider>
          <QueryClientProvider client={new QueryClient()}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </MantineProvider>,
      );
      await waitFor(() => expect(s.load).toHaveBeenCalled());
      s.set({ items: [row("n")], unread: 1 });
      await waitFor(() => expect(notifications.show).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 100));
      expect(notifications.show).toHaveBeenCalledTimes(1);
    });
  });
});
