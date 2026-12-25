import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * How long a session lives. The credential is an httpOnly cookie the page never sees, so a cold start with no
 * access token asks the service once, and what comes back decides:
 *
 *   refresh ok                       the session resumes (a reload)
 *   refresh refused                  signed out, and the cached profile is kept (a reopened browser is answered the same)
 *   unreachable or busy, profile     a session restored from the cache
 *   reconnect, refresh refused       signed out, so a restored session never becomes an online one with no credential
 *
 * Signing out ends the session at the service and clears what the device kept.
 */
const tryRefresh = vi.fn();
const service = vi.hoisted(() => ({ login: vi.fn(), logout: vi.fn(), profile: vi.fn() }));

vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  tryRefresh: () => tryRefresh(),
}));
vi.mock("@/lib/api/adapters", () => ({
  session: { name: "test", refresh: "cookie", ...service },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

// IndexedDB is absent in jsdom: the store under the persister is stubbed and the persister itself stays real,
// because which key a teardown deletes is the point.
const removed = vi.fn().mockResolvedValue(undefined);
vi.mock("idb-keyval", () => ({
  get: vi.fn().mockResolvedValue(undefined),
  set: vi.fn().mockResolvedValue(undefined),
  del: (key: string) => removed(key),
}));

const { AuthProvider, useAuth } = await import("@/auth/AuthProvider");
const { tokenStore } = await import("@/auth/tokenStore");
const { createQueryPersister } = await import("@/lib/query/persister");
const { ApiError } = await import("@/lib/api/client");
const { useUndoJournal } = await import("@/crud/undoJournal");
const { usePanel } = await import("@/shell/panel");
const { useRecents, noteRecord } = await import("@/shell/recents");

function Probe() {
  const { status, user, logout, login } = useAuth();
  return (
    <>
      <output data-testid="status">{`${status}:${user?.id ?? "-"}`}</output>
      <button type="button" onClick={() => void logout()}>
        out
      </button>
      <button type="button" onClick={() => void login("e@x.id", "pw", true)}>
        in-keep
      </button>
      <button type="button" onClick={() => void login("e@x.id", "pw", false)}>
        in-once
      </button>
    </>
  );
}

const start = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
const settled = () => screen.getByTestId("status").textContent;
const reaches = (state: string) => waitFor(() => expect(settled()).toBe(state));

const PROFILE = { id: "u1", name: "Tester", email: "t@example.test", roles: ["admin"] };

/** A reopened tab: no access token in memory, the profile of the last sign-in cached. */
function reopenedTab() {
  tokenStore.setCachedUser({ ...PROFILE, role: "admin", permissions: new Set(["user:read"]) });
}

/** A reload the service answers with a fresh token. */
function refreshGrants() {
  tryRefresh.mockImplementation(async () => {
    tokenStore.set("fresh-access");
    return "ok";
  });
}

beforeEach(() => {
  tryRefresh.mockReset();
  service.login.mockReset().mockResolvedValue("new-access");
  service.logout.mockReset().mockResolvedValue(undefined);
  service.profile.mockReset().mockResolvedValue(PROFILE);
  removed.mockClear();
  useUndoJournal.getState().clear();
  usePanel.getState().reset();
  useRecents.getState().reset();
  tokenStore.clear(); // the access token lives in module memory across tests
  localStorage.clear();
  sessionStorage.clear();
  onlineManager.setOnline(true);
});

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe("a cold start", () => {
  it("resumes the session through the cookie", async () => {
    reopenedTab();
    refreshGrants();
    start();
    await reaches("authenticated:u1");
    expect(tryRefresh).toHaveBeenCalledTimes(1);
  });

  it("is signed out when the service knows no session, and keeps the cached profile and data", async () => {
    reopenedTab();
    tryRefresh.mockResolvedValue("invalid");
    start();
    await reaches("unauthenticated:-");
    expect(tokenStore.getCachedUser()?.id).toBe("u1");
    expect(removed).not.toHaveBeenCalled();
  });

  it.each(["network", "busy"])(
    "restores the cached session when the answer is %s",
    async (answer) => {
      reopenedTab();
      tryRefresh.mockResolvedValue(answer);
      start();
      await reaches("authenticated:u1");
      // There is no token to read a profile with: the cache is all there is until the service answers.
      expect(service.profile).not.toHaveBeenCalled();
    },
  );

  it("is signed out unreachable where nobody ever signed in", async () => {
    tryRefresh.mockResolvedValue("network");
    start();
    await reaches("unauthenticated:-");
  });

  it("keeps the cached session when the profile read fails on the server's side", async () => {
    reopenedTab();
    refreshGrants();
    service.profile.mockRejectedValue(new ApiError(503, "down"));
    start();
    await reaches("authenticated:u1");
    expect(tokenStore.getCachedUser()?.id).toBe("u1");
  });

  it("ends the session, cached profile included, when the service rejects the account", async () => {
    reopenedTab();
    refreshGrants();
    service.profile.mockRejectedValue(new ApiError(403, "deactivated"));
    start();
    await reaches("unauthenticated:-");
    expect(tokenStore.getCachedUser()).toBeNull();
    expect(tokenStore.getAccess()).toBeNull();
    expect(removed).toHaveBeenCalledWith("backbone.queryCache");
  });
});

describe("signing in", () => {
  // The cookie is httpOnly, so whether it outlives the browser is the service's to set: the choice travels
  // with the credentials.
  it.each([
    ["in-keep", true],
    ["in-once", false],
  ])("hands the keep-me-signed-in choice to the service (%s)", async (button, remember) => {
    tryRefresh.mockResolvedValue("invalid");
    start();
    await reaches("unauthenticated:-");
    fireEvent.click(screen.getByText(button));
    await reaches("authenticated:u1");
    expect(service.login.mock.calls[0]?.slice(1)).toEqual(["e@x.id", "pw", remember]);
  });
});

describe("signing out", () => {
  async function signedIn() {
    reopenedTab();
    refreshGrants();
    start();
    await reaches("authenticated:u1");
  }

  it("asks the service to end the session, then clears what the device kept", async () => {
    await signedIn();
    fireEvent.click(screen.getByText("out"));
    await reaches("unauthenticated:-");
    expect(service.logout).toHaveBeenCalledTimes(1);
    expect(tokenStore.getAccess()).toBeNull();
    expect(tokenStore.getCachedUser()).toBeNull();
    expect(removed).toHaveBeenCalledWith("backbone.queryCache");
  });

  it("clears the cache under the running app's own key", async () => {
    createQueryPersister("other.queryCache");
    try {
      await signedIn();
      fireEvent.click(screen.getByText("out"));
      await reaches("unauthenticated:-");
      expect(removed).toHaveBeenCalledWith("other.queryCache");
    } finally {
      createQueryPersister("backbone.queryCache");
    }
  });

  it("still signs out here when the service cannot be reached", async () => {
    await signedIn();
    service.logout.mockRejectedValue(new TypeError("failed to fetch"));
    fireEvent.click(screen.getByText("out"));
    await reaches("unauthenticated:-");
    expect(tokenStore.getCachedUser()).toBeNull();
  });
});

describe("reconnecting from a restored session", () => {
  async function restored() {
    reopenedTab();
    onlineManager.setOnline(false);
    tryRefresh.mockResolvedValue("network");
    start();
    await reaches("authenticated:u1");
  }

  it("signs out when the service no longer knows the session, and drops the cached data", async () => {
    await restored();
    tryRefresh.mockResolvedValue("invalid");
    onlineManager.setOnline(true);
    await reaches("unauthenticated:-");
    expect(removed).toHaveBeenCalledWith("backbone.queryCache");
  });

  it("signs out when the profile is now rejected", async () => {
    await restored();
    refreshGrants();
    service.profile.mockRejectedValue(new ApiError(403, "deactivated"));
    onlineManager.setOnline(true);
    await reaches("unauthenticated:-");
    expect(tokenStore.getCachedUser()).toBeNull();
  });
});

/** What a person's work leaves on the device besides the cached profile and data: each holds values of records. */
function work() {
  useUndoJournal.getState().remember({
    resource: "vendor",
    recordId: "v-1",
    changes: { name: { before: "Old secret", after: "New secret" } },
  });
  usePanel.getState().open("vendor", "v-1");
  usePanel.getState().setTitle("vendor:v-1", "Secret Vendor");
  noteRecord("vendor", "v-1", "Secret Vendor");
  sessionStorage.setItem("bb.pendingUploads", '[{"file":{"id":"f-1","name":"secret.jpg"}}]');
}
const onDevice = () =>
  [localStorage, sessionStorage]
    .flatMap((store) => Object.keys(store).map((key) => store.getItem(key)))
    .join("\n");
const expectWorkGone = () => {
  expect(onDevice()).not.toMatch(/secret/i);
  expect(useUndoJournal.getState().entries).toEqual([]);
  expect(usePanel.getState().tabs).toEqual([]);
  expect(useRecents.getState().items).toEqual([]);
};
const expectWorkKept = () => {
  for (const kept of ["Old secret", "Secret Vendor", "secret.jpg"])
    expect(onDevice()).toContain(kept);
  expect(useUndoJournal.getState().entries).toHaveLength(1);
};

describe("what a person's work leaves on the device", () => {
  async function working() {
    reopenedTab();
    refreshGrants();
    const view = start();
    await reaches("authenticated:u1");
    work();
    return view;
  }

  it("goes when they sign out", async () => {
    await working();
    fireEvent.click(screen.getByText("out"));
    await reaches("unauthenticated:-");
    expectWorkGone();
  });

  it("goes when the session expires while in use", async () => {
    await working();
    act(() => void window.dispatchEvent(new Event("auth:logout")));
    await reaches("unauthenticated:-");
    expectWorkGone();
  });

  it("goes when the service rejects the account on a cold start", async () => {
    reopenedTab();
    work();
    refreshGrants();
    service.profile.mockRejectedValue(new ApiError(403, "deactivated"));
    start();
    await reaches("unauthenticated:-");
    expectWorkGone();
  });

  it("stays through a reload", async () => {
    (await working()).unmount();
    start();
    await reaches("authenticated:u1");
    expectWorkKept();
  });

  it("stays while offline with the session kept", async () => {
    reopenedTab();
    work();
    tryRefresh.mockResolvedValue("network");
    start();
    await reaches("authenticated:u1");
    expectWorkKept();
  });

  // A session that was not kept past the browser leaves the device as it is, like the cached data: whose it
  // was is settled by who signs in next.
  async function lapsed() {
    (await working()).unmount();
    tokenStore.dropAccess();
    tryRefresh.mockReset().mockResolvedValue("invalid");
    start();
    await reaches("unauthenticated:-");
    expectWorkKept();
    removed.mockClear();
  }

  it("stays for the same person signing in again", async () => {
    await lapsed();
    fireEvent.click(screen.getByText("in-once"));
    await reaches("authenticated:u1");
    expectWorkKept();
    expect(removed).not.toHaveBeenCalled();
  });

  it("goes, with the cached data, when a different person signs in", async () => {
    await lapsed();
    service.profile.mockResolvedValue({ ...PROFILE, id: "u2" });
    fireEvent.click(screen.getByText("in-once"));
    await reaches("authenticated:u2");
    expectWorkGone();
    expect(removed).toHaveBeenCalledWith("backbone.queryCache");
  });

  it("goes for a different person even once the cached profile has aged out", async () => {
    await lapsed();
    localStorage.removeItem("backbone.user");
    service.profile.mockResolvedValue({ ...PROFILE, id: "u2" });
    fireEvent.click(screen.getByText("in-once"));
    await reaches("authenticated:u2");
    expectWorkGone();
  });
});
