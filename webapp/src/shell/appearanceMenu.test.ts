import { afterEach, describe, expect, it } from "vitest";
import { chosenAppearance, resetAppearance } from "@/lib/appearance";
import { translate } from "@/lib/i18n/core";
import { appearanceEntry } from "./appearanceMenu";
import { isItem, type ShellMenuItem } from "./menus";

const words = (locale: "en" | "id") => (key: Parameters<typeof translate>[1]) =>
  translate(locale, key);
const kids = (entry: ShellMenuItem) => (entry.children ?? []).filter(isItem);

afterEach(resetAppearance);

describe("the Appearance entry", () => {
  it("lists System, Light and Dark, with Light ticked until a pick", () => {
    const entry = appearanceEntry(words("en"));
    expect(entry.label).toBe("Appearance");
    expect(kids(entry).map((k) => [k.label, k.checked])).toEqual([
      ["System", false],
      ["Light", true],
      ["Dark", false],
    ]);
  });

  it("is worded in Indonesian too", () => {
    const entry = appearanceEntry(words("id"));
    expect(entry.label).toBe("Tampilan");
    expect(kids(entry).map((k) => k.label)).toEqual(["Sistem", "Terang", "Gelap"]);
  });

  it("makes a pick the person's own choice, and ticks it the next time the menu is read", () => {
    const entry = appearanceEntry(words("en"));
    const dark = kids(entry).find((k) => k.label === "Dark") as ShellMenuItem;
    void dark.action?.();
    expect(chosenAppearance()).toBe("dark");
    expect(kids(appearanceEntry(words("en"))).find((k) => k.checked)?.label).toBe("Dark");
  });
});
