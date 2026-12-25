import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SessionProfile } from "@/lib/api/adapters/types";
import { chosenLocale, getLocale, resetI18n } from "@/lib/i18n/core";
import { queryClient } from "@/lib/query/queryClient";

/**
 * The language saved on the account: it is adopted when the session is read, and a pick in the Language menu
 * is saved there, while the browser's own copy stays the fast path.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { accountLocale, applyAccountLocale, saveAccountLocale } = await import("./accountLocale");
const { AuthProvider, useAuth } = await import("./AuthProvider");
const { tokenStore } = await import("./tokenStore");

const profile = (extra: Partial<SessionProfile> = {}): SessionProfile => ({
  id: "u1",
  name: "Alex",
  email: "a@b.c",
  roles: ["member"],
  permissions: [],
  ...extra,
});

beforeEach(() => {
  adapter.session = { name: "test", refresh: "none", profile: async () => profile() };
});

afterEach(() => {
  cleanup();
  tokenStore.clear();
  resetI18n();
});

describe("the language an account names", () => {
  it("is a shipped language, or nothing", () => {
    expect(accountLocale("id")).toBe("id");
    expect(accountLocale("en")).toBe("en");
    expect(accountLocale("fr")).toBeNull();
    expect(accountLocale(null)).toBeNull();
    expect(accountLocale(undefined)).toBeNull();
  });

  it("wins over this browser's own copy, which is rewritten to match", () => {
    localStorage.setItem("bb.locale", "en");
    applyAccountLocale("id");
    expect(getLocale()).toBe("id");
    expect(chosenLocale()).toBe("id");
  });

  it("leaves the browser's choice alone when the account names none, or one the app does not ship", () => {
    localStorage.setItem("bb.locale", "id");
    applyAccountLocale("id");
    applyAccountLocale(null);
    applyAccountLocale("fr");
    expect(getLocale()).toBe("id");
    expect(chosenLocale()).toBe("id");
  });
});

describe("saving a pick on the account", () => {
  it("sends the language to the session adapter", async () => {
    const saveLocale = vi.fn().mockResolvedValue(undefined);
    adapter.session = { ...adapter.session, saveLocale };
    await saveAccountLocale("id");
    expect(saveLocale).toHaveBeenCalledWith(expect.anything(), "id");
  });

  it("keeps quiet when the service refuses or cannot be reached", async () => {
    const saveLocale = vi.fn().mockRejectedValue(new Error("offline"));
    adapter.session = { ...adapter.session, saveLocale };
    await expect(saveAccountLocale("id")).resolves.toBeUndefined();
    expect(saveLocale).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a backend that keeps no language on the account", async () => {
    await expect(saveAccountLocale("id")).resolves.toBeUndefined();
  });
});

function Who() {
  const { status, user } = useAuth();
  const saved = user?.locale === undefined ? "none" : String(user.locale);
  return <p>{`${status}:${saved}`}</p>;
}

const renderAuth = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Who />
      </AuthProvider>
    </QueryClientProvider>,
  );

describe("reading the session", () => {
  it("adopts the account's language over the browser's, and exposes it on the user", async () => {
    localStorage.setItem("bb.locale", "en");
    adapter.session = { ...adapter.session, profile: async () => profile({ locale: "id" }) };
    tokenStore.set("tok");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:id")).toBeTruthy());
    expect(getLocale()).toBe("id");
    expect(chosenLocale()).toBe("id");
  });

  it("keeps the browser's language when the account has none saved", async () => {
    localStorage.setItem("bb.locale", "id");
    adapter.session = { ...adapter.session, profile: async () => profile({ locale: null }) };
    tokenStore.set("tok");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:null")).toBeTruthy());
    expect(chosenLocale()).toBe("id");
  });

  it("shows no account language for a backend that exposes none", async () => {
    tokenStore.set("tok");
    renderAuth();
    await waitFor(() => expect(screen.getByText("authenticated:none")).toBeTruthy());
  });
});
