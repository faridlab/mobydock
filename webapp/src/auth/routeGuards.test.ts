import { describe, expect, it } from "vitest";
import {
  assertMayOpen,
  type GuardContext,
  mayOpen,
  requirePermission,
  unavailableModuleOf,
} from "./routeGuards";

const context = (held: string[], modules?: string[]): GuardContext => ({
  auth: {
    can: (p) => held.includes(p),
    runs: modules ? (m) => !m || modules.includes(m) : undefined,
  },
});

/** What `beforeLoad` throws, if anything: TanStack's not-found is a thrown object marked `isNotFound`. */
const thrown = (fn: () => void): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
};

describe("route guards", () => {
  it("lets a caller through who holds the permission, and one for a screen that names none", () => {
    expect(mayOpen(context(["a:view"]), "a:view")).toBe(true);
    expect(mayOpen(context([]))).toBe(true);
  });

  it("throws not-found at a caller without the permission", () => {
    const e = thrown(() => assertMayOpen(context([]), "a:view"));
    expect(e).toMatchObject({ isNotFound: true });
  });

  it("throws not-found when the store does not run the module, and filters nothing when it names none", () => {
    expect(
      thrown(() => assertMayOpen(context(["a:view"], ["commerce"]), "a:view", "payments")),
    ).toMatchObject({
      isNotFound: true,
    });
    expect(thrown(() => assertMayOpen(context(["a:view"]), "a:view", "payments"))).toBeUndefined();
  });

  it("is a beforeLoad: requirePermission(permission, module) reads the router context", () => {
    const guard = requirePermission("a:view", "payments");
    expect(thrown(() => guard({ context: context(["a:view"], ["payments"]) }))).toBeUndefined();
    expect(thrown(() => guard({ context: context([], ["payments"]) }))).toMatchObject({
      isNotFound: true,
    });
  });

  it("names the module on the not-found it throws for a module the store does not run, and only then", () => {
    const off = thrown(() =>
      assertMayOpen(context(["a:view"], ["commerce"]), "a:view", "payments"),
    );
    expect(unavailableModuleOf((off as { data?: unknown }).data)).toBe("payments");
    // The module is said even to a caller who lacks the permission: the screen is not there for anyone.
    const both = thrown(() => assertMayOpen(context([], ["commerce"]), "a:view", "payments"));
    expect(unavailableModuleOf((both as { data?: unknown }).data)).toBe("payments");
    // A missing permission in a store that runs the module stays a plain not-found.
    const plain = thrown(() => assertMayOpen(context([], ["payments"]), "a:view", "payments"));
    expect(unavailableModuleOf((plain as { data?: unknown }).data)).toBeUndefined();
    expect(unavailableModuleOf(undefined)).toBeUndefined();
  });
});
