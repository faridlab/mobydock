import { describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor } from "./types";

/** A taxonomy where one resource is listed only some of the time, in a group and in a subgroup. */
const conditions = vi.hoisted(() => ({ wholesale: false, archive: false }));
vi.mock("./menuGroups.data", () => ({
  MENU_GROUPS: [
    {
      key: "people",
      label: "People",
      icon: () => null,
      names: [
        "chat",
        { key: "price-group", label: "Price groups", when: () => conditions.wholesale },
      ],
      subgroups: [
        {
          label: "Setup",
          names: [{ key: "old-chat", label: "Archive", when: () => conditions.archive }],
        },
      ],
    },
  ],
  OTHER_GROUP: { key: "other", label: "Other", icon: () => null },
}));

import { navLabel, navWhen } from "./groups";

const named = (name: string) =>
  ({ name, label: { singular: name, plural: name } }) as unknown as AnyResourceDescriptor;

describe("a menu rule's condition", () => {
  it("is the one its `{ key, label, when }` entry names, in a group or a subgroup, and read each time", () => {
    const priceGroup = navWhen(named("price-group"));
    expect(priceGroup?.()).toBe(false);
    conditions.wholesale = true;
    expect(priceGroup?.()).toBe(true);

    expect(navWhen(named("old-chat"))?.()).toBe(false);
    // The rename still holds beside it.
    expect(navLabel(named("price-group"))).toBe("Price groups");
  });

  it("is absent for a bare name and for a rename without one", () => {
    expect(navWhen(named("chat"))).toBeUndefined();
    expect(navWhen(named("unlisted"))).toBeUndefined();
  });
});
