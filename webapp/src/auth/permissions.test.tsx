import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SessionProfile } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * What the session reads from the service and what `can()`, `runs()` and `callerHolds()` then answer: a
 * permission list the service did not send is permissive for a role-holder, one it sent and left empty
 * denies everything, and a listed one grants exactly those.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { AuthProvider, useAuth } = await import("./AuthProvider");
const { callerHolds, setCallerGrants } = await import("./callerGrants");
const { tokenStore } = await import("./tokenStore");

const profile = (extra: Partial<SessionProfile> = {}): SessionProfile => ({
  id: "u1",
  name: "Alex",
  email: "a@b.c",
  roles: ["member"],
  ...extra,
});

function Probe() {
  const { status, user, can, runs } = useAuth();
  return (
    <p data-testid="out">
      {[
        status,
        `read=${can("product:read")}`,
        `purge=${can("product:purge")}`,
        `raw=${can("commerce.orders.ship")}`,
        `commerce=${runs("commerce")}`,
        `payments=${runs("payments")}`,
        `unnamed=${runs()}`,
        `owner=${user?.isOwner ?? "unsent"}`,
      ].join(" ")}
    </p>
  );
}

async function answer(p: SessionProfile): Promise<string> {
  adapter.session = { name: "test", refresh: "none", profile: async () => p };
  tokenStore.set("tok");
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("out").textContent).toMatch(/^authenticated/));
  return screen.getByTestId("out").textContent ?? "";
}

beforeEach(() => {
  tokenStore.clear();
});

afterEach(() => {
  cleanup();
  tokenStore.clear();
  setCallerGrants(null);
});

describe("can() and runs() from the session", () => {
  it("is permissive for a role-holder when the service sent no permission list, and filters no module", async () => {
    const out = await answer(profile());
    expect(out).toBe(
      "authenticated read=true purge=true raw=true commerce=true payments=true unnamed=true owner=unsent",
    );
    await waitFor(() => expect(callerHolds("product:purge")).toBe(true));
  });

  it("denies everything gated when the list is present but empty, even for a role-holder", async () => {
    const out = await answer(profile({ roles: ["manager"], permissions: [] }));
    expect(out).toContain("read=false purge=false raw=false");
    await waitFor(() => expect(callerHolds("product:read")).toBe(false));
    expect(callerHolds("product:purge")).toBe(false);
  });

  it("grants exactly the listed permissions, in either spelling", async () => {
    const out = await answer(
      profile({ permissions: ["product:read", "commerce.orders.ship"], isOwner: false }),
    );
    expect(out).toContain("read=true purge=false raw=true");
    expect(out).toContain("owner=false");
    await waitFor(() => expect(callerHolds("product:read")).toBe(true));
    expect(callerHolds("product:purge")).toBe(false);
  });

  it("runs only the contexts the session names, and any unnamed module", async () => {
    const out = await answer(profile({ permissions: [], contexts: ["commerce"], isOwner: true }));
    expect(out).toContain("commerce=true payments=false unnamed=true owner=true");
  });

  it("denies a session with no roles and no permission list", async () => {
    const out = await answer(profile({ roles: [] }));
    expect(out).toContain("read=false");
  });
});
