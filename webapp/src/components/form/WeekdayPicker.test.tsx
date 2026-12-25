import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { toggleWeekday, WeekdayPicker, weekdayName } from "./WeekdayPicker";

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("the days of the week", () => {
  it("names the ISO weekdays in the interface's language, Monday first", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => weekdayName(d))).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    expect(weekdayName(1, "short", "id")).toBe("Sen");
    expect(weekdayName(7, "long", "id")).toBe("Minggu");
  });

  it("keeps the chosen days sorted and without repeats", () => {
    expect(toggleWeekday([1, 3], 2, true)).toEqual([1, 2, 3]);
    expect(toggleWeekday([1, 2, 3], 2, false)).toEqual([1, 3]);
    expect(toggleWeekday([1], 1, true)).toEqual([1]);
  });

  it("draws seven toggles and reports a day switched on", () => {
    const onChange = vi.fn();
    render(
      <MantineProvider>
        <WeekdayPicker value={[1, 2]} onChange={onChange} label="Open days" />
      </MantineProvider>,
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
    expect((screen.getByRole("checkbox", { name: "Mon" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Fri" }));
    expect(onChange).toHaveBeenCalledWith([1, 2, 5]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Mon" }));
    expect(onChange).toHaveBeenLastCalledWith([2]);
  });
});
