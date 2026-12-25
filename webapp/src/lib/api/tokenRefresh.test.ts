import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter } from "@/lib/api/adapters/types";

/**
 * A backend that keeps one bearer token and trades it for a new one (`refresh: "token"`): the kept token is sent as
 * the bearer to the session's `exchange`, and the answer replaces it. A refused trade ends the session; an
 * unreachable service keeps it.
 */
const { adapter } = vi.hoisted(() => ({
  adapter: { session: { refresh: "token" } as Partial<SessionAdapter> },
}));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "same-origin", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { tryRefresh } = await import("./client");
const { tokenStore } = await import("@/auth/tokenStore");

afterEach(() => {
  tokenStore.clear();
  vi.unstubAllGlobals();
});

describe("tryRefresh with a token that is traded", () => {
  it("sends the kept token as the bearer and keeps the one it is traded for", async () => {
    let bearer: string | null = null;
    adapter.session = {
      refresh: "token",
      async exchange(http) {
        return http
          .post("api/v1/auth/refresh")
          .json<{ token: string }>()
          .then((r) => r.token);
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        bearer = req.headers.get("authorization");
        return new Response(JSON.stringify({ token: "next" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    tokenStore.set("old");
    expect(await tryRefresh()).toBe("ok");
    expect(bearer).toBe("Bearer old");
    expect(tokenStore.getAccess()).toBe("next");
  });

  it("ends the session when the service refuses the trade, and keeps it when the service is unreachable", async () => {
    adapter.session = {
      refresh: "token",
      exchange: (http) => http.post("api/v1/auth/refresh").text(),
    };
    tokenStore.set("old");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    expect(await tryRefresh()).toBe("invalid");
    expect(tokenStore.getAccess()).toBeNull();

    tokenStore.set("old");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await tryRefresh()).toBe("network");
    expect(tokenStore.getAccess()).toBe("old");
  });

  it("has no session to restore without a kept token", async () => {
    const exchange = vi.fn();
    adapter.session = { refresh: "token", exchange };
    expect(await tryRefresh()).toBe("invalid");
    expect(exchange).not.toHaveBeenCalled();
  });
});
