import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter } from "@/lib/api/adapters/types";

/**
 * The forgot-password page asks the backend's session adapter for a reset link, then says where it went and lets
 * the person ask again once the wait is over. A backend that sends none keeps the plain notice.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { ForgotPasswordPage } = await import("./ForgotPasswordPage");
const { setForgotResendSeconds } = await import("./forgotPassword");

async function show() {
  const router = createRouter({
    routeTree: createRootRoute({ component: ForgotPasswordPage }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

async function ask(email: string) {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setForgotResendSeconds(60);
  adapter.session = {};
});

describe("asking for a password-reset link", () => {
  it("sends the address to the backend and says where the link went", async () => {
    const forgotPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { forgotPassword };
    await show();
    await ask("ana@example.test");
    expect(await screen.findByRole("heading", { level: 1, name: "Check your email" })).toBeTruthy();
    expect(forgotPassword).toHaveBeenCalledWith(expect.anything(), "ana@example.test");
    expect(screen.getByText("We sent a password reset link to ana@example.test.")).toBeTruthy();
    expect(screen.getByText(/Check your spam or promotions folder/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toBeTruthy();
  });

  it("opens Resend only after the wait, and asks again for the same address", async () => {
    setForgotResendSeconds(2);
    const forgotPassword = vi.fn().mockResolvedValue(undefined);
    adapter.session = { forgotPassword };
    await show();
    await ask("ana@example.test");
    const waiting = await screen.findByRole("button", { name: "Resend (0:02)" });
    expect(waiting.hasAttribute("disabled")).toBe(true);
    const resend = await screen.findByRole("button", { name: "Resend" }, { timeout: 4_000 });
    expect(resend.hasAttribute("disabled")).toBe(false);
    await act(async () => fireEvent.click(resend));
    await waitFor(() => expect(forgotPassword).toHaveBeenCalledTimes(2));
    expect(forgotPassword).toHaveBeenLastCalledWith(expect.anything(), "ana@example.test");
  });

  it("holds Resend shut for the wait the session adapter names, over the page default", async () => {
    adapter.session = {
      forgotPassword: vi.fn().mockResolvedValue(undefined),
      forgotPasswordResendSeconds: 120,
    };
    await show();
    await ask("ana@example.test");
    const waiting = await screen.findByRole("button", { name: "Resend (2:00)" });
    expect(waiting.hasAttribute("disabled")).toBe(true);
  });

  it("stays on the form when the backend refuses", async () => {
    adapter.session = { forgotPassword: vi.fn().mockRejectedValue(new Error("Server down")) };
    await show();
    await ask("ana@example.test");
    await waitFor(() => expect(adapter.session.forgotPassword).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Check your email" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeTruthy();
  });

  it("keeps the plain notice, and no sent page, for a backend that sends no link", async () => {
    await show();
    await ask("ana@example.test");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send reset link" })).toBeTruthy(),
    );
    expect(screen.queryByRole("heading", { name: "Check your email" })).toBeNull();
  });
});
