import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SessionProfile } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * An app may be for some accounts only (`setSessionGate`): a shop's buyers sign in to the same service as its
 * staff, and the staff admin refuses them, after a sign-in and when a stored session is restored.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { AuthProvider, useAuth } = await import("./AuthProvider");
const { tokenStore } = await import("./tokenStore");
const { setSessionGate } = await import("./sessionGate");

const profile = (roles: string[]): SessionProfile => ({
  id: "u1",
  name: "Ana",
  email: "a@b.c",
  roles,
  permissions: [],
});

let signIn: ((email: string, password: string) => Promise<unknown>) | undefined;
function Who() {
  const { status, refused, login } = useAuth();
  signIn = login;
  return <p>{`${status}:${refused ? "refused" : "-"}`}</p>;
}

const renderAuth = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Who />
      </AuthProvider>
    </QueryClientProvider>,
  );

const logout = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  setSessionGate(({ roles }) => roles.some((r) => r !== "buyer"));
  logout.mockClear();
});

afterEach(() => {
  cleanup();
  tokenStore.clear();
  setSessionGate(null);
});

describe("a session gate", () => {
  it("ends a restored session of an account it refuses, revokes it, and says so", async () => {
    adapter.session = {
      name: "test",
      refresh: "none",
      profile: async () => profile(["buyer"]),
      logout,
    };
    tokenStore.set("tok");
    renderAuth();
    await waitFor(() => expect(screen.getByText("unauthenticated:refused")).toBeTruthy());
    expect(tokenStore.getAccess()).toBeNull();
    expect(tokenStore.getCachedUser()).toBeNull();
    expect(logout).toHaveBeenCalled();
  });

  it("refuses a sign-in of such an account and drops the token it was given", async () => {
    adapter.session = {
      name: "test",
      refresh: "none",
      login: async () => "fresh",
      profile: async () => profile(["buyer"]),
      logout,
    };
    renderAuth();
    await waitFor(() => expect(screen.getByText(/^unauthenticated/)).toBeTruthy());
    let refusal: unknown;
    await act(async () => {
      await signIn?.("a@b.c", "secret").catch((e: unknown) => {
        refusal = e;
      });
    });
    expect(refusal).toMatchObject({ status: 403, code: "session_refused" });
    expect(tokenStore.getAccess()).toBeNull();
    expect(logout).toHaveBeenCalled();
  });

  it("lets in an account it allows, and every account when no gate is set", async () => {
    adapter.session = {
      name: "test",
      refresh: "none",
      profile: async () => profile(["staff"]),
      logout,
    };
    tokenStore.set("tok");
    const { unmount } = renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:-")).toBeTruthy());
    unmount();
    setSessionGate(null);
    adapter.session = {
      name: "test",
      refresh: "none",
      profile: async () => profile(["buyer"]),
      logout,
    };
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:-")).toBeTruthy());
  });
});
