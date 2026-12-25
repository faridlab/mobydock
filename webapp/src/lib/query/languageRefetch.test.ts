import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetI18n, setLocale } from "@/lib/i18n/core";
import { refetchOnLanguageChange } from "./languageRefetch";

afterEach(() => resetI18n());

describe("reading again when the language changes", () => {
  it("invalidates what is cached once the interface speaks another language, and not for the same one", () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const stop = refetchOnLanguageChange(client);

    setLocale("en");
    expect(invalidate).not.toHaveBeenCalled();

    setLocale("id");
    expect(invalidate).toHaveBeenCalledTimes(1);

    setLocale("id");
    expect(invalidate).toHaveBeenCalledTimes(1);

    stop();
    setLocale("en");
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
