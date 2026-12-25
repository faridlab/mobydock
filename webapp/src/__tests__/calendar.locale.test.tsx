import { MantineProvider } from "@mantine/core";
import { DatePicker } from "@mantine/dates";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppDatesProvider } from "@/components/AppDatesProvider";
import { theme } from "@/components/theme/theme";
import { setLocale } from "@/lib/i18n";

/** The date pickers' calendars follow the interface's language, and draw a weekend like any other day. */

afterEach(() => cleanup());

const headings = () =>
  Array.from(document.querySelectorAll("th")).map((th) => th.textContent?.trim());

function calendar() {
  return render(
    <MantineProvider theme={theme}>
      <AppDatesProvider>
        <DatePicker defaultDate="2026-11-01" />
      </AppDatesProvider>
    </MantineProvider>,
  );
}

describe("the calendar's language", () => {
  it("names the weekdays in English, starting on Monday, until the language changes", () => {
    calendar();
    expect(headings()).toEqual(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
  });

  it("names them in Indonesian, starting on Monday, once the language is Indonesian", () => {
    setLocale("id");
    calendar();
    expect(headings()).toEqual(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]);
  });

  it("re-draws an open calendar when the language switches", () => {
    calendar();
    expect(headings()[0]).toBe("Mo");
    act(() => setLocale("id"));
    expect(headings()).toEqual(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]);
    expect(document.body.textContent).toContain("November 2026");
    act(() => setLocale("en"));
    expect(headings()[0]).toBe("Mo");
  });

  it("draws weekend days like the rest, not in red", () => {
    calendar();
    expect(document.querySelectorAll("[data-weekend]")).toHaveLength(0);
    expect(document.querySelectorAll("button[data-weekend]")).toHaveLength(0);
  });
});
