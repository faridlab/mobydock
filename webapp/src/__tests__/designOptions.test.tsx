import { MantineProvider } from "@mantine/core";
import { IconBox } from "@tabler/icons-react";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FigureChange } from "@/components/figures/Figures";
import { smoothPath } from "@/components/figures/trend";
import { Bubble } from "@/components/inbox/ThreadParts";
import { ApiError } from "@/lib/api/client";
import { usePanel } from "@/shell/panel";
import { setPanelLook } from "@/shell/panelLook";

/**
 * Options a product can choose for the generic screens' look: the record drawer, the overview's card tiles, a
 * change as a chip, a smooth trend, a bubble's time under it, and a failed sign-in said over the form.
 */
const login = vi.fn();
vi.mock("@/auth/AuthProvider", async () => {
  const base = await (await import("@/test/auth")).signedInAs(() => true);
  return { ...base, useAuth: () => ({ ...base.useAuth(), login }) };
});

const { NeedsYouTiles } = await import("@/features/home/Overview");
const { LoginPage } = await import("@/features/auth/LoginPage");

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
});

afterEach(() => {
  cleanup();
  setPanelLook({});
  usePanel.getState().reset();
});

async function inRouter(node: () => ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: node }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

describe("the record drawer look", () => {
  it("holds one record at a time: opening another replaces it", () => {
    setPanelLook({ chrome: "drawer" });
    const { open } = usePanel.getState();
    open("order", "a");
    open("order", "b");
    expect(usePanel.getState().tabs.map((t) => t.id)).toEqual(["b"]);
  });

  it("keeps the panel's tabs in the default look", () => {
    const { open } = usePanel.getState();
    open("order", "a");
    open("order", "b");
    expect(usePanel.getState().tabs.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

describe("the overview's card tiles", () => {
  it("draw the icon, the count beside the label, the note and the way in", async () => {
    await inRouter(() => (
      <NeedsYouTiles
        look="card"
        title="Today"
        titleNote="3 to act on"
        tiles={[
          {
            key: "orders",
            label: "Orders to process",
            icon: IconBox,
            to: "/orders",
            cta: "Process orders",
            useCount: () => ({ count: 3 }),
            useNote: () => "1 new · 2 packing",
          },
        ]}
      />
    ));
    expect(await screen.findByText("Orders to process")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("1 new · 2 packing")).toBeTruthy();
    expect(screen.getByText("Process orders")).toBeTruthy();
    expect(screen.getByText("3 to act on")).toBeTruthy();
    expect(document.querySelector('[data-look="card"]')).toBeTruthy();
  });
});

describe("a change as a chip, and a smooth trend", () => {
  it("draws the change in a pill when asked", () => {
    render(
      <MantineProvider>
        <FigureChange current={120} previous={100} against="last month" look="chip" />
      </MantineProvider>,
    );
    const chip = screen.getByText(/20% vs last month/);
    expect(chip.getAttribute("data-look")).toBe("chip");
    expect(chip.getAttribute("data-tone")).toBe("good");
  });

  it("curves through the figures without passing above or below them, and breaks at a gap", () => {
    const x = (i: number) => i * 10;
    const y = (v: number) => 100 - v;
    const path = smoothPath([0, 0, 50, 0, null, 20, 30], x, y);
    expect(path.match(/M/g)).toHaveLength(2);
    const ys = [...path.matchAll(/[ ,C](-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map((m) =>
      Number(m[2]),
    );
    for (const v of ys) {
      expect(v).toBeGreaterThanOrEqual(50);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});

describe("a bubble's time under it", () => {
  it("is drawn outside the bubble, with a read tick for one's own message", () => {
    render(
      <MantineProvider>
        <Bubble side="end" meta="10.40" metaOutside seen>
          Ready
        </Bubble>
      </MantineProvider>,
    );
    const time = screen.getByText("10.40");
    expect(time.closest("[data-outside]")).toBeTruthy();
    expect(screen.getByText("Ready").contains(time)).toBe(false);
    expect(screen.getByLabelText("Read")).toBeTruthy();
  });
});

describe("a failed sign-in", () => {
  const signIn = async () => {
    await inRouter(LoginPage);
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "a@b.co" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret12" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  };

  it("is said over the form only: the service never says which of the two was wrong", async () => {
    login.mockRejectedValueOnce(new ApiError(401, "You are not unauthorized"));
    await signIn();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Email or password does not match/)).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("aria-invalid")).not.toBe("true");
  });

  it("marks a field the service names, under that field", async () => {
    login.mockRejectedValueOnce(
      new ApiError(422, "The email must be valid.", { email: "The email must be valid." }),
    );
    await signIn();
    await waitFor(() => expect(screen.getByText("The email must be valid.")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says an account the app is not for", async () => {
    login.mockRejectedValueOnce(
      new ApiError(403, "This account has no access to this app.", undefined, "session_refused"),
    );
    await signIn();
    expect(await screen.findByText("This account has no access to this app.")).toBeTruthy();
  });
});

describe("tiles that show only what waits", () => {
  const tiles = (orders: number, returns: number) => [
    { key: "orders", label: "Orders to send", to: "/orders", useCount: () => ({ count: orders }) },
    { key: "returns", label: "Returns", to: "/returns", useCount: () => ({ count: returns }) },
  ];
  const list = () => screen.getByRole("list", { hidden: true });

  afterEach(() => localStorage.clear());

  it("draw no card when nothing waits, and keep the line that says so", async () => {
    await inRouter(() => <NeedsYouTiles onlyWaiting tiles={tiles(0, 0)} />);
    await waitFor(() => expect(list().hidden).toBe(true));
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("show the cards with something waiting, and only those", async () => {
    await inRouter(() => <NeedsYouTiles onlyWaiting tiles={tiles(2, 0)} />);
    expect(await screen.findByText("Orders to send")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Returns")).toBeNull());
    expect(list().hidden).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("hold room while counting only for the cards that waited on the last visit", async () => {
    await inRouter(() => <NeedsYouTiles onlyWaiting tiles={tiles(2, 0)} />);
    await waitFor(() => expect(screen.queryByText("Returns")).toBeNull());
    cleanup();
    const counting = tiles(2, 0).map((t) => ({ ...t, useCount: () => ({ count: undefined }) }));
    await inRouter(() => <NeedsYouTiles onlyWaiting tiles={counting} />);
    expect(await screen.findByText("Orders to send")).toBeTruthy();
    expect(screen.queryByText("Returns")).toBeNull();
  });

  it("draw no row while counting when the last visit found nothing", async () => {
    await inRouter(() => <NeedsYouTiles onlyWaiting tiles={tiles(0, 0)} />);
    await waitFor(() => expect(list().hidden).toBe(true));
    cleanup();
    await inRouter(() => (
      <NeedsYouTiles
        onlyWaiting
        tiles={[{ key: "a", label: "Counting", to: "/a", useCount: () => ({ count: undefined }) }]}
      />
    ));
    await waitFor(() => expect(list().hidden).toBe(true));
  });
});
