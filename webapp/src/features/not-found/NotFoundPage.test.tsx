import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { type GuardContext, requirePermission } from "@/auth/routeGuards";
import { NotFoundPage } from "./NotFoundPage";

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
});

async function show(data?: unknown) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <NotFoundPage data={data} /> }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

describe("NotFoundPage", () => {
  it("says the address is missing when nothing names a module", async () => {
    await show();
    await waitFor(() => expect(screen.getByText(/Nothing to see here/i)).toBeTruthy());
  });

  it("says the module is not switched on when the not-found names one", async () => {
    await show({ unavailableModule: "booking" });
    await waitFor(() => expect(screen.getByText("Booking is not switched on here")).toBeTruthy());
    expect(screen.getByText(/does not run/i)).toBeTruthy();
    expect(screen.queryByText(/Nothing to see here/i)).toBeNull();
  });

  it("receives the module from a route guard that throws for a module the store does not run", async () => {
    const root = createRootRouteWithContext<GuardContext>()();
    const screen_ = createRoute({
      getParentRoute: () => root,
      path: "/bookings",
      component: () => <p>the screen</p>,
      beforeLoad: requirePermission(undefined, "booking"),
    });
    const router = createRouter({
      routeTree: root.addChildren([screen_]),
      history: createMemoryHistory({ initialEntries: ["/bookings"] }),
      defaultNotFoundComponent: NotFoundPage,
      context: { auth: { can: () => true, runs: (m?: string) => m !== "booking" } },
    });
    await router.load();
    render(
      <MantineProvider>
        <RouterProvider router={router} />
      </MantineProvider>,
    );
    await waitFor(() => expect(screen.getByText("Booking is not switched on here")).toBeTruthy());
    expect(screen.queryByText("the screen")).toBeNull();
  });
});
