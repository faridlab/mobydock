import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setRegistration } from "@/auth/registration";
import { buildRouter } from "@/router";

/** The register page, offered from the sign-in page unless the product closes it (`setRegistration`). */
vi.mock("@/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({ user: null, login: vi.fn(), can: () => false, isAuthenticated: () => false }),
}));

afterEach(() => {
  cleanup();
  setRegistration(true);
});

const ctx = { auth: { isAuthenticated: () => false, can: () => false } };

async function open(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <ModalsProvider>
          <RouterProvider router={router} />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  await screen.findAllByRole("button", { name: /sign in/i });
  return router;
}

describe("the register page", () => {
  it("is offered from the sign-in page by default", async () => {
    await open("/login");
    expect(screen.getByRole("link", { name: "Register" })).toBeTruthy();
  });

  it("is not offered, and leads to sign-in, once the product closes it", async () => {
    let closed = true;
    setRegistration(() => !closed);
    await open("/login");
    expect(screen.queryByRole("link", { name: "Register" })).toBeNull();
    cleanup();

    const router = await open("/register");
    expect(router.state.location.pathname).toBe("/login");
    closed = false;
  });
});
