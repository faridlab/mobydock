import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REFRESH_KEY = "backbone.refresh";
const USER_KEY = "backbone.user";

/** The purge runs at module load, so each test re-imports a fresh copy. */
async function freshTokenStore() {
  vi.resetModules();
  const mod = await import("@/auth/tokenStore");
  return mod.tokenStore;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("credential storage", () => {
  it("holds the access token in memory and writes no credential to web storage", async () => {
    // The refresh token is an httpOnly cookie now; nothing a script could read
    // and carry off is left in the page.
    const store = await freshTokenStore();
    store.set("access-1");
    expect(store.getAccess()).toBe("access-1");
    expect(sessionStorage.getItem(REFRESH_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
  });

  it("keeps the offline profile persistent", async () => {
    const store = await freshTokenStore();
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser({ id: "u1", permissions: new Set(["user:read"]) } as any);
    sessionStorage.clear();
    const reopened = await freshTokenStore();
    expect(reopened.getAccess()).toBeNull();
    expect(reopened.getCachedUser()?.id).toBe("u1"); // offline bootstrap input
  });
});

describe("purge of refresh tokens an earlier build stored", () => {
  it("deletes a refresh token left in either web store", async () => {
    sessionStorage.setItem(REFRESH_KEY, "tab-token");
    localStorage.setItem(REFRESH_KEY, "persistent-token");
    await freshTokenStore();
    expect(sessionStorage.getItem(REFRESH_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
  });

  it("leaves the cached profile alone", async () => {
    localStorage.setItem(REFRESH_KEY, "legacy-token");
    localStorage.setItem(USER_KEY, "existing-profile");
    await freshTokenStore();
    expect(localStorage.getItem(USER_KEY)).toBe("existing-profile");
  });
});

describe("tokenStore", () => {
  it("round-trips the cached offline profile", async () => {
    const store = await freshTokenStore();
    const user = {
      id: "u1",
      name: "Tester",
      email: "t@example.com",
      role: "admin",
      permissions: new Set(["user:read", "user:write"]),
    };
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser(user as any);
    expect(store.getCachedUser()).toEqual(user);
  });

  it("keeps a profile with no permission list without one, apart from an empty list", async () => {
    // Absent (the service sent none: permissive for a role-holder) and empty (holds nothing) must survive
    // the round trip as different answers.
    const store = await freshTokenStore();
    const sent = { id: "u1", roles: ["member"], contexts: ["commerce"], isOwner: true };
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser(sent as any);
    const absent = store.getCachedUser();
    expect(absent?.permissions).toBeUndefined();
    expect(absent?.contexts).toEqual(["commerce"]);
    expect(absent?.isOwner).toBe(true);
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser({ id: "u1", roles: [], permissions: new Set() } as any);
    expect(store.getCachedUser()?.permissions).toEqual(new Set());
  });

  it("clear() removes the access token AND the cached profile", async () => {
    // A real logout must leave nothing for a later offline bootstrap to
    // resurrect — the profile has to go too, unlike a plain tab close.
    const store = await freshTokenStore();
    store.set("a");
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser({ id: "u1" } as any);
    store.clear();
    expect(store.getAccess()).toBeNull();
    expect(store.getCachedUser()).toBeNull();
    expect(localStorage.getItem(USER_KEY)).toBeNull();
  });

  it("dropAccess() forgets the access token but keeps the profile", async () => {
    const store = await freshTokenStore();
    store.set("a");
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    store.setCachedUser({ id: "u1", permissions: new Set() } as any);
    store.dropAccess();
    expect(store.getAccess()).toBeNull();
    expect(store.getCachedUser()?.id).toBe("u1");
  });

  it("clear() also sweeps keys left by an earlier storage split", async () => {
    const store = await freshTokenStore();
    localStorage.setItem(REFRESH_KEY, "legacy");
    sessionStorage.setItem(REFRESH_KEY, "legacy");
    sessionStorage.setItem(USER_KEY, "legacy");
    store.clear();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
    expect(sessionStorage.getItem(REFRESH_KEY)).toBeNull();
    expect(sessionStorage.getItem(USER_KEY)).toBeNull();
  });
});
