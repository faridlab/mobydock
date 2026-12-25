import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SessionProfile } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * `can()` follows the role held in the open workspace: its allowed actions (mapped by the product) or permissions
 * join the session's, a switch changes the answer, and a session's own allowed actions count too.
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
const { setActionPermissions } = await import("./actionPermissions");
const { setWorkspaces, switchWorkspace, useWorkspaceStore } = await import("./workspace");

const profile = (extra: Partial<SessionProfile> = {}): SessionProfile => ({
  id: "u1",
  name: "Alex",
  email: "a@b.c",
  roles: [],
  ...extra,
});

function Probe() {
  const { status, can } = useAuth();
  return (
    <p data-testid="out">
      {[status, `refund=${can("order:refund")}`, `reply=${can("review:update")}`].join(" ")}
    </p>
  );
}

function show(p: SessionProfile) {
  adapter.session = { name: "test", refresh: "none", profile: async () => p };
  tokenStore.set("tok");
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const out = () => screen.getByTestId("out").textContent ?? "";

beforeEach(() => {
  tokenStore.clear();
  sessionStorage.clear();
  localStorage.clear();
  setActionPermissions({ refund_order: "order:refund", reply_review: "review:update" });
});

afterEach(() => {
  cleanup();
  tokenStore.clear();
  setCallerGrants(null);
  setWorkspaces(null);
  setActionPermissions(null);
});

describe("grants from the open workspace", () => {
  it("answers from the open workspace's allowed actions and follows a switch", async () => {
    setWorkspaces({
      adapter: {
        list: async () => [
          { id: "a", name: "Branch A" },
          { id: "b", name: "Branch B" },
        ],
        grants: async (_http, id) => ({
          role: id === "a" ? "owner" : "agent",
          actions: id === "a" ? ["refund_order", "reply_review"] : ["reply_review"],
        }),
      },
    });
    show(profile());
    await waitFor(() => expect(out()).toBe("authenticated refund=true reply=true"));
    expect(callerHolds("order:refund")).toBe(true);

    await act(() => switchWorkspace("b"));
    await waitFor(() => expect(out()).toBe("authenticated refund=false reply=true"));
    expect(callerHolds("order:refund")).toBe(false);
    expect(useWorkspaceStore.getState().grants?.role).toBe("agent");
  });

  it("reads a session's own allowed actions through the same mapping", async () => {
    show(profile({ actions: ["reply_review"] }));
    await waitFor(() => expect(out()).toBe("authenticated refund=false reply=true"));
  });

  it("leaves the session alone without the context", async () => {
    show(profile({ roles: ["member"] }));
    await waitFor(() => expect(out()).toBe("authenticated refund=true reply=true"));
    expect(useWorkspaceStore.getState().status).toBe("idle");
  });
});
