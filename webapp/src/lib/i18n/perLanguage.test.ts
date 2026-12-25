import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resetI18n, setLocale, t } from "./core";
import { perLanguage } from "./perLanguage";

afterEach(() => resetI18n());

describe("perLanguage", () => {
  it("builds nothing until it is read, keeps the value, and builds again after a language switch", () => {
    const build = vi.fn(() => ({}));
    const read = perLanguage(build);
    expect(build).not.toHaveBeenCalled();
    const first = read();
    expect(read()).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
    setLocale("id");
    const second = read();
    expect(second).not.toBe(first);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it("keeps the same value when the language is set to the one already in use", () => {
    const build = vi.fn(() => ({}));
    const read = perLanguage(build);
    const first = read();
    setLocale("en");
    expect(read()).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("words a schema in the language in use when it is read", () => {
    const schema = perLanguage(() => z.object({ name: z.string().min(1, t("list.tab.all")) }));
    const english = t("list.tab.all");
    expect(schema().safeParse({ name: "" }).error?.issues[0]?.message).toBe(english);
    setLocale("id");
    expect(schema().safeParse({ name: "" }).error?.issues[0]?.message).toBe(t("list.tab.all"));
    expect(t("list.tab.all")).not.toBe(english);
  });
});
