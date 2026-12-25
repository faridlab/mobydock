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
 * The emailed-code mode of forgot and reset: the forgot page asks for a code and goes on to the reset page with the
 * address; there the code, typed or carried in the address, goes to the adapter as `token` with the new password.
 * Without the mode, both pages keep the link flow.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));
vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { ForgotPasswordPage } = await import("./ForgotPasswordPage");
const { ResetPasswordPage } = await import("./ResetPasswordPage");
const { setPasswordResetMode, passwordResetMode, resetCodeDigits } = await import(
  "./forgotPassword"
);

async function show(at: string) {
  const root = createRootRoute();
  const forgot = createRoute({
    getParentRoute: () => root,
    path: "/forgot-password",
    component: ForgotPasswordPage,
  });
  const reset = createRoute({
    getParentRoute: () => root,
    path: "/reset-password",
    component: ResetPasswordPage,
    validateSearch: (search: Record<string, unknown>) => ({
      token: search.token === undefined ? undefined : String(search.token),
      email: typeof search.email === "string" ? search.email : undefined,
      sent: search.sent === 1 || search.sent === "1" ? (1 as const) : undefined,
    }),
  });
  const login = createRoute({
    getParentRoute: () => root,
    path: "/login",
    component: () => <p>login page</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([forgot, reset, login]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
  return router;
}

async function setPasswords(password: string, confirm = password) {
  fireEvent.change(await screen.findByLabelText("New password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Repeat the new password"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save password" }));
}

afterEach(() => {
  cleanup();
  adapter.session = {};
  setPasswordResetMode(null);
});

describe("the mode in force", () => {
  it("is the link unless the product or the adapter says code", () => {
    expect(passwordResetMode()).toBe("link");
    expect(passwordResetMode("code")).toBe("code");
    setPasswordResetMode("link");
    expect(passwordResetMode("code")).toBe("link");
    setPasswordResetMode("code");
    expect(passwordResetMode()).toBe("code");
  });

  it("keeps only the digits of a code, never more than its length", () => {
    expect(resetCodeDigits("04 29-17")).toBe("042917");
    expect(resetCodeDigits(4291712)).toBe("429171");
    expect(resetCodeDigits(undefined)).toBe("");
  });
});

describe("forgot and reset by an emailed code", () => {
  it("asks for a code, then opens the reset page with the address and the wait", async () => {
    const forgotPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { forgotPassword, resetPassword: vi.fn(), passwordReset: "code" };
    const router = await show("/forgot-password");
    fireEvent.change(await screen.findByLabelText("Email"), {
      target: { value: "ana@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));

    expect(
      await screen.findByText(
        "We sent a 6-digit code to ana@example.test. Enter it with your new password.",
      ),
    ).toBeTruthy();
    expect(forgotPassword).toHaveBeenCalledWith(expect.anything(), "ana@example.test");
    expect(router.state.location.pathname).toBe("/reset-password");
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("ana@example.test");
    const resend = screen.getByRole("button", { name: /Send a new code \(\d:\d\d\)/ });
    expect((resend as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the code as the token with the address and both passwords, then leads to sign-in", async () => {
    const resetPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { resetPassword, forgotPassword: vi.fn() };
    setPasswordResetMode("code");
    await show("/reset-password?email=ana%40example.test&token=042917");
    await setPasswords("Baru12345");

    expect(await screen.findByRole("heading", { level: 1, name: "Password saved" })).toBeTruthy();
    expect(resetPassword).toHaveBeenCalledWith(expect.anything(), {
      token: "042917",
      email: "ana@example.test",
      password: "Baru12345",
      passwordConfirmation: "Baru12345",
    });
  });

  it("asks for the whole code before sending", async () => {
    const resetPassword = vi.fn();
    adapter.session = { resetPassword, passwordReset: "code" };
    await show("/reset-password?email=ana%40example.test&token=0429");
    await setPasswords("Baru12345");
    expect(await screen.findByText("The code has 6 digits")).toBeTruthy();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("keeps what was typed and says the service's words when it refuses the code", async () => {
    adapter.session = {
      passwordReset: "code",
      resetPassword: vi.fn().mockRejectedValue(new Error("Invalid or expired reset code")),
    };
    await show("/reset-password?email=ana%40example.test&token=042917");
    await setPasswords("Baru12345");
    await waitFor(() => expect(screen.getByText("Password not saved")).toBeTruthy());
    expect(screen.getByText("Invalid or expired reset code")).toBeTruthy();
    expect((screen.getByLabelText("New password") as HTMLInputElement).value).toBe("Baru12345");
  });

  it("sends a new code from the reset page once the wait is over", async () => {
    const forgotPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { passwordReset: "code", forgotPassword, resetPassword: vi.fn() };
    await show("/reset-password?email=ana%40example.test");
    fireEvent.click(await screen.findByRole("button", { name: "Send a new code" }));
    await waitFor(() =>
      expect(forgotPassword).toHaveBeenCalledWith(expect.anything(), "ana@example.test"),
    );
    expect(await screen.findByRole("button", { name: /Send a new code \(/ })).toBeTruthy();
  });

  it("keeps the link flow when no mode is chosen", async () => {
    adapter.session = { resetPassword: vi.fn(), forgotPassword: vi.fn() };
    await show("/reset-password?email=ana%40example.test");
    expect(
      await screen.findByRole("heading", { level: 1, name: "This link cannot be used" }),
    ).toBeTruthy();
  });
});
