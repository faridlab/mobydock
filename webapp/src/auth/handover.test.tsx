import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * The hand-over between two workspaces' admins: the code rides the address's fragment, is taken out of it on
 * arrival, and is traded for this admin's own token before the session is checked.
 */
const { handover, adapter } = vi.hoisted(() => ({
  handover: {
    create: vi.fn<(http: unknown, target: string) => Promise<string>>(),
    redeem: vi.fn<(http: unknown, code: string) => Promise<string>>(),
  },
  adapter: { session: {} as Partial<SessionAdapter> },
}));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { handoverUrl, openSignedIn, resetStartupHandover, takeHandoverCode } = await import(
  "./handover"
);
const { AuthProvider, useAuth } = await import("./AuthProvider");
const { tokenStore } = await import("./tokenStore");

beforeEach(() => {
  handover.create.mockReset();
  handover.redeem.mockReset();
  adapter.session = {
    name: "test",
    refresh: "none",
    profile: async () => ({
      id: "u1",
      name: "Alex",
      email: "a@b.c",
      roles: ["member"],
      permissions: [],
    }),
    handover,
  };
});

afterEach(() => {
  cleanup();
  resetStartupHandover();
  tokenStore.clear();
  window.history.replaceState(null, "", "/");
});

describe("handoverUrl", () => {
  it("puts the code in the fragment, replacing any there", () => {
    expect(handoverUrl("https://admin.b.example/#old", "a b")).toBe(
      "https://admin.b.example/#handover=a%20b",
    );
  });
});

describe("takeHandoverCode", () => {
  it("takes the code out of the address and keeps the rest of it", () => {
    window.history.replaceState(null, "", "/orders?page=2#handover=c0de&tab=lines");
    expect(takeHandoverCode()).toBe("c0de");
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      "/orders?page=2#tab=lines",
    );
  });

  it("answers nothing and leaves the address alone without a code", () => {
    window.history.replaceState(null, "", "/orders#tab=lines");
    expect(takeHandoverCode()).toBeNull();
    expect(window.location.hash).toBe("#tab=lines");
  });
});

describe("openSignedIn", () => {
  it("asks for a code for the workspace at the click, and opens the admin with it", async () => {
    handover.create.mockResolvedValue("c0de");
    const go = vi.fn();
    await openSignedIn("https://admin.b.example/", "tenant-b", go);
    expect(handover.create).toHaveBeenCalledWith(expect.anything(), "tenant-b");
    expect(go).toHaveBeenCalledWith("https://admin.b.example/#handover=c0de");
  });

  it("opens a plain link when the code cannot be had", async () => {
    handover.create.mockRejectedValue(new Error("404"));
    const go = vi.fn();
    await openSignedIn("https://admin.b.example/", "tenant-b", go);
    expect(go).toHaveBeenCalledWith("https://admin.b.example/");
  });

  it("opens a plain link where the backend hands no sign-in over", async () => {
    adapter.session = { ...adapter.session, handover: undefined };
    const go = vi.fn();
    await openSignedIn("https://admin.b.example/", "tenant-b", go);
    expect(go).toHaveBeenCalledWith("https://admin.b.example/");
  });
});

function Status() {
  const { status, user } = useAuth();
  return <p>{`${status}:${user?.email ?? "-"}`}</p>;
}

const renderAuth = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Status />
      </AuthProvider>
    </QueryClientProvider>,
  );

describe("arriving with a hand-over code", () => {
  it("trades the code for this admin's own token, signed in, and takes it out of the address", async () => {
    handover.redeem.mockResolvedValue("2|xyz");
    window.history.replaceState(null, "", "/#handover=c0de");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:a@b.c")).toBeTruthy());
    expect(handover.redeem).toHaveBeenCalledWith(expect.anything(), "c0de");
    expect(tokenStore.getAccess()).toBe("2|xyz");
    expect(window.location.hash).toBe("");
    expect(handover.redeem).toHaveBeenCalledTimes(1);
  });

  it("takes the code out of the address while rendering, before anything below it reads the address", async () => {
    handover.redeem.mockResolvedValue("2|xyz");
    window.history.replaceState(null, "", "/orders#handover=c0de");
    let seen = "unread";
    function Reader() {
      // Read during the first render, as a router created on first render reads it.
      if (seen === "unread") seen = window.location.hash;
      return null;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Reader />
        </AuthProvider>
      </QueryClientProvider>,
    );
    expect(seen).toBe("");
    await waitFor(() => expect(tokenStore.getAccess()).toBe("2|xyz"));
  });

  it("keeps the session it had when the code is refused", async () => {
    handover.redeem.mockRejectedValue(new Error("422"));
    tokenStore.set("1|kept");
    window.history.replaceState(null, "", "/#handover=used");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:a@b.c")).toBeTruthy());
    expect(tokenStore.getAccess()).toBe("1|kept");
  });
});
