import { describe, expect, it } from "vitest";
import { calendarFieldsOf } from "./calendarFields";
import type { FieldMeta } from "./types";

const f = (name: string, kind: FieldMeta["kind"], dateOnly?: boolean): FieldMeta =>
  ({ name, kind, required: false, dateOnly }) as FieldMeta;

describe("calendarFieldsOf", () => {
  it("places a record with a start and an end as a span", () => {
    expect(calendarFieldsOf([f("date_start", "date", true), f("date_end", "date", true)])).toEqual({
      start: "date_start",
      end: "date_end",
      withTime: false,
    });
  });

  it("places a record with one business date on its day", () => {
    expect(
      calendarFieldsOf([f("created_at", "date", false), f("expense_date", "date", true)]),
    ).toEqual({ start: "expense_date", withTime: false });
  });

  it("never places a record by its audit stamps", () => {
    expect(calendarFieldsOf([f("created_at", "date", false), f("updated_at", "date", false)])).toBe(
      undefined,
    );
  });

  it("keeps the time of a timestamp span", () => {
    expect(calendarFieldsOf([f("starts_at", "date", false), f("ends_at", "date", false)])).toEqual({
      start: "starts_at",
      end: "ends_at",
      withTime: true,
    });
  });
});
