import { describe, expect, it } from "vitest";
import { isPublicPage } from "./publicPages";

describe("isPublicPage", () => {
  it.each([
    "/login",
    "/accept-invite",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/accept-invite/",
  ])("%s is a screen before sign-in", (path) => {
    expect(isPublicPage(path)).toBe(true);
  });

  it.each(["/", "/settings/members", "/sales/order", "/accept-invite-not"])(
    "%s is inside the app",
    (path) => {
      expect(isPublicPage(path)).toBe(false);
    },
  );

  it("reads the address under the prefix the app is served at", () => {
    expect(isPublicPage("/admin/accept-invite", "/admin/")).toBe(true);
    expect(isPublicPage("/admin/login", "/admin")).toBe(true);
    expect(isPublicPage("/admin/sales/order", "/admin/")).toBe(false);
    expect(isPublicPage("/admin/", "/admin/")).toBe(false);
  });

  it("ignores a relative base", () => {
    expect(isPublicPage("/login", "./")).toBe(true);
  });
});
