import { afterEach, describe, expect, it } from "vitest";
import { resetMenu, setMenu } from "@/menu";
import { emptyReferenceMessage } from "./fieldRegistry";
import { registerResources } from "./registry";
import type { AnyResourceDescriptor } from "./types";

/**
 * An empty reference picker has to say what to do about itself.
 *
 * "No data" is honest and inert, and a field nobody can fill is the same hidden
 * knowledge the rest of this work exists to remove: the rows live on a screen,
 * so the message names that screen, in the menu's own words, so that looking for
 * it succeeds.
 */
const category = {
  name: "category",
  label: { singular: "Category", plural: "Categories" },
} as unknown as AnyResourceDescriptor;

afterEach(() => resetMenu());

describe("emptyReferenceMessage", () => {
  it("names the screen the rows are added on", () => {
    registerResources([category]);
    setMenu({
      apps: [
        {
          id: "catalog",
          name: "Catalog",
          sections: [{ label: "Setup", items: [{ key: "category", label: "Product categories" }] }],
        },
      ],
    });
    const msg = emptyReferenceMessage("category");
    expect(msg).toContain("categories");
    expect(msg).toContain("Catalog › Product categories");
    expect(msg).toMatch(/add them in/i);
  });

  it("says plainly that nothing was added when the menu has no home for the resource", () => {
    registerResources([category]);
    setMenu({ apps: [] });
    expect(emptyReferenceMessage("category")).toBe("No categories have been added yet");
  });

  it("falls back to a plain sentence when the resource is not registered", () => {
    expect(emptyReferenceMessage("not-a-resource")).toBe("No options have been added yet");
  });
});
