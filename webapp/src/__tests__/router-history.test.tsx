import { afterEach, describe, expect, it } from "vitest";
import { appHref, appPathname, resetRouterHistory, setRouterHistory } from "@/lib/routerHistory";
import { buildRouter } from "@/router";

const ctx = { auth: { isAuthenticated: () => false, can: () => false } };

afterEach(() => {
  resetRouterHistory();
  window.history.replaceState(null, "", "/");
});

describe("how addresses are written", () => {
  it("are plain paths by default", () => {
    const router = buildRouter(ctx, "/");
    expect(router.history.createHref("/orders/12")).toBe("/orders/12");
    expect(appPathname({ pathname: "/orders/12", hash: "" })).toBe("/orders/12");
  });

  it("go after a # for a host with no fallback, and the app reads its path from there", async () => {
    setRouterHistory("hash");
    window.history.replaceState(null, "", "/#/login");
    const router = buildRouter(ctx, "/");
    expect(router.history.createHref("/orders/12")).toBe("/#/orders/12");
    await router.load();
    expect(router.state.location.pathname).toBe("/login");
    expect(appPathname({ pathname: "/", hash: "#/reset-password?token=x" })).toBe(
      "/reset-password",
    );
  });

  it("give a plain link to the app's own path the same form, and leave other addresses alone", () => {
    expect(appHref("/orders")).toBe("/orders");
    setRouterHistory("hash");
    expect(appHref("/orders")).toBe("#/orders");
    expect(appHref("https://example.com/x")).toBe("https://example.com/x");
    expect(appHref("//cdn.example.com/a")).toBe("//cdn.example.com/a");
    expect(appHref("tel:0812")).toBe("tel:0812");
  });
});
