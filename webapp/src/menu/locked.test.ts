import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appLocked,
  findApp,
  itemLocked,
  landingItem,
  type MenuApp,
  type MenuDefinition,
  resetMenu,
  setMenu,
} from "@/menu";

/** An app of three screens, an app whose every screen is locked, and an app with none locked. */
function menu(state: { locked: Set<string> }): MenuDefinition {
  const lockedIf = (key: string) => () => state.locked.has(key);
  return {
    apps: [
      {
        id: "work",
        name: "Work",
        landing: "first-item",
        sections: [
          {
            label: "Tickets",
            items: [
              { key: "ticket", label: "Tickets", locked: lockedIf("ticket") },
              { key: "note", label: "Notes", locked: lockedIf("note") },
            ],
          },
          { label: "Planning", items: [{ key: "goal", label: "Goals", locked: lockedIf("goal") }] },
        ],
      },
      {
        id: "vault",
        name: "Vault",
        landing: "first-item",
        sections: [
          {
            label: "Vault",
            items: [
              { key: "secret", label: "Secrets", locked: () => true },
              { key: "key", label: "Keys", locked: () => true },
            ],
          },
        ],
      },
      {
        id: "plain",
        name: "Plain",
        landing: "first-item",
        sections: [{ label: "Plain", items: [{ key: "page", label: "Pages" }] }],
      },
    ],
  };
}

const state = { locked: new Set<string>() };
const can = () => true;

afterEach(() => {
  resetMenu();
  state.locked = new Set();
});

describe("a locked menu item", () => {
  it("is never locked unless it names a `locked` function that answers true, read each time", () => {
    setMenu(menu(state));
    const item = { key: "x", label: "X" };
    expect(itemLocked(item)).toBe(false);
    expect(itemLocked({ ...item, locked: () => false })).toBe(false);
    expect(itemLocked({ ...item, locked: () => true })).toBe(true);
    let held = false;
    const live = { ...item, locked: () => !held };
    expect(itemLocked(live)).toBe(true);
    held = true;
    expect(itemLocked(live)).toBe(false);
  });

  it("makes an app locked only when it lists at least one screen and every listed screen is locked", () => {
    setMenu(menu(state));
    const app = (id: string) => findApp(id) as MenuApp;
    const apps = { work: app("work"), vault: app("vault"), plain: app("plain") };
    expect(appLocked(apps.vault, can)).toBe(true);
    expect(appLocked(apps.plain, can)).toBe(false);
    expect(appLocked(apps.work, can)).toBe(false);
    state.locked = new Set(["ticket", "note", "goal"]);
    expect(appLocked(apps.work, can)).toBe(true);
    // A screen the caller may not even list does not count towards the app being locked.
    const hidden = {
      ...apps.work,
      sections: [
        {
          label: "Only",
          items: [
            { key: "a", label: "A", to: "/a", permission: "a:read" },
            { key: "b", label: "B", to: "/b", locked: () => true },
          ],
        },
      ],
    };
    expect(appLocked(hidden, (p) => p !== "a:read")).toBe(true);
    expect(appLocked({ ...apps.work, sections: [] }, can)).toBe(false);
  });
});

describe("opening an app that lands on its first item", () => {
  it("opens the first screen that is not locked, and the first screen when all are locked", () => {
    setMenu(menu(state));
    expect(landingItem("work", can)?.key).toBe("ticket");
    state.locked = new Set(["ticket"]);
    expect(landingItem("work", can)?.key).toBe("note");
    state.locked = new Set(["ticket", "note"]);
    expect(landingItem("work", can)?.key).toBe("goal");
    state.locked = new Set(["ticket", "note", "goal"]);
    expect(landingItem("work", can)?.key).toBe("ticket");
    expect(landingItem("vault", can)?.key).toBe("secret");
  });
});

describe("an app where nothing can lock", () => {
  it("reads no item's condition to say it is not locked", () => {
    const when = vi.fn(() => true);
    setMenu({
      apps: [
        {
          id: "plain",
          name: "Plain",
          sections: [{ label: "Plain", items: [{ key: "page", label: "Pages", when }] }],
        },
      ],
    });
    const app = findApp("plain");
    expect(app && appLocked(app, can)).toBe(false);
    expect(when).not.toHaveBeenCalled();
  });
});
