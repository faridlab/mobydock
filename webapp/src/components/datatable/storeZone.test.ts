import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dateRanges } from "@/components/form/DateRangeInput";
import { type FilterDef, filterSpecs } from "@/crud/listFilters";
import { resetTimezone, setTimezone } from "@/lib/format";
import { resolvePreset } from "./DateRangeFilter";

// A day a person picks is the store's day, wherever their browser is. The browser here is in Los Angeles and the
// store in Jakarta, fifteen hours ahead: at this instant it is 31 October there and already 1 November in the store.
beforeEach(() => {
  vi.stubEnv("TZ", "America/Los_Angeles");
  vi.useFakeTimers({ now: new Date("2026-10-31T20:00:00Z") });
  setTimezone("Asia/Jakarta");
});

afterEach(() => {
  resetTimezone();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const paidAt = { field: "paid_at", control: "date", label: "Paid" } as unknown as FilterDef;

describe("date bounds on the store's clock", () => {
  it("runs with a browser zone that is not the store's", () => {
    expect(new Date().getTimezoneOffset()).toBe(420);
  });

  it("sends a chosen day as the moments the store's day starts and ends", () => {
    expect(filterSpecs(paidAt, { from: "2026-03-01", to: "2026-03-01" })).toEqual([
      { field: "paid_at", op: "gte", value: "2026-02-28T17:00:00.000Z" },
      { field: "paid_at", op: "lte", value: "2026-03-01T16:59:59.999Z" },
    ]);
  });

  it.each([
    ["today", "2026-10-31T17:00:00.000Z", "2026-11-01T16:59:59.999Z"],
    ["yesterday", "2026-10-30T17:00:00.000Z", "2026-10-31T16:59:59.999Z"],
    ["last7", "2026-10-25T17:00:00.000Z", "2026-11-01T16:59:59.999Z"],
    ["thisMonth", "2026-10-31T17:00:00.000Z", "2026-11-30T16:59:59.999Z"],
    ["lastMonth", "2026-09-30T17:00:00.000Z", "2026-10-31T16:59:59.999Z"],
    ["thisYear", "2025-12-31T17:00:00.000Z", "2026-12-31T16:59:59.999Z"],
  ] as const)("reads the preset %s on the store's clock", (preset, start, end) => {
    const range = resolvePreset(preset);
    expect([range?.start.toISOString(), range?.end.toISOString()]).toEqual([start, end]);
  });

  it("offers today, this week and this month of the store beside a date range input", () => {
    expect(dateRanges.today()).toEqual(["2026-11-01", "2026-11-01"]);
    expect(dateRanges.thisWeek()).toEqual(["2026-11-01", "2026-11-07"]);
    expect(dateRanges.thisMonth()).toEqual(["2026-11-01", "2026-11-30"]);
  });
});
