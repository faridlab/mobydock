import { describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { currentPeriod } from "@/lib/period";
import { againstWords, reportSpans } from "./reportPeriod";

const TODAY = "2026-11-27";

describe("the days a report page reads", () => {
  it("reads the running month so far against the same days of the month before", () => {
    const spans = reportSpans(currentPeriod("month"), TODAY);
    expect(spans?.span).toEqual(["2026-11-01", "2026-11-27"]);
    expect(spans?.previous).toEqual(["2026-10-01", "2026-10-27"]);
  });

  it("reads a past whole period against the whole one before it", () => {
    const spans = reportSpans(
      { period: "month", anchor: "2026-10-15", range: [null, null] },
      TODAY,
    );
    expect(spans?.span).toEqual(["2026-10-01", "2026-10-31"]);
    expect(spans?.previous).toEqual(["2026-09-01", "2026-09-30"]);
  });

  it("reads a custom range against as many days just before it", () => {
    const spans = reportSpans(
      { period: "custom", anchor: null, range: ["2026-11-10", "2026-11-16"] },
      TODAY,
    );
    expect(spans?.previous).toEqual(["2026-11-03", "2026-11-09"]);
  });

  it("has no days while a custom range misses an end", () => {
    expect(
      reportSpans({ period: "custom", anchor: null, range: ["2026-11-10", null] }, TODAY),
    ).toBeNull();
  });
});

describe("what the figures are compared with, in words", () => {
  it("names a calendar period, and counts the days of a custom range", () => {
    setLocale("en");
    expect(againstWords("month", ["2026-10-01", "2026-10-27"])).toBe("the month before");
    expect(againstWords("custom", ["2026-11-03", "2026-11-09"])).toBe("the 7 days before");
  });
});
