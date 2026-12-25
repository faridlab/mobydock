import { describe, expect, it } from "vitest";
import { hasPermission, holdsPermission, runsModule } from "./rbac";

/** The grant vocabulary the backend actually issues, pinned shape by shape. */
describe("hasPermission", () => {
  it("matches an exact grant", () => {
    expect(hasPermission(new Set(["user:write"]), "user:write")).toBe(true);
    expect(hasPermission(new Set(["user:write"]), "user:read")).toBe(false);
  });

  it("lets the superuser grant *:* through everything", () => {
    // The defect this pins: root carries *:* and used to fail every exact
    // lookup, emptying every can()-built menu for the one account that can
    // do anything.
    const root = new Set(["*:*"]);
    expect(hasPermission(root, "invoice:read")).toBe(true);
    expect(hasPermission(root, "order:write")).toBe(true);
  });

  it("honours a resource wildcard", () => {
    expect(hasPermission(new Set(["invoice:*"]), "invoice:read")).toBe(true);
    expect(hasPermission(new Set(["invoice:*"]), "order:read")).toBe(false);
  });

  it("honours an action wildcard", () => {
    expect(hasPermission(new Set(["*:read"]), "invoice:read")).toBe(true);
    expect(hasPermission(new Set(["*:read"]), "invoice:write")).toBe(false);
  });

  it("keeps an empty set closed", () => {
    // The absent-vs-empty rule lives in `holdsPermission`, not here:
    // a set that has entries grants nothing by wildcard accident.
    expect(hasPermission(new Set(["other:thing"]), "invoice:read")).toBe(false);
  });
});

describe("holdsPermission: a permission list the service sent, or none", () => {
  it("is permissive for a role-holder when the service sent NO list (an older service)", () => {
    expect(holdsPermission(["member"], undefined, "product:read")).toBe(true);
    expect(holdsPermission(["member"], undefined, "product:purge")).toBe(true);
  });

  it("denies a session with no list and no role", () => {
    expect(holdsPermission([], undefined, "product:read")).toBe(false);
  });

  it("denies everything on a list that is PRESENT but empty, whatever roles are held", () => {
    expect(holdsPermission(["manager"], new Set<string>(), "product:read")).toBe(false);
    expect(holdsPermission([], new Set<string>(), "product:read")).toBe(false);
  });

  it("grants exactly what a present list names, wildcards included, whatever the roles", () => {
    const listed = new Set(["product:read", "order:*"]);
    expect(holdsPermission([], listed, "product:read")).toBe(true);
    expect(holdsPermission(["owner"], listed, "product:update")).toBe(false);
    expect(holdsPermission([], listed, "order:ship")).toBe(true);
    // A raw backend spelling is just another string in the set.
    expect(holdsPermission([], new Set(["commerce.orders.ship"]), "commerce.orders.ship")).toBe(
      true,
    );
  });
});

describe("runsModule: the modules a store runs, or none named", () => {
  it("filters nothing when the session names no contexts", () => {
    expect(runsModule(undefined, "commerce")).toBe(true);
  });

  it("never filters an unnamed module", () => {
    expect(runsModule(["commerce"], undefined)).toBe(true);
    expect(runsModule([], "")).toBe(true);
  });

  it("keeps a module the store runs and drops one it does not, ignoring case", () => {
    expect(runsModule(["commerce", "content"], "Commerce")).toBe(true);
    expect(runsModule(["commerce", "content"], "payments")).toBe(false);
    // A store that runs nothing named drops every named module.
    expect(runsModule([], "commerce")).toBe(false);
  });
});
