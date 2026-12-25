import { afterEach, describe, expect, it } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import {
  decodeWhere,
  encodeWhere,
  isResolvableToken,
  isSafeWherePart,
  resolveFilters,
  resolveInstants,
  resolveToken,
} from "./where";

describe("where codec", () => {
  it("round-trips a filter list", () => {
    const filters = [
      { field: "status", op: "in", value: "submitted,partially_paid" },
      { field: "due_date", op: "lt", value: "2026-09-15" },
    ];
    expect(decodeWhere(encodeWhere(filters))).toEqual(filters);
  });

  it("keeps a comma, which an `in` list needs", () => {
    expect(isSafeWherePart("submitted,partially_paid")).toBe(true);
    expect(decodeWhere(encodeWhere([{ field: "status", op: "in", value: "a,b" }]))).toEqual([
      { field: "status", op: "in", value: "a,b" },
    ]);
  });

  it("drops a clause it cannot carry rather than truncating it", () => {
    // The format has no escape on purpose — see `where.ts`. A value holding a
    // separator would come back as a different, still-plausible filter, so it is
    // refused here and refused again by the overview spec test.
    expect(isSafeWherePart("a;b")).toBe(false);
    expect(isSafeWherePart("50%")).toBe(false);
    expect(encodeWhere([{ field: "note", op: "contain", value: "a;b" }])).toBeUndefined();
    expect(
      encodeWhere([
        { field: "status", op: "eq", value: "draft" },
        { field: "note", op: "contain", value: "a:b" },
      ]),
    ).toBe("status:eq:draft");
  });

  it("emits nothing for an empty list", () => {
    expect(encodeWhere([])).toBeUndefined();
  });

  it("drops a malformed clause instead of throwing", () => {
    // This value arrives from a URL — a bookmark, a pasted link, a link written
    // before a rename. A broken one should show more rows, not a stack trace.
    expect(decodeWhere("status:eq:draft;garbage")).toEqual([
      { field: "status", op: "eq", value: "draft" },
    ]);
    expect(decodeWhere(undefined)).toEqual([]);
  });

  it("keeps an empty value, which isnull carries", () => {
    expect(decodeWhere("deleted_at:isnull:1")).toEqual([
      { field: "deleted_at", op: "isnull", value: "1" },
    ]);
  });
});

describe("date tokens", () => {
  const now = new Date(2026, 8, 15); // 15 September 2026, local

  it("resolves today and offsets", () => {
    expect(resolveToken("@today", now)).toBe("2026-09-15");
    expect(resolveToken("@today-1d", now)).toBe("2026-09-14");
    expect(resolveToken("@today-30d", now)).toBe("2026-08-16");
    expect(resolveToken("@today+7d", now)).toBe("2026-09-22");
    expect(resolveToken("@today-1m", now)).toBe("2026-08-15");
    expect(resolveToken("@today-1y", now)).toBe("2025-09-15");
  });

  it("resolves the period tokens", () => {
    expect(resolveToken("@month-start", now)).toBe("2026-09-01");
    expect(resolveToken("@month-end", now)).toBe("2026-09-30");
    expect(resolveToken("@year", now)).toBe("2026");
    expect(resolveToken("@month", now)).toBe("9");
  });

  it("uses the local calendar day, not UTC", () => {
    // Late evening east of Greenwich is already tomorrow in UTC, and an aging
    // bucket that silently shifts a day is a bucket that miscounts every night.
    const evening = new Date(2026, 8, 15, 23, 30);
    expect(resolveToken("@today", evening)).toBe("2026-09-15");
  });

  it("leaves a literal alone", () => {
    expect(resolveToken("draft", now)).toBe("draft");
    expect(resolveToken("2026-01-01", now)).toBe("2026-01-01");
  });

  it("returns an unknown token unchanged, and reports it as unknown", () => {
    expect(isResolvableToken("@yesterday")).toBe(false);
    expect(resolveToken("@yesterday", now)).toBe("@yesterday");
    expect(isResolvableToken("@today-3d")).toBe(true);
    expect(isResolvableToken("draft")).toBe(true);
  });
});

describe("instant tokens", () => {
  const now = new Date("2026-11-19T03:00:00.500Z");
  const read = (value: string) => resolveInstants([{ field: "at", op: "lt", value }], now)[0].value;
  afterEach(resetTimezone);

  it("reads now, and a number of days from now, as UTC instants", () => {
    expect(read("@now")).toBe("2026-11-19T03:00:00Z");
    expect(read("@in3d")).toBe("2026-11-22T03:00:00Z");
  });

  it("reads a day as the store's midnight, and its end as the next one", () => {
    setTimezone("Asia/Jakarta");
    expect(read("@day-2026-11-01")).toBe("2026-10-31T17:00:00Z");
    expect(read("@dayend-2026-11-19")).toBe("2026-11-19T17:00:00Z");
  });

  it("leaves a plain value and an unknown token as written", () => {
    expect(read("80")).toBe("80");
    expect(read("@soon")).toBe("@soon");
  });

  it("travels in a link as the token: an instant could not be carried", () => {
    const filters = [{ field: "ends_at", op: "lt", value: "@in3d" }];
    expect(decodeWhere(encodeWhere(resolveFilters(filters, now)))).toEqual(filters);
    expect(isResolvableToken("@in3d")).toBe(true);
    expect(isResolvableToken("@day-2026-11-01")).toBe(true);
  });
});
