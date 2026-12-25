import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseLocale,
  chosenLocale,
  extendMessages,
  getLocale,
  resetI18n,
  resolveLocale,
  setLocale,
  subscribe,
  t,
  translate,
} from "./core";
import { AREAS as EN_AREAS, en } from "./messages/en";
import { AREAS as ID_AREAS, id } from "./messages/id";
import type { Message } from "./types";

/**
 * The dictionaries and the lookup. The type checker already refuses an Indonesian dictionary that misses an
 * English key; these tests hold the same line at run time, plus what the types cannot see: two areas defining
 * one key, a placeholder dropped in translation, a plural with no `other`.
 */

const placeholders = (m: Message): string[] =>
  [
    ...new Set(
      (typeof m === "string" ? [m] : Object.values(m)).flatMap((s) =>
        [...(s ?? "").matchAll(/\{(\w+)\}/g)].map((x) => x[1][0].toLowerCase() + x[1].slice(1)),
      ),
    ),
  ].sort();

describe("the dictionaries", () => {
  it("have exactly the same keys in English and Indonesian", () => {
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
  });

  it("have the same keys area by area", () => {
    expect(Object.keys(ID_AREAS).sort()).toEqual(Object.keys(EN_AREAS).sort());
    for (const [area, words] of Object.entries(EN_AREAS)) {
      const twin = ID_AREAS[area as keyof typeof ID_AREAS];
      expect(Object.keys(twin).sort(), area).toEqual(Object.keys(words).sort());
    }
  });

  it("keep each key in one area, prefixed by that area's name", () => {
    const seen = new Map<string, string>();
    for (const [area, words] of Object.entries(EN_AREAS)) {
      for (const key of Object.keys(words)) {
        expect(seen.get(key), `${key} is in ${seen.get(key)} and ${area}`).toBeUndefined();
        seen.set(key, area);
        expect(key.startsWith(`${area}.`), `${key} lives in ${area}`).toBe(true);
      }
    }
  });

  // Indonesian may leave a placeholder out (it has no article, no plural noun), but never use one the caller
  // does not fill: it would show on screen as "{name}".
  it("use no placeholder in Indonesian that the English does not", () => {
    const stray = Object.keys(en).filter((key) => {
      const k = key as keyof typeof en;
      const filled = new Set(placeholders(en[k]));
      return placeholders(id[k]).some((p) => !filled.has(p));
    });
    expect(stray).toEqual([]);
  });

  it("give every plural an `other` form", () => {
    for (const dict of [en, id] as Record<string, Message>[]) {
      for (const [key, m] of Object.entries(dict)) {
        if (typeof m !== "string") expect(typeof m.other, key).toBe("string");
      }
    }
  });
});

describe("t", () => {
  it("fills placeholders and leaves an unknown one as written", () => {
    expect(translate("en", "list.search.placeholder", { plural: "widgets" })).toBe(
      "Search widgets…",
    );
    expect(translate("en", "list.search.placeholder")).toBe("Search {plural}…");
  });

  it("picks the plural form by count, per language", () => {
    expect(translate("en", "record.road.stepsDone", { done: 1, count: 1 })).toBe(
      "1 of 1 step done",
    );
    expect(translate("en", "record.road.stepsDone", { done: 1, count: 3 })).toBe(
      "1 of 3 steps done",
    );
    expect(translate("id", "record.road.stepsDone", { done: 1, count: 3 })).toBe(
      "1 dari 3 langkah selesai",
    );
  });

  it("reads the language from a BCP-47 tag, English when the engine does not ship it", () => {
    expect(resolveLocale("id-ID")).toBe("id");
    expect(resolveLocale("en-US")).toBe("en");
    expect(resolveLocale("fr-FR")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
  });

  it("switches language and tells whoever listens", () => {
    const heard: string[] = [];
    const stop = subscribe(() => heard.push(getLocale()));
    setLocale("id");
    expect(t("list.tab.all")).toBe("Semua");
    expect(t("common.status")).toBe("Status");
    expect(document.documentElement.lang).toBe("id");
    stop();
    expect(heard).toEqual(["id"]);
  });

  it("takes a product's own words, and its rewording of the engine's, per language", () => {
    extendMessages("en", { "shop.greeting": "Hello {name}", "list.tab.all": "Everything" });
    extendMessages("id", { "list.tab.all": "Semuanya" });
    // biome-ignore lint/suspicious/noExplicitAny: a product key not declared in CustomMessages
    const productKey = "shop.greeting" as any;
    expect(t(productKey, { name: "Ana" })).toBe("Hello Ana");
    expect(t("list.tab.all")).toBe("Everything");
    setLocale("id");
    expect(t("list.tab.all")).toBe("Semuanya");
    // A product word with no Indonesian falls back to its English.
    expect(t(productKey, { name: "Ana" })).toBe("Hello Ana");
  });

  it("capitalises a placeholder written with a capital, for a sentence that starts with it", () => {
    extendMessages("en", { "shop.lead": "{Noun} first, then {noun}" });
    // biome-ignore lint/suspicious/noExplicitAny: a product key not declared in CustomMessages
    expect(t("shop.lead" as any, { noun: "widgets" })).toBe("Widgets first, then widgets");
  });

  it("returns the key itself for a key nobody defined", () => {
    // biome-ignore lint/suspicious/noExplicitAny: deliberately unknown
    expect(t("no.such.key" as any)).toBe("no.such.key");
  });
});

describe("a person's own choice of language", () => {
  afterEach(() => {
    resetI18n();
    vi.resetModules();
  });

  it("switches at once and is kept in this browser", () => {
    expect(chosenLocale()).toBeNull();
    chooseLocale("id");
    expect(getLocale()).toBe("id");
    expect(chosenLocale()).toBe("id");
    expect(localStorage.getItem("bb.locale")).toBe("id");
    chooseLocale("en");
    expect(getLocale()).toBe("en");
    expect(chosenLocale()).toBe("en");
  });

  it("is forgotten by resetI18n, and a stored value that is not a shipped language is ignored", () => {
    chooseLocale("id");
    resetI18n();
    expect(chosenLocale()).toBeNull();
    localStorage.setItem("bb.locale", "fr");
    expect(chosenLocale()).toBeNull();
    localStorage.setItem("bb.locale", "<script>");
    expect(chosenLocale()).toBeNull();
  });

  it("is what the interface starts in on the next visit, over the product's own starting language", async () => {
    localStorage.setItem("bb.locale", "id");
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    expect(fresh.getLocale()).toBe("id");
    expect(document.documentElement.lang).toBe("id");
    expect(fresh.t("shell.user.logout")).toBe("Keluar");

    localStorage.removeItem("bb.locale");
    vi.resetModules();
    const plain = await import("./core");
    await plain.localeReady();
    expect(plain.getLocale()).toBe("en");
  });

  it("still switches for this visit when the browser refuses to keep it", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => chooseLocale("id")).not.toThrow();
    expect(getLocale()).toBe("id");
    refuse.mockRestore();
  });
});

describe("a language's words are fetched when it is first used", () => {
  afterEach(() => {
    localStorage.removeItem("bb.locale");
    vi.resetModules();
  });

  it("holds none until the language in use is loaded, then holds that language only", async () => {
    localStorage.setItem("bb.locale", "id");
    vi.resetModules();
    const fresh = await import("./core");
    // Nothing is in yet: a read gives the key back, which is why the first render waits.
    expect(fresh.t("shell.user.logout")).toBe("shell.user.logout");
    await fresh.localeReady();
    expect(fresh.t("shell.user.logout")).toBe("Keluar");
    // English was never asked for: a word only English has would be a raw key, and none is missing in Indonesian.
    expect(fresh.translate("en", "shell.user.logout")).toBe("shell.user.logout");
  });

  it("switches to a language not loaded yet once its words arrive, and not before", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    const heard: string[] = [];
    fresh.subscribe(() => heard.push(fresh.getLocale()));
    const switching = fresh.switchLocale("id");
    expect(fresh.getLocale()).toBe("en");
    await switching;
    expect(fresh.getLocale()).toBe("id");
    expect(fresh.t("shell.user.logout")).toBe("Keluar");
    expect(document.documentElement.lang).toBe("id");
    expect(heard).toContain("id");
    // Already in: the next switch is at once.
    fresh.setLocale("en");
    expect(fresh.getLocale()).toBe("en");
  });

  it("lets the last choice win when two switches are on their way", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    const first = fresh.switchLocale("id");
    const second = fresh.switchLocale("en");
    await Promise.all([first, second]);
    expect(fresh.getLocale()).toBe("en");
  });

  it("keeps a person's choice at once, whatever the wait for the words", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    fresh.chooseLocale("id");
    expect(fresh.chosenLocale()).toBe("id");
    expect(fresh.getLocale()).toBe("en");
    await vi.waitFor(() => expect(fresh.getLocale()).toBe("id"));
  });

  it("fetches a product's words with the language, under what extendMessages gives", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    const load = vi.fn(async () => ({ "shop.greeting": "Halo {name}", "list.tab.all": "Lazy" }));
    fresh.extendMessagesLazy("id", load);
    await fresh.localeReady();
    expect(load).not.toHaveBeenCalled();
    await fresh.switchLocale("id");
    expect(load).toHaveBeenCalledTimes(1);
    // biome-ignore lint/suspicious/noExplicitAny: a product key not declared in CustomMessages
    const productKey = "shop.greeting" as any;
    expect(fresh.t(productKey, { name: "Ana" })).toBe("Halo Ana");
    expect(fresh.t("list.tab.all")).toBe("Lazy");
    fresh.extendMessages("id", { "list.tab.all": "Direct" });
    expect(fresh.t("list.tab.all")).toBe("Direct");
    // Fetched once, however often the language is asked for.
    await fresh.loadLocale("id");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("is told when a language already in use gets late words", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    const heard = vi.fn();
    fresh.subscribe(heard);
    fresh.extendMessagesLazy("en", async () => ({ "list.tab.all": "Late" }));
    await fresh.loadLocale("en");
    expect(heard).toHaveBeenCalled();
    expect(fresh.t("list.tab.all")).toBe("Late");
  });

  it("fetches words registered after the first load when the language in use is asked for again", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    const heard = vi.fn();
    fresh.subscribe(heard);
    const load = vi.fn(async () => ({ "list.tab.all": "Late" }));
    fresh.extendMessagesLazy("en", load);
    expect(fresh.t("list.tab.all")).not.toBe("Late");
    // English is already in use, so nothing switches, but the words registered since are fetched and the wait ends
    // with them in.
    await fresh.switchLocale("en");
    expect(load).toHaveBeenCalledTimes(1);
    expect(fresh.getLocale()).toBe("en");
    expect(fresh.t("list.tab.all")).toBe("Late");
    expect(heard).toHaveBeenCalled();
    // Nothing left to fetch: the next ask is at once and fetches nothing again.
    await fresh.switchLocale("en");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not switch to the language in use when another was asked for meanwhile", async () => {
    vi.resetModules();
    const fresh = await import("./core");
    await fresh.localeReady();
    fresh.extendMessagesLazy("en", async () => ({ "list.tab.all": "Late" }));
    const stay = fresh.switchLocale("en");
    const leave = fresh.switchLocale("id");
    await Promise.all([stay, leave]);
    expect(fresh.getLocale()).toBe("id");
  });
});

describe("the lazy API is exported", () => {
  it("through the module's public surface", async () => {
    const api = await import("./index");
    expect(typeof api.localeReady).toBe("function");
    expect(typeof api.loadLocale).toBe("function");
    expect(typeof api.extendMessagesLazy).toBe("function");
  });
});
