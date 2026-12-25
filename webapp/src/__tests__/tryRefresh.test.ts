import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The refresh token is an httpOnly cookie the browser keeps and the page can
 * never read. tryRefresh therefore sends nothing of its own: an empty POST with
 * credentials included, so the cookie rides along, and it keeps only the access
 * token that comes back.
 *
 * Its tri-state result is what keeps offline sessions alive:
 * - HTTP rejection ("invalid") → the access token is dropped.
 * - Network failure ("network") → the access token is RETAINED and the session
 *   continues from cache (the old boolean version cleared it — the
 *   offline-logout bug).
 * - Server error (5xx) → "network" too: the server answered but is unhealthy
 *   (restart, gateway blip), which is not a dead session.
 * ky sits on global fetch, so mocking fetch covers every path.
 */

async function freshClient() {
  vi.resetModules();
  const tokenMod = await import("@/auth/tokenStore");
  const clientMod = await import("@/lib/api/client");
  // The reset dropped the loaded words too: the client's own copy of them is fetched before a test reads a message.
  await (await import("@/lib/i18n/core")).localeReady();
  return { tokenStore: tokenMod.tokenStore, tryRefresh: clientMod.tryRefresh, api: clientMod.api };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe("tryRefresh", () => {
  it("asks with the cookie alone: an empty POST with credentials included", async () => {
    const { tryRefresh } = await freshClient();
    const seen: Request[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(req);
        return json({ accessToken: "new-a" });
      }),
    );
    expect(await tryRefresh()).toBe("ok");
    const req = seen[0];
    expect(req?.method).toBe("POST");
    expect(req?.url).toMatch(/\/api\/v1\/auth\/refresh$/);
    expect(req?.credentials).toBe("include");
    // The service refuses any body on the cookie lane ("Invalid request body").
    expect(await req?.text()).toBe("");
  });

  it("posts where the session adapter mounts the auth router and reads a snake_case access token", async () => {
    const { tryRefresh, tokenStore } = await freshClient();
    const { setBackboneSignInBase } = await import("@/lib/api/adapters");
    setBackboneSignInBase("auth");
    const seen: Request[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(req);
        return json({ access_token: "snake-a", expires_in: 900 });
      }),
    );
    expect(await tryRefresh()).toBe("ok");
    expect(seen[0]?.url).toMatch(/\/auth\/refresh$/);
    expect(seen[0]?.url).not.toMatch(/api\/v1/);
    expect(tokenStore.getAccess()).toBe("snake-a");
  });

  it("success → 'ok', the access token kept in memory and nothing written to storage", async () => {
    const { tokenStore, tryRefresh } = await freshClient();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ accessToken: "new-a" })));
    expect(await tryRefresh()).toBe("ok");
    expect(tokenStore.getAccess()).toBe("new-a");
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("server rejection (401) → 'invalid' and the access token dropped", async () => {
    const { tokenStore, tryRefresh } = await freshClient();
    tokenStore.set("old-access");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(json({ message: "Missing refresh token" }, 401)),
    );
    expect(await tryRefresh()).toBe("invalid");
    expect(tokenStore.getAccess()).toBeNull();
  });

  it("a rejection leaves the cached profile for the caller to decide on", async () => {
    // A reopened tab with no cookie is answered 401 too; that is "not signed
    // in", not a revoked session, so the refresh itself must not wipe the warm
    // profile the next sign-in will use.
    const { tokenStore, tryRefresh } = await freshClient();
    // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
    tokenStore.setCachedUser({ id: "u1", permissions: new Set() } as any);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ message: "Missing" }, 401)));
    expect(await tryRefresh()).toBe("invalid");
    expect(tokenStore.getCachedUser()?.id).toBe("u1");
  });

  it("a 200 without an access token → 'invalid', never a session with no bearer", async () => {
    const { tokenStore, tryRefresh } = await freshClient();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ success: true, data: [] })));
    expect(await tryRefresh()).toBe("invalid");
    expect(tokenStore.getAccess()).toBeNull();
  });

  it("server error (5xx) → 'network' and the access token retained", async () => {
    const { tokenStore, tryRefresh } = await freshClient();
    tokenStore.set("old-access");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("bad gateway", { status: 502, headers: { "content-type": "text/plain" } }),
        ),
    );
    expect(await tryRefresh()).toBe("network");
    expect(tokenStore.getAccess()).toBe("old-access");
  });

  it("network failure → 'network' and the access token retained (offline session)", async () => {
    const { tokenStore, tryRefresh } = await freshClient();
    tokenStore.set("old-access");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("failed to fetch")));
    expect(await tryRefresh()).toBe("network");
    expect(tokenStore.getAccess()).toBe("old-access");
  });
});

describe("a rate limit (429) on the calls a session stands on", () => {
  async function busyClient() {
    const c = await freshClient();
    const clientMod = await import("@/lib/api/client");
    clientMod.setBackoffDelays([0, 0]);
    return { ...c, client: clientMod };
  }
  const tooMany = () => json({ message: "Too Many Attempts." }, 429);

  it("asks again after a 429 and keeps the session when the service then answers", async () => {
    const { tokenStore, tryRefresh } = await busyClient();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValue(json({ accessToken: "new-a" }));
    vi.stubGlobal("fetch", fetch);
    expect(await tryRefresh()).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(tokenStore.getAccess()).toBe("new-a");
  });

  it("→ 'busy' when the service keeps answering 429: the token kept and the page told once", async () => {
    const { tokenStore, tryRefresh, client } = await busyClient();
    tokenStore.set("old-access");
    const told = vi.fn();
    window.addEventListener(client.TOO_MANY_REQUESTS_EVENT, told);
    const fetch = vi.fn().mockImplementation(async () => tooMany());
    vi.stubGlobal("fetch", fetch);
    expect(await tryRefresh()).toBe("busy");
    // The first try and one more per wait.
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(tokenStore.getAccess()).toBe("old-access");
    expect(told).toHaveBeenCalledTimes(1);
    window.removeEventListener(client.TOO_MANY_REQUESTS_EVENT, told);
  });

  it("never waits out a long Retry-After: the session goes on rather than hold the page", async () => {
    const { tryRefresh } = await busyClient();
    const fetch = vi.fn().mockImplementation(
      async () =>
        new Response("{}", {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "60" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const started = Date.now();
    expect(await tryRefresh()).toBe("busy");
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("says a 429 calmly, whatever the service sent with it", async () => {
    const { client } = await busyClient();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html>Terlalu banyak</html>", {
          status: 429,
          headers: { "content-type": "text/html" },
        }),
      ),
    );
    const err = await client.api.get("api/v1/anything").catch((e) => client.toApiError(e));
    expect(err).toMatchObject({ status: 429 });
    expect((err as Error).message).toMatch(/too many requests/i);
  });

  it("waits only for a 429: any other failure is thrown at once", async () => {
    const { client } = await busyClient();
    let calls = 0;
    await expect(
      client.withBackoff(async () => {
        calls += 1;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });
});

describe("api transport", () => {
  it("includes credentials, so the browser stores the cookie a sign-in sets", async () => {
    // A cross-origin response may only set a cookie when the request was sent
    // with credentials; without it the login succeeds and the reload signs out.
    const { api } = await freshClient();
    const seen: Request[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(req);
        return json({ accessToken: "a" });
      }),
    );
    await api.post("api/v1/auth/login", { json: { email: "e", password: "p" } }).json();
    expect(seen[0]?.credentials).toBe("include");
  });
});
