import { afterEach, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { type ShellMenuEntry, visibleEntries } from "./menus";

afterEach(() => setCallerGrants(null));

const keys = (entries: ShellMenuEntry[]) => entries.map((e) => e.key);

describe("a shell menu entry's permission and module", () => {
  const entries: ShellMenuEntry[] = [
    { key: "store", label: "Store", to: "/settings/store", permission: "settings.store.view" },
    { key: "pay", label: "Payment", to: "/settings/pay", module: "payments" },
    { key: "split", divider: true },
    { key: "help", label: "Help", href: "/help" },
  ];

  it("hides an entry whose permission the caller lacks, and keeps it with the permission", () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["orders.view"]) });
    expect(keys(visibleEntries(entries))).toEqual(["pay", "split", "help"]);
    setCallerGrants({ roles: ["staff"], permissions: new Set(["settings.store.view"]) });
    expect(keys(visibleEntries(entries))).toEqual(["store", "pay", "split", "help"]);
  });

  it("hides an entry whose module the store does not run", () => {
    setCallerGrants({ roles: ["staff"], contexts: ["commerce"] });
    expect(keys(visibleEntries(entries))).toEqual(["store", "split", "help"]);
  });

  it("asks nothing of an entry that names neither, and follows the superuser grant", () => {
    setCallerGrants({ roles: ["owner"], permissions: new Set(["*:*"]), contexts: ["payments"] });
    expect(keys(visibleEntries(entries))).toEqual(["store", "pay", "split", "help"]);
    setCallerGrants({ roles: ["staff"], permissions: new Set() });
    expect(keys(visibleEntries(entries))).toEqual(["pay", "split", "help"]);
  });

  it("drops a divider left stranded by a hidden entry and a submenu left empty", () => {
    const menu: ShellMenuEntry[] = [
      { key: "a", label: "A", to: "/a", permission: "a:view" },
      { key: "d", divider: true },
      {
        key: "sub",
        label: "More",
        children: [{ key: "b", label: "B", to: "/b", permission: "b:view" }],
      },
    ];
    setCallerGrants({ roles: ["staff"], permissions: new Set() });
    expect(visibleEntries(menu)).toEqual([]);
  });

  it("does not read an entry's condition for a caller who may not use it", () => {
    const when = vi.fn(() => true);
    setCallerGrants({ roles: ["staff"], permissions: new Set() });
    expect(
      visibleEntries([{ key: "plan", label: "Plan", to: "/plan", permission: "plan.view", when }]),
    ).toEqual([]);
    expect(when).not.toHaveBeenCalled();
    setCallerGrants({ roles: ["staff"], permissions: new Set(["plan.view"]) });
    expect(
      keys(
        visibleEntries([
          { key: "plan", label: "Plan", to: "/plan", permission: "plan.view", when },
        ]),
      ),
    ).toEqual(["plan"]);
    expect(when).toHaveBeenCalledTimes(1);
  });
});
