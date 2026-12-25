import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter } from "@/lib/api/adapters/types";

/**
 * The reset page sets a new password through the backend's session adapter from the link's token and address, then
 * leads to sign-in; a link that lacks either, or a backend without the move, says why and offers a new link.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));
vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { ResetPasswordPage } = await import("./ResetPasswordPage");

async function show(search: string) {
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: "/", component: ResetPasswordPage });
  const login = createRoute({
    getParentRoute: () => root,
    path: "/login",
    component: () => <p>login page</p>,
  });
  const forgot = createRoute({
    getParentRoute: () => root,
    path: "/forgot-password",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([page, login, forgot]),
    history: createMemoryHistory({ initialEntries: [`/${search}`] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

async function fill(password: string, confirm: string) {
  fireEvent.change(await screen.findByLabelText("New password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save password" }));
}

afterEach(() => {
  cleanup();
  adapter.session = {};
});

describe("setting a new password from a reset link", () => {
  it("sends the token, the address and both passwords, then leads to sign-in", async () => {
    const resetPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { resetPassword };
    await show("?token=t0k&email=ana%40example.test");
    expect(await screen.findByText("For the account ana@example.test.")).toBeTruthy();

    await fill("Baru12345", "Baru12345");

    expect(await screen.findByRole("heading", { level: 1, name: "Password saved" })).toBeTruthy();
    expect(resetPassword).toHaveBeenCalledWith(expect.anything(), {
      token: "t0k",
      email: "ana@example.test",
      password: "Baru12345",
      passwordConfirmation: "Baru12345",
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("login page")).toBeTruthy();
  });

  it("checks the two passwords match before asking", async () => {
    const resetPassword = vi.fn();
    adapter.session = { resetPassword };
    await show("?token=t0k&email=ana%40example.test");
    await fill("Baru12345", "Beda12345");
    expect(await screen.findByText("The two passwords are not the same")).toBeTruthy();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("says the service's words when it refuses", async () => {
    adapter.session = { resetPassword: vi.fn().mockRejectedValue(new Error("Link expired")) };
    await show("?token=t0k&email=ana%40example.test");
    await fill("Baru12345", "Baru12345");
    await waitFor(() => expect(screen.getByText("Password not saved")).toBeTruthy());
    expect(screen.getByText("Link expired")).toBeTruthy();
  });

  it("offers a new link when the link lacks its token", async () => {
    adapter.session = { resetPassword: vi.fn() };
    await show("?email=ana%40example.test");
    expect(
      await screen.findByRole("heading", { level: 1, name: "This link cannot be used" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ask for a new link" })).toBeTruthy();
  });
});
