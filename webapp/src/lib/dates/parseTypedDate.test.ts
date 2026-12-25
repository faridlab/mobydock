import { describe, expect, it } from "vitest";
import { parseTypedDate } from "./parseTypedDate";

describe("a date typed into a date field", () => {
  it("reads numbers day-first in Indonesian and month-first in English", () => {
    expect(parseTypedDate("03/02/1990", "id")).toBe("1990-02-03");
    expect(parseTypedDate("03/02/1990", "en")).toBe("1990-03-02");
    expect(parseTypedDate("3-2-1990", "id")).toBe("1990-02-03");
    expect(parseTypedDate("3.2.1990", "en")).toBe("1990-03-02");
    expect(parseTypedDate(" 25 / 12 / 2026 ", "id")).toBe("2026-12-25");
  });

  it("reads a year typed first the same in both languages", () => {
    for (const locale of ["id", "en"] as const) {
      expect(parseTypedDate("1990-02-03", locale)).toBe("1990-02-03");
      expect(parseTypedDate("1990/2/3", locale)).toBe("1990-02-03");
    }
  });

  it("reads a month in words in either language, whatever the reader's language", () => {
    for (const locale of ["id", "en"] as const) {
      expect(parseTypedDate("3 Feb 1990", locale)).toBe("1990-02-03");
      expect(parseTypedDate("3 Februari 1990", locale)).toBe("1990-02-03");
      expect(parseTypedDate("17 Agustus 1945", locale)).toBe("1945-08-17");
      expect(parseTypedDate("Feb 3, 1990", locale)).toBe("1990-02-03");
      expect(parseTypedDate("December 25th, 2026", locale)).toBe("2026-12-25");
    }
  });

  it("refuses what names no real day, rather than storing a guess", () => {
    for (const locale of ["id", "en"] as const) {
      expect(parseTypedDate("", locale)).toBeNull();
      expect(parseTypedDate("besok", locale)).toBeNull();
      expect(parseTypedDate("31 Feb 1990", locale)).toBeNull();
      expect(parseTypedDate("29/02/2023", locale)).toBeNull();
      expect(parseTypedDate("1990-13-01", locale)).toBeNull();
      expect(parseTypedDate("03/02/90", locale)).toBeNull();
      expect(parseTypedDate("3 Fbr 1990", locale)).toBeNull();
    }
    // A day only one reading allows is still refused in the other: 13 is no month.
    expect(parseTypedDate("13/02/1990", "id")).toBe("1990-02-13");
    expect(parseTypedDate("13/02/1990", "en")).toBeNull();
    expect(parseTypedDate("29/02/2024", "id")).toBe("2024-02-29");
  });
});
