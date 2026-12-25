import { afterEach, describe, expect, it } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { listing } from "@/test/fixtures";
import { editableFieldsOf, whyReadOnly } from "./editability";
import {
  callerCanRead,
  callerMay,
  defaultPermissions,
  permissionFor,
  permissionIn,
} from "./permissions";
import type { AnyResourceDescriptor } from "./types";

afterEach(() => setCallerGrants(null));

const holding = (...permissions: string[]) =>
  setCallerGrants({ roles: ["staff"], permissions: new Set(permissions) });

/** The fixture listing with the generated per-action permissions, the way `buildResources` gives them. */
const gated = (over: Partial<AnyResourceDescriptor> = {}): AnyResourceDescriptor => ({
  ...listing,
  permissions: defaultPermissions("listing"),
  ...over,
});

describe("the permission an action needs", () => {
  it("defaults to the entity's own: read, create, update, delete, restore and purge", () => {
    expect(defaultPermissions("pre_order_batch")).toEqual({
      read: "pre_order_batch:read",
      create: "pre_order_batch:create",
      update: "pre_order_batch:update",
      delete: "pre_order_batch:delete",
      restore: "pre_order_batch:restore",
      purge: "pre_order_batch:purge",
    });
  });

  it("is the one a config names, with `write` standing in for create, update and restore", () => {
    const p = { read: "a:view", write: "a:edit", delete: "a:remove" };
    expect(permissionIn(p, "read")).toBe("a:view");
    expect(permissionIn(p, "create")).toBe("a:edit");
    expect(permissionIn(p, "update")).toBe("a:edit");
    expect(permissionIn(p, "restore")).toBe("a:edit");
    expect(permissionIn(p, "delete")).toBe("a:remove");
  });

  it("lets a specific action win over `write`, and purge fall back to delete", () => {
    const p = { write: "a:edit", update: "a:change", delete: "a:remove" };
    expect(permissionIn(p, "update")).toBe("a:change");
    expect(permissionIn(p, "create")).toBe("a:edit");
    expect(permissionIn(p, "purge")).toBe("a:remove");
    expect(permissionIn({ ...p, purge: "a:destroy" }, "purge")).toBe("a:destroy");
  });

  it("is nothing for a resource that names no permissions: every action is open", () => {
    expect(permissionFor(undefined, "create")).toBeUndefined();
    expect(permissionFor({}, "delete")).toBeUndefined();
    expect(callerMay({}, "delete")).toBe(true);
  });
});

describe("what the caller may do", () => {
  it("holds exactly the actions its permissions list", () => {
    holding("listing:read", "listing:update");
    const d = gated();
    expect(callerMay(d, "read")).toBe(true);
    expect(callerMay(d, "update")).toBe(true);
    expect(callerMay(d, "create")).toBe(false);
    expect(callerMay(d, "delete")).toBe(false);
    expect(callerMay(d, "purge")).toBe(false);
  });

  it("is everything for the superuser and for a role-holder whose service sent no list", () => {
    holding("*:*");
    expect(callerMay(gated(), "purge")).toBe(true);
    setCallerGrants({ roles: ["staff"] });
    expect(callerMay(gated(), "create")).toBe(true);
  });

  it("is nothing for an empty list", () => {
    holding();
    expect(callerMay(gated(), "read")).toBe(false);
  });

  it("reads a resource only with its read permission held and its module run", () => {
    setCallerGrants({
      roles: ["staff"],
      permissions: new Set(["listing:read"]),
      contexts: ["fixture_support"],
    });
    expect(callerCanRead(gated())).toBe(true);
    setCallerGrants({
      roles: ["staff"],
      permissions: new Set(["listing:read"]),
      contexts: ["other"],
    });
    expect(callerCanRead(gated())).toBe(false);
    holding("other:read");
    expect(callerCanRead(gated())).toBe(false);
    expect(callerCanRead(undefined)).toBe(false);
  });
});

describe("editing without the update permission", () => {
  it("offers no field of the resource for editing, so no cell, bulk edit or record field edits", () => {
    holding("listing:read", "listing:create");
    expect(editableFieldsOf(gated()).size).toBe(0);
    holding("listing:read", "listing:update");
    expect(editableFieldsOf(gated()).has("name")).toBe(true);
  });

  it("says why a field is read-only", () => {
    holding("listing:read");
    expect(whyReadOnly(gated(), "name")).toBe("Your role may not change this.");
  });

  it("leaves a resource that names no permissions editable", () => {
    holding("listing:read");
    expect(editableFieldsOf({ ...listing, permissions: undefined }).has("name")).toBe(true);
  });
});
