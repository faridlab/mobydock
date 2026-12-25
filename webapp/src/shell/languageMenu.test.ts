import { afterEach, describe, expect, it, vi } from "vitest";
import { chosenLocale, resetI18n, translate } from "@/lib/i18n/core";
import { languageEntry } from "./languageMenu";
import { isItem, type ShellMenuItem } from "./menus";

const words = (key: Parameters<typeof translate>[1]) => translate("en", key);
const kids = (entry: ShellMenuItem) => (entry.children ?? []).filter(isItem);
const pick = (entry: ShellMenuItem, label: string) =>
  void kids(entry)
    .find((k) => k.label === label)
    ?.action?.();

afterEach(resetI18n);

describe("the Language entry", () => {
  it("switches and keeps the browser copy on a pick, with nothing else to tell", () => {
    pick(languageEntry(words), "Bahasa Indonesia");
    expect(chosenLocale()).toBe("id");
  });

  it("tells the caller the pick after switching, so the account can keep it too", () => {
    const onChosen = vi.fn();
    pick(languageEntry(words, onChosen), "Bahasa Indonesia");
    expect(chosenLocale()).toBe("id");
    expect(onChosen).toHaveBeenCalledWith("id");
  });
});
