import { MantineProvider } from "@mantine/core";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppDatesProvider } from "@/components/AppDatesProvider";
import { theme } from "@/components/theme/theme";
import { CalendarView, TimelineView } from "@/crud/CalendarView";
import { scheduleLabels } from "@/crud/scheduleLabels";
import { resetI18n, setLocale } from "@/lib/i18n";

/** The calendar's and the timeline's own controls follow the interface's language. */

afterEach(() => {
  cleanup();
  resetI18n();
});

const fields = { start: "starts_at", end: "ends_at", withTime: false };
const rows = [{ id: "r1", name: "Leave", starts_at: "2026-11-10", ends_at: "2026-11-12" }];

function wrap(node: React.ReactNode) {
  return render(
    <MantineProvider theme={theme}>
      <AppDatesProvider>{node}</AppDatesProvider>
    </MantineProvider>,
  );
}

const calendar = () =>
  wrap(
    <CalendarView
      fields={fields}
      rows={rows}
      date="2026-11-10"
      onDate={() => {}}
      view="month"
      onView={() => {}}
      titleOf={(r) => String(r.name)}
      toneOf={() => "neutral"}
      noun="leaves"
    />,
  );

const timeline = () =>
  wrap(
    <TimelineView
      fields={fields}
      rows={rows}
      date="2026-11-10"
      onDate={() => {}}
      laneNoun="Employee"
      rowOf={() => ({ id: "e1", label: "Ada" })}
      titleOf={(r) => String(r.name)}
      toneOf={() => "neutral"}
      noun="leaves"
    />,
  );

const labelsOf = (): string[] =>
  Array.from(document.querySelectorAll("[aria-label]")).map(
    (e) => e.getAttribute("aria-label") ?? "",
  );

describe("scheduleLabels", () => {
  it("words every control in the language in use", () => {
    expect(scheduleLabels().today).toBe("Today");
    expect(scheduleLabels().moreLabel(3)).toBe("+3 more");
    setLocale("id");
    expect(scheduleLabels().today).toBe("Hari ini");
    expect(scheduleLabels().moreLabel(3)).toBe("+3 lagi");
    expect(scheduleLabels().switchToWeekView).toBe("Ganti ke tampilan minggu");
  });
});

describe("the calendar's own controls", () => {
  it("read in English, then in Indonesian once the language switches", () => {
    calendar();
    expect(document.body.textContent).toContain("Today");
    expect(labelsOf()).toContain("Next");
    act(() => setLocale("id"));
    expect(document.body.textContent).toContain("Hari ini");
    expect(document.body.textContent).not.toContain("Today");
    expect(labelsOf()).toContain("Berikutnya");
    expect(labelsOf()).not.toContain("Next");
  });
});

describe("the timeline's own controls", () => {
  it("read in the language in use, and keep the lane noun the caller gave", () => {
    setLocale("id");
    timeline();
    expect(document.body.textContent).toContain("Hari ini");
    expect(document.body.textContent).toContain("Employee");
    expect(labelsOf()).toContain("Sebelumnya");
  });
});
