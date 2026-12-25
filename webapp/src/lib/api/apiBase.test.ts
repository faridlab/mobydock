import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The deployed image leaves VITE_API_BASE_URL empty: it is served on the
 * tenant's own host and calls the API on that origin. Every call must then
 * resolve against the origin root — not against the page, or a call made from
 * `/app/login` goes to `/app/api/v1/…` and a nested route cannot sign in.
 */
describe("an empty API base", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    window.history.replaceState({}, "", "/");
  });

  it("sends calls from a nested page to the origin's /api", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    window.history.replaceState({}, "", "/app/login");
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        urls.push(req.url);
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const { api, API_BASE_URL } = await import("./client");
    await api.post("api/v1/auth/login", { json: {} }).json();
    expect(API_BASE_URL).toBe(window.location.origin);
    expect(urls).toEqual([`${window.location.origin}/api/v1/auth/login`]);
  });
});
