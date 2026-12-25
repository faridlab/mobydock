import { describe, expect, it } from "vitest";
import { instant, toLocalInput } from "./localTime";

describe("datetime-local values", () => {
  it("shows a UTC instant in the browser's own time, and reads it back as the same instant", () => {
    const iso = "2026-11-18T03:05:00.000Z";
    const local = toLocalInput(iso);
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(instant(local)).toBe(iso);
  });

  it("is blank for nothing or an unreadable value, and nothing for a blank field", () => {
    expect(toLocalInput(null)).toBe("");
    expect(toLocalInput("not a date")).toBe("");
    expect(instant("")).toBeNull();
  });
});
