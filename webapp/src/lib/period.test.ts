import { afterEach, describe, expect, it } from "vitest";
import { resetTimezone, setTimezone } from "./format";
import {
  bucketDays,
  bucketSize,
  currentPeriod,
  dayCount,
  isCurrentPeriod,
  periodRange,
  previousSpan,
  resolveSelection,
  spanLabel,
  stepAnchor,
  storeDay,
  storeToday,
} from "./period";

afterEach(() => resetTimezone());

// A Friday.
const TODAY = "2026-11-27";

describe("storeDay", () => {
  it("counts days from today on the store's clock, not from the date in UTC", () => {
    setTimezone("Asia/Jakarta");
    // 20:00 UTC on 31 October is 1 November in Jakarta, so tomorrow there is the 2nd (UTC's own tomorrow is the 1st).
    const now = new Date("2026-10-31T20:00:00Z");
    expect(storeDay(0, now)).toBe("2026-11-01");
    expect(storeDay(1, now)).toBe("2026-11-02");
    expect(storeDay(-1, now)).toBe("2026-10-31");
  });

  it("crosses a month and a year", () => {
    setTimezone("UTC");
    expect(storeDay(1, new Date("2026-12-31T10:00:00Z"))).toBe("2027-01-01");
    expect(storeDay(-1, new Date("2026-03-01T10:00:00Z"))).toBe("2026-02-28");
  });
});

describe("storeToday", () => {
  it("reads the day on the store's clock, not the browser's", () => {
    setTimezone("Asia/Jakarta");
    // 20:00 UTC on 31 October is already 1 November in Jakarta.
    expect(storeToday(new Date("2026-10-31T20:00:00Z"))).toBe("2026-11-01");
  });
});

describe("periodRange", () => {
  it("covers the day, the week from Monday, the month and the year so far", () => {
    expect(periodRange("day", TODAY, TODAY)).toEqual([TODAY, TODAY]);
    expect(periodRange("week", TODAY, TODAY)).toEqual(["2026-11-23", TODAY]);
    expect(periodRange("month", TODAY, TODAY)).toEqual(["2026-11-01", TODAY]);
    expect(periodRange("year", TODAY, TODAY)).toEqual(["2026-01-01", TODAY]);
  });

  it("covers a past period whole", () => {
    expect(periodRange("week", "2026-11-04", TODAY)).toEqual(["2026-11-02", "2026-11-08"]);
    expect(periodRange("month", "2026-02-10", TODAY)).toEqual(["2026-02-01", "2026-02-28"]);
    expect(periodRange("year", "2025-06-01", TODAY)).toEqual(["2025-01-01", "2025-12-31"]);
  });

  it("starts a week that begins on a Sunday on the Monday before it", () => {
    expect(periodRange("week", "2026-11-22", TODAY)).toEqual(["2026-11-16", "2026-11-22"]);
  });
});

describe("isCurrentPeriod", () => {
  it("is true for any day of the period running now", () => {
    expect(isCurrentPeriod("week", "2026-11-23", TODAY)).toBe(true);
    expect(isCurrentPeriod("month", "2026-11-01", TODAY)).toBe(true);
    expect(isCurrentPeriod("month", "2026-10-31", TODAY)).toBe(false);
  });
});

describe("stepAnchor", () => {
  it("steps back from the current period to a day inside the one before", () => {
    expect(stepAnchor("day", null, -1, TODAY)).toBe("2026-11-26");
    expect(stepAnchor("week", null, -1, TODAY)).toBe("2026-11-20");
    expect(stepAnchor("month", null, -1, TODAY)).toBe("2026-10-27");
    expect(stepAnchor("year", null, -1, TODAY)).toBe("2025-11-27");
  });

  it("keeps stepping back, and forward again to the current period, which is null", () => {
    const month = stepAnchor("month", "2026-10-27", -1, TODAY);
    expect(month).toBe("2026-09-27");
    expect(stepAnchor("month", "2026-10-27", 1, TODAY)).toBeNull();
  });

  it("never steps past the current period", () => {
    expect(stepAnchor("day", null, 1, TODAY)).toBeNull();
    expect(stepAnchor("week", "2026-11-20", 1, TODAY)).toBeNull();
  });

  it("lands inside a shorter month rather than spilling into the next", () => {
    expect(stepAnchor("month", null, -1, "2026-03-31")).toBe("2026-02-28");
  });
});

describe("resolveSelection", () => {
  it("resolves the current period, a past one and a custom range, in either order of ends", () => {
    expect(resolveSelection(currentPeriod("week"), TODAY)).toEqual(["2026-11-23", TODAY]);
    expect(
      resolveSelection({ period: "month", anchor: "2026-09-15", range: [null, null] }, TODAY),
    ).toEqual(["2026-09-01", "2026-09-30"]);
    expect(
      resolveSelection(
        { period: "custom", anchor: null, range: ["2026-11-10", "2026-11-01"] },
        TODAY,
      ),
    ).toEqual(["2026-11-01", "2026-11-10"]);
  });

  it("has no days until a custom range has both ends", () => {
    expect(
      resolveSelection({ period: "custom", anchor: null, range: ["2026-11-01", null] }, TODAY),
    ).toBeNull();
  });
});

describe("previousSpan", () => {
  it("sets a running period against the same days of the one before", () => {
    expect(previousSpan(["2026-11-27", "2026-11-27"], "day")).toEqual(["2026-11-26", "2026-11-26"]);
    // Monday to Friday against the Monday to Friday before.
    expect(previousSpan(["2026-11-23", TODAY], "week")).toEqual(["2026-11-16", "2026-11-20"]);
    expect(previousSpan(["2026-11-01", TODAY], "month")).toEqual(["2026-10-01", "2026-10-27"]);
    expect(previousSpan(["2026-01-01", TODAY], "year")).toEqual(["2025-01-01", "2025-11-27"]);
  });

  it("sets a whole period against the whole one before, whatever its length", () => {
    expect(previousSpan(["2026-10-01", "2026-10-31"], "month")).toEqual([
      "2026-09-01",
      "2026-09-30",
    ]);
    expect(previousSpan(["2026-11-01", "2026-11-30"], "month")).toEqual([
      "2026-10-01",
      "2026-10-31",
    ]);
    expect(previousSpan(["2026-03-01", "2026-03-31"], "month")).toEqual([
      "2026-02-01",
      "2026-02-28",
    ]);
    expect(previousSpan(["2026-11-09", "2026-11-15"], "week")).toEqual([
      "2026-11-02",
      "2026-11-08",
    ]);
    expect(previousSpan(["2025-01-01", "2025-12-31"], "year")).toEqual([
      "2024-01-01",
      "2024-12-31",
    ]);
  });

  it("sets a custom range against as many days just before it", () => {
    expect(previousSpan(["2026-11-10", "2026-11-16"])).toEqual(["2026-11-03", "2026-11-09"]);
    expect(dayCount(previousSpan(["2026-11-10", "2026-11-16"]))).toBe(7);
  });
});

describe("spanLabel", () => {
  it("names a day, a run inside a month, across months and across years", () => {
    expect(spanLabel("2026-11-27", "2026-11-27")).toBe("27 Nov 2026");
    expect(spanLabel("2026-11-01", "2026-11-27")).toBe("1–27 Nov 2026");
    expect(spanLabel("2026-10-28", "2026-11-03")).toBe("28 Oct – 3 Nov 2026");
    expect(spanLabel("2025-12-30", "2026-01-02")).toBe("30 Dec 2025 – 2 Jan 2026");
  });

  it("names months alone when asked", () => {
    expect(spanLabel("2026-01-01", "2026-11-27", "month")).toBe("Jan – Nov 2026");
    expect(spanLabel("2025-12-01", "2026-02-28", "month")).toBe("Dec 2025 – Feb 2026");
    expect(spanLabel("2026-11-01", "2026-11-27", "month")).toBe("Nov 2026");
  });
});

describe("bucketDays", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    value: i + 1,
  }));

  it("sums runs of days, the last run holding what is left", () => {
    expect(bucketDays(rows, 7)).toEqual([
      { date: "2026-11-01", last: "2026-11-07", value: 28 },
      { date: "2026-11-08", last: "2026-11-10", value: 27 },
    ]);
  });

  it("keeps a day a point at size 1", () => {
    expect(bucketDays(rows, 1)).toHaveLength(10);
    expect(bucketDays([], 7)).toEqual([]);
  });

  it("sums a day each for two months or less and a week each beyond", () => {
    expect(bucketSize(31)).toBe(1);
    expect(bucketSize(62)).toBe(1);
    expect(bucketSize(63)).toBe(7);
  });
});
