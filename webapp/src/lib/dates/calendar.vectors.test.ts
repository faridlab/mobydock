import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dayLabel } from "@/components/inbox/thread";
import { formatTime, inStoreZone, resetTimezone, setTimezone } from "@/lib/format";
import { loadLocale, setLocale, t } from "@/lib/i18n/core";
import vectors from "./calendar.vectors.json";

// Dates and times read in a zone, as the shared vectors hold them. Another kit that writes times for the same people
// keeps a byte-equal copy of calendar.vectors.json and runs it against its own formatter, so the two stay equal.
// The vectors carry numbers and kinds only; the words (month names, "today") are each language's and are checked
// here through the same functions the screens call.

beforeEach(async () => {
  await loadLocale("id");
  setLocale("id");
});

afterEach(() => {
  resetTimezone();
  setLocale("en");
});

/** The day as the divider writes it in this language, from the vector's YYYY-MM-DD and the zone. */
function dateWords(date: string, zone: string, withYear: boolean): string {
  const day = inStoreZone(date).tz(zone, true);
  return day.format(withYear ? "D MMM YYYY" : "D MMM");
}

describe("shared calendar vectors: an instant read in a zone", () => {
  for (const c of vectors.wallClock.cases) {
    it(c.name, () => {
      setTimezone(c.zone);
      const at = inStoreZone(c.at);
      expect(at.format("YYYY-MM-DD")).toBe(c.date);
      expect(at.day()).toBe(c.weekday);
      expect(formatTime(c.at)).toBe(c.time);
    });
  }
});

describe("shared calendar vectors: a stored date keeps its day", () => {
  for (const c of vectors.calendarDate.cases) {
    it(c.name, () => {
      setTimezone(c.zone);
      expect(inStoreZone(c.text).format("YYYY-MM-DD")).toBe(c.date);
    });
  }
});

describe("shared calendar vectors: naming a day", () => {
  for (const c of vectors.dayLabel.cases) {
    it(c.name, () => {
      setTimezone(c.zone);
      const expected =
        c.kind === "today"
          ? t("shared.day.today")
          : c.kind === "yesterday"
            ? t("shared.day.yesterday")
            : dateWords(c.date, c.zone, c.kind === "dateWithYear");
      expect(dayLabel(c.at, new Date(c.now))).toBe(expected);
    });
  }
});
