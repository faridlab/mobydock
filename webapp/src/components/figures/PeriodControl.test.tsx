import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentPeriod, type PeriodSelection, resolveSelection } from "@/lib/period";
import { PeriodControl } from "./PeriodControl";

afterEach(cleanup);

const TODAY = "2026-11-27";

function Harness({
  start = currentPeriod("month"),
  seen,
}: {
  start?: PeriodSelection;
  seen?: (s: PeriodSelection) => void;
}) {
  const [value, setValue] = useState(start);
  return (
    <MantineProvider>
      <PeriodControl
        today={TODAY}
        value={value}
        onChange={(next) => {
          seen?.(next);
          setValue(next);
        }}
      />
      <output data-testid="span">{(resolveSelection(value, TODAY) ?? []).join(" to ")}</output>
    </MantineProvider>
  );
}

const span = () => screen.getByTestId("span").textContent;

describe("PeriodControl", () => {
  it("offers the five periods and marks the chosen one", () => {
    render(<Harness />);
    for (const name of ["Day", "Week", "Month", "Year", "Custom"]) {
      expect(screen.getByRole("tab", { name })).toBeTruthy();
    }
    expect(screen.getByRole("tab", { name: "Month" }).getAttribute("aria-selected")).toBe("true");
    expect(span()).toBe("2026-11-01 to 2026-11-27");
  });

  it("names the span on screen on the button that opens the calendar", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Choose a period, now 1–27 Nov 2026" })).toBeTruthy();
  });

  it("steps back to past periods and forward to the current one, and stops there", () => {
    render(<Harness />);
    const next = screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(span()).toBe("2026-10-01 to 2026-10-31");
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(span()).toBe("2026-09-01 to 2026-09-30");

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(span()).toBe("2026-11-01 to 2026-11-27");
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("goes back to the period running now when another period is chosen", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(screen.getByRole("tab", { name: "Week" }));
    expect(span()).toBe("2026-11-23 to 2026-11-27");
    expect(screen.getByRole("button", { name: "Previous week" })).toBeTruthy();
  });

  it("starts a custom range on the days that were on screen", () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    fireEvent.click(screen.getByRole("tab", { name: "Custom" }));
    expect(seen).toHaveBeenLastCalledWith({
      period: "custom",
      anchor: null,
      range: ["2026-11-01", "2026-11-27"],
    });
    expect(screen.queryByRole("button", { name: /Previous/ })).toBeNull();
    expect(span()).toBe("2026-11-01 to 2026-11-27");
  });
});
