import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAccountPath } from "@/menu";
import {
  focusAccountPath,
  focusFor,
  focusRedirect,
  resetFocusedRoles,
  setFocusedRoles,
} from "@/shell/focus";
import { AppLayout } from "../AppLayout";
import { theme } from "../theme/theme";

const session = vi.hoisted(() => ({ roles: ["driver"] as string[] }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "u-1", name: "Rina Kurir", email: "rina@example.test", roles: session.roles },
    status: "authenticated",
    logout: () => {},
    can: () => true,
    runs: () => true,
  }),
}));

async function show() {
  const root = createRootRoute({ component: AppLayout });
  const work = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>My work today</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([work]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider theme={theme}>
        <RouterProvider router={router} />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  session.roles = ["driver"];
  setFocusedRoles({ driver: { path: "/" } });
});
afterEach(() => {
  cleanup();
  resetFocusedRoles();
});

describe("the shell of a role held to one screen", () => {
  it("draws the screen and the person's menu, and no navigation", async () => {
    await show();
    expect(await screen.findByText("My work today")).toBeTruthy();
    expect(document.querySelector("[data-layout=focused]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rina Kurir" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open sidebar" })).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByText("Main screens")).toBeNull();
  });

  it("offers the account screen only to a focused role that may open it", () => {
    setAccountPath("/me");
    expect(focusAccountPath(["driver"])).toBeNull();
    setFocusedRoles({ driver: { path: "/", account: true } });
    const driver = focusFor(["driver"]);
    expect(focusRedirect(driver, "/me", focusAccountPath(["driver"]))).toBeNull();
    expect(focusRedirect(driver, "/orders", focusAccountPath(["driver"]))).toBe("/");
    setAccountPath(null);
  });

  it("leaves a person who also holds a working role in the whole shell", async () => {
    session.roles = ["driver", "staff"];
    await show();
    expect(await screen.findByText("My work today")).toBeTruthy();
    expect(document.querySelector("[data-layout=focused]")).toBeNull();
  });
});
