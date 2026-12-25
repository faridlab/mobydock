import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenStore } from "@/auth/tokenStore";
import { tryRefresh } from "./client";

/**
 * A reload restores the session through the refresh cookie. Where the tenant is
 * named by VITE_TENANT_SLUG rather than the host (a dev machine), that call
 * must carry the tenant too, or the API answers 401 and the reload signs out.
 */
describe("tryRefresh", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("names the tenant on the refresh call", async () => {
    vi.stubEnv("VITE_TENANT_SLUG", "hrperf");
    tokenStore.set("old-access");
    const seen: Headers[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(req.headers);
        return new Response(JSON.stringify({ accessToken: "new" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    expect(await tryRefresh()).toBe("ok");
    expect(seen[0]?.get("x-tenant-slug")).toBe("hrperf");
    expect(tokenStore.getAccess()).toBe("new");
  });
});
