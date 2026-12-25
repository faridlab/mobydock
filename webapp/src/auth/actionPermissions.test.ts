import { afterEach, describe, expect, it } from "vitest";
import {
  grantedPermissions,
  permissionsFromActions,
  setActionPermissions,
} from "./actionPermissions";

/**
 * A service that answers allowed actions by name rather than `entity:action` permissions: the product's mapping turns
 * them into the permissions `can()` reads, and a name the mapping does not know stays usable as written.
 */
afterEach(() => setActionPermissions(null));

describe("permissions from allowed actions", () => {
  it("takes each action as a permission when no mapping is set", () => {
    expect(permissionsFromActions(["reply_review", "refund_order"])).toEqual([
      "reply_review",
      "refund_order",
    ]);
  });

  it("maps names to one or several permissions, and keeps an unnamed action as written", () => {
    setActionPermissions({
      reply_review: "review:update",
      refund_order: ["order:refund", "payment:create"],
    });
    expect(permissionsFromActions(["reply_review", "refund_order", "export_csv"])).toEqual([
      "review:update",
      "order:refund",
      "payment:create",
      "export_csv",
    ]);
  });

  it("accepts a function for a naming rule, without repeats", () => {
    setActionPermissions((actions) => actions.map((a) => a.replace(".", ":")));
    expect(permissionsFromActions(["orders.refund", "orders.refund", "reviews.reply"])).toEqual([
      "orders:refund",
      "reviews:reply",
    ]);
  });

  it("joins permissions and mapped actions, and stays absent when the service sent neither", () => {
    setActionPermissions({ reply_review: "review:update" });
    expect(grantedPermissions(undefined, undefined)).toBeUndefined();
    expect(grantedPermissions([], undefined)).toEqual([]);
    expect(grantedPermissions(["product:read"], ["reply_review"])).toEqual([
      "product:read",
      "review:update",
    ]);
    expect(grantedPermissions(undefined, [])).toEqual([]);
  });
});
