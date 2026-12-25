import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SessionProfile } from "@/lib/api/adapters/types";
import { ApiError, setBackoffDelays } from "@/lib/api/client";
import { queryClient } from "@/lib/query/queryClient";

/**
 * A rate limit (429) on the profile is not a refusal of the session: after a burst of page loads the service may
 * answer "too many requests" for a moment, and reading that as a sign-out sent people back to the login page.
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

const profile: SessionProfile = {
  id: "u1",
  name: "Alex",
  email: "a@b.c",
  roles: ["member"],
  permissions: [],
};
const tooMany = () => new ApiError(429, "Too Many Attempts.");

function Who() {
  const { status, user } = useAuth();
  return <p>{`${status}:${user?.name ?? "-"}`}</p>;
}

const renderAuth = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Who />
      </AuthProvider>
    </QueryClientProvider>,
  );

beforeEach(() => setBackoffDelays([0, 0]));

afterEach(() => {
  cleanup();
  tokenStore.clear();
  setBackoffDelays([1_000, 2_000, 4_000]);
});

describe("a 429 on the profile", () => {
  it("is asked again, and the session goes on when the service then answers", async () => {
    const read = vi.fn().mockRejectedValueOnce(tooMany()).mockResolvedValue(profile);
    adapter.session = { name: "test", refresh: "none", profile: read };
    tokenStore.set("tok");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:Alex")).toBeTruthy());
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keeps the token and the known profile when the service stays busy", async () => {
    adapter.session = {
      name: "test",
      refresh: "none",
      profile: vi.fn().mockRejectedValue(tooMany()),
    };
    tokenStore.set("tok");
    // biome-ignore lint/suspicious/noExplicitAny: the cached profile's shape is CurrentUser
    tokenStore.setCachedUser({ ...profile, role: "member", permissions: new Set() } as any);
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:Alex")).toBeTruthy());
    expect(tokenStore.getAccess()).toBe("tok");
  });
});
