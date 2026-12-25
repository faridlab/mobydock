import { afterEach, describe, expect, it } from "vitest";
import {
  focusFor,
  focusRedirect,
  isFocusedPath,
  resetFocusedRoles,
  setFocusedRoles,
} from "./focus";

afterEach(resetFocusedRoles);

describe("focusFor", () => {
  it("holds nobody to a screen until the product names a focused role", () => {
    expect(focusFor(["driver"])).toBeNull();
  });

  it("holds a person to the screen of their only role", () => {
    setFocusedRoles({ driver: { path: "/my-work" } });
    expect(focusFor(["driver"])).toEqual({ path: "/my-work" });
  });

  it("keeps the whole shell for a person who also holds a working role", () => {
    setFocusedRoles({ driver: { path: "/my-work" } });
    expect(focusFor(["driver", "staff"])).toBeNull();
    expect(focusFor(["staff"])).toBeNull();
  });

  it("holds nobody without a role", () => {
    setFocusedRoles({ driver: { path: "/my-work" } });
    expect(focusFor([])).toBeNull();
    expect(focusFor(undefined)).toBeNull();
  });

  it("takes the first focused role when a person holds several", () => {
    setFocusedRoles({ a: { path: "/a" }, b: { path: "/b" } });
    expect(focusFor(["b", "a"])).toEqual({ path: "/b" });
  });
});

describe("isFocusedPath", () => {
  it("accepts the screen and what is under it, never a sibling that shares a prefix", () => {
    const focus = { path: "/my-work" };
    expect(isFocusedPath(focus, "/my-work")).toBe(true);
    expect(isFocusedPath(focus, "/my-work/42")).toBe(true);
    expect(isFocusedPath(focus, "/my-work-more")).toBe(false);
    expect(isFocusedPath(focus, "/orders")).toBe(false);
  });
});

describe("focusRedirect", () => {
  it("sends a focused person from any other address to their screen, and leaves them on it", () => {
    const focus = { path: "/my-work" };
    expect(focusRedirect(focus, "/")).toBe("/my-work");
    expect(focusRedirect(focus, "/orders/order/7")).toBe("/my-work");
    expect(focusRedirect(focus, "/my-work")).toBeNull();
    expect(focusRedirect(focus, "/my-work/42")).toBeNull();
  });

  it("sends nobody anywhere when the person is not focused", () => {
    expect(focusRedirect(null, "/orders")).toBeNull();
  });
});
