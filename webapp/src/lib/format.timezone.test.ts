import { afterEach, describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatDay,
  formatTime,
  fromZonedInput,
  getTimezone,
  resetTimezone,
  setTimezone,
  toZonedInput,
  zoneLabel,
} from "./format";

afterEach(resetTimezone);

describe("the store's time zone", () => {
  it("starts as the browser's zone", () => {
    expect(getTimezone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("is set and read back", () => {
    setTimezone("Asia/Jakarta");
    expect(getTimezone()).toBe("Asia/Jakarta");
  });

  it("ignores a name the platform does not know and keeps the zone it had", () => {
    setTimezone("Asia/Jakarta");
    setTimezone("Mars/Olympus");
    setTimezone(undefined);
    expect(getTimezone()).toBe("Asia/Jakarta");
  });
});

describe("dates read in the store's zone", () => {
  // 2026-11-19 17:30 UTC is already the next morning in Jakarta and still the afternoon in Los Angeles.
  const instant = "2026-11-19T17:30:00Z";

  it("formats an instant in the zone, whatever zone the browser is in", () => {
    setTimezone("Asia/Jakarta");
    expect(formatDateTime(instant)).toBe("20 Nov 2026, 00:30");
    expect(formatDate(instant)).toBe("20 Nov 2026");
    expect(formatTime(instant)).toBe("00:30");
    setTimezone("America/Los_Angeles");
    expect(formatDateTime(instant)).toBe("19 Nov 2026, 09:30");
    expect(formatDate(instant)).toBe("19 Nov 2026");
  });

  it("converts an instant given with an offset the same way", () => {
    setTimezone("Asia/Jakarta");
    expect(formatDateTime("2026-11-19T10:30:00-07:00")).toBe("20 Nov 2026, 00:30");
  });

  it("keeps a stored date as written, never shifted by a zone it does not carry", () => {
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Jakarta"]) {
      setTimezone(zone);
      expect(formatDay("2026-09-01"), zone).toBe("Tue, 01 Sep");
      expect(formatDate("2026-09-01"), zone).toBe("01 Sep 2026");
    }
  });
});

describe("the date-time input's conversion", () => {
  it("shows an instant as the store's wall-clock time", () => {
    setTimezone("Asia/Jakarta");
    expect(toZonedInput("2026-11-19T03:00:00Z")).toBe("2026-11-19T10:00");
    setTimezone("Asia/Jayapura");
    expect(toZonedInput("2026-11-19T03:00:00Z")).toBe("2026-11-19T12:00");
    setTimezone("America/Los_Angeles");
    expect(toZonedInput("2026-11-19T03:00:00Z")).toBe("2026-11-18T19:00");
  });

  it("reads typed wall-clock time as a UTC instant with a Z", () => {
    setTimezone("Asia/Jakarta");
    expect(fromZonedInput("2026-11-19T10:00")).toBe("2026-11-19T03:00:00.000Z");
    setTimezone("Asia/Makassar");
    expect(fromZonedInput("2026-11-19T10:00")).toBe("2026-11-19T02:00:00.000Z");
    setTimezone("America/Los_Angeles");
    expect(fromZonedInput("2026-11-19T10:00")).toBe("2026-11-19T18:00:00.000Z");
  });

  it("round trips across zones, including a half-hour zone and one a day ahead", () => {
    for (const zone of [
      "Asia/Jakarta",
      "Asia/Jayapura",
      "Asia/Kolkata",
      "Pacific/Kiritimati",
      "America/Los_Angeles",
      "Europe/London",
      "UTC",
    ]) {
      setTimezone(zone);
      const local = toZonedInput("2026-07-01T12:45:00.000Z");
      expect(fromZonedInput(local), zone).toBe("2026-07-01T12:45:00.000Z");
    }
  });

  it("follows daylight saving: the same wall-clock hour is a different instant in summer and winter", () => {
    setTimezone("America/Los_Angeles");
    expect(fromZonedInput("2026-07-01T09:00")).toBe("2026-07-01T16:00:00.000Z");
    expect(fromZonedInput("2026-12-01T09:00")).toBe("2026-12-01T17:00:00.000Z");
  });

  it("answers blank for nothing and for what is not a date", () => {
    expect(toZonedInput(null)).toBe("");
    expect(toZonedInput("not a date")).toBe("");
    expect(fromZonedInput("")).toBeNull();
    expect(fromZonedInput(null)).toBeNull();
  });
});

describe("zoneLabel", () => {
  it("names the Indonesian zones WIB, WITA and WIT", () => {
    expect(zoneLabel("Asia/Jakarta")).toBe("WIB");
    expect(zoneLabel("Asia/Makassar")).toBe("WITA");
    expect(zoneLabel("Asia/Jayapura")).toBe("WIT");
  });

  it("uses the platform's abbreviation elsewhere", () => {
    expect(zoneLabel("America/Los_Angeles", new Date("2026-12-01T00:00:00Z"))).toBe("PST");
    expect(zoneLabel("America/Los_Angeles", new Date("2026-07-01T00:00:00Z"))).toBe("PDT");
  });

  it("defaults to the store's zone", () => {
    setTimezone("Asia/Makassar");
    expect(zoneLabel()).toBe("WITA");
  });
});
