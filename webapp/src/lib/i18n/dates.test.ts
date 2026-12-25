import dayjs from "dayjs";
import { describe, expect, it } from "vitest";
import { formatDate, formatLongDate, formatMonthShort, formatRelative } from "@/lib/format";
import { setLocale } from "./core";

/** Month and day names and relative times follow the interface's language. */

describe("dates follow the language", () => {
  it("writes month and day names in English by default", () => {
    expect(formatDate("2026-08-17T10:00:00")).toBe("17 Aug 2026");
    expect(formatLongDate("2026-08-17T10:00:00")).toBe("Monday 17 August 2026");
  });

  it("writes them in Indonesian once the language is Indonesian", () => {
    setLocale("id");
    expect(formatDate("2026-08-17T10:00:00")).toBe("17 Agu 2026");
    expect(formatLongDate("2026-08-17T10:00:00")).toBe("Senin 17 Agustus 2026");
    expect(formatMonthShort("2026-12-01T10:00:00")).toBe("Des");
  });

  it("reads relative times in the language", () => {
    expect(formatRelative(dayjs().subtract(3, "day").toDate())).toBe("3 days ago");
    setLocale("id");
    expect(formatRelative(dayjs().subtract(3, "day").toDate())).toBe("3 hari lalu");
  });

  it('writes Indonesian past times in one form: a number, then "lalu", and "Baru saja" under a minute', () => {
    setLocale("id");
    expect(formatRelative(dayjs().subtract(1, "hour").toDate())).toBe("1 jam lalu");
    expect(formatRelative(dayjs().subtract(1, "minute").toDate())).toBe("1 menit lalu");
    expect(formatRelative(dayjs().subtract(50, "second").toDate())).toBe("Baru saja");
    expect(formatRelative(dayjs().subtract(5, "second").toDate())).toBe("Baru saja");
    expect(formatRelative(dayjs().add(3, "hour").toDate())).toBe("dalam 3 jam");
  });

  it("keeps English past times as they were, with seconds under a minute", () => {
    expect(formatRelative(dayjs().subtract(5, "second").toDate())).toBe("a few seconds ago");
    expect(formatRelative(dayjs().subtract(2, "hour").toDate())).toBe("2 hours ago");
  });

  it("writes every Indonesian short month as Intl does, August as Agu", () => {
    setLocale("id");
    const months = Array.from({ length: 12 }, (_, i) =>
      formatMonthShort(`2026-${String(i + 1).padStart(2, "0")}-15T10:00:00`),
    );
    const intl = Array.from({ length: 12 }, (_, i) =>
      new Intl.DateTimeFormat("id-ID", { month: "short", timeZone: "UTC" }).format(
        Date.UTC(2026, i, 15),
      ),
    );
    expect(months).toEqual(intl);
  });

  it("returns to English when the language does", () => {
    setLocale("id");
    setLocale("en");
    expect(formatDate("2026-08-17T10:00:00")).toBe("17 Aug 2026");
  });
});
