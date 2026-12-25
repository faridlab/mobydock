import { afterEach, describe, expect, it } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import { dateRanges } from "./DateRangeInput";

afterEach(() => resetTimezone());

describe("report ranges", () => {
  it("reads this month, last month and the last days on the store's clock", () => {
    setTimezone("Asia/Jakarta");
    // 20:00 UTC on 31 October is already 1 November in Jakarta.
    const now = new Date("2026-10-31T20:00:00Z");
    expect(dateRanges.monthToDate(now)).toEqual(["2026-11-01", "2026-11-01"]);
    expect(dateRanges.lastMonth(now)).toEqual(["2026-10-01", "2026-10-31"]);
    expect(dateRanges.lastDays(7, now)).toEqual(["2026-10-26", "2026-11-01"]);
  });
});
