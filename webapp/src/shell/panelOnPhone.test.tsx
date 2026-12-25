import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePanel } from "./panel";
import { useFoldPanelOnPhoneNavigation, useFoldRecordPanel } from "./useRecordPanel";

let wide = false;

/** A window that is a phone (`wide` false) or a desktop, as far as the panel's media query can tell. */
function windowOf(isWide: boolean) {
  wide = isWide;
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("min-width: 48em") ? wide : false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}

function Shell() {
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  useFoldPanelOnPhoneNavigation(pathname);
  return (
    <>
      <Link to="/">Home</Link>
      {/* biome-ignore lint/suspicious/noExplicitAny: a test route is not in the app's typed route union */}
      <Link to={"/orders" as any}>Orders</Link>
      {/* biome-ignore lint/suspicious/noExplicitAny: a test route is not in the app's typed route union */}
      <Link to={"/settings" as any}>Settings</Link>
      <Outlet />
    </>
  );
}

function SettingsScreen() {
  useFoldRecordPanel();
  return <p>Settings page</p>;
}

async function show(path = "/") {
  const root = createRootRoute({ component: Shell });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/", component: () => <p>Home page</p> }),
      createRoute({
        getParentRoute: () => root,
        path: "/orders",
        component: () => <p>Orders page</p>,
      }),
      createRoute({ getParentRoute: () => root, path: "/settings", component: SettingsScreen }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}

const openRecord = () =>
  act(() => {
    usePanel.getState().open("page", "p1");
  });

beforeEach(() => {
  usePanel.setState({ tabs: [], active: null, collapsed: false });
});
afterEach(cleanup);

describe("the record panel on a phone", () => {
  it("folds away when the person goes to another screen", async () => {
    windowOf(false);
    await show();
    await screen.findByText("Home page");
    openRecord();
    expect(usePanel.getState().collapsed).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "Orders" }));
    });
    await screen.findByText("Orders page");
    expect(usePanel.getState().collapsed).toBe(true);
    // The record is still among the tabs, folded, not closed.
    expect(usePanel.getState().tabs.map((t) => t.key)).toEqual(["page:p1"]);
  });

  it("does not open over the first screen a phone shows", async () => {
    windowOf(false);
    usePanel.setState({
      tabs: [{ key: "page:p1", resource: "page", id: "p1" }],
      active: "page:p1",
      collapsed: false,
    });
    await show("/orders");
    await screen.findByText("Orders page");
    expect(usePanel.getState().collapsed).toBe(true);
  });

  it("stays folded when a screen that folded it is left", async () => {
    windowOf(false);
    // A settings screen folds an open panel while it is on screen, and on a wide screen brings it back after.
    usePanel.setState({
      tabs: [{ key: "page:p1", resource: "page", id: "p1" }],
      active: "page:p1",
      collapsed: false,
    });
    await show("/settings");
    await screen.findByText("Settings page");
    expect(usePanel.getState().collapsed).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "Orders" }));
    });
    await screen.findByText("Orders page");
    expect(usePanel.getState().collapsed).toBe(true);
  });

  it("keeps its tabs open across screens on a wide screen", async () => {
    windowOf(true);
    await show();
    await screen.findByText("Home page");
    openRecord();
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "Orders" }));
    });
    await screen.findByText("Orders page");
    expect(usePanel.getState().collapsed).toBe(false);
  });
});
