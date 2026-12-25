import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { offlinePage } from "./offlinePage";

/** What the service worker's caches hold, by address. */
function stubCaches(pages: Record<string, string>) {
  vi.stubGlobal("caches", {
    open: async () => ({
      keys: async () => Object.keys(pages),
      match: async (key: string) => new Response(pages[key]),
    }),
    match: async (key: string) => (key === "offline.html" ? new Response("neutral") : undefined),
  });
}

describe("the page shown when a page cannot be fetched", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the last page the server sent, so it wears the brand the server wrote into it", async () => {
    stubCaches({ "/admin/": "Acme, older", "/admin/orders": "Acme" });

    expect(await (await offlinePage()).text()).toBe("Acme");
  });

  it("is a page naming no product before the server has sent one", async () => {
    stubCaches({});

    expect(await (await offlinePage()).text()).toBe("neutral");
  });

  it("names no product", () => {
    const html = readFileSync(path.resolve(__dirname, "../public/offline.html"), "utf8");

    expect(html).not.toMatch(/backbone|<link|<img/i);
  });
});
