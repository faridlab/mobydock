import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDates, DateListInput } from "./DateListInput";

afterEach(cleanup);

describe("a list of dates", () => {
  it("adds a date kept sorted, and drops repeats, bad text and what goes over the cap", () => {
    expect(addDates(["2026-12-25"], "2026-12-24")).toEqual(["2026-12-24", "2026-12-25"]);
    expect(addDates(["2026-12-25"], "2026-12-25")).toEqual(["2026-12-25"]);
    expect(addDates([], "25/12/2026")).toEqual([]);
    expect(addDates([], "2026-13-45")).toEqual([]);
    expect(addDates(["2026-12-25"], "2026-12-26", 1)).toEqual(["2026-12-25"]);
  });

  const draw = (value: string[], onChange = vi.fn(), maxItems?: number) =>
    render(
      <MantineProvider>
        <DateListInput value={value} onChange={onChange} label="Holidays" maxItems={maxItems} />
      </MantineProvider>,
    );

  it("says there are none yet, and offers Add only for a picked date", () => {
    draw([]);
    expect(screen.getByText("No dates yet.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds the picked date", () => {
    const onChange = vi.fn();
    draw(["2026-12-25"], onChange);
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2026-12-24" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onChange).toHaveBeenCalledWith(["2026-12-24", "2026-12-25"]);
  });

  it("removes a date from its own pill", () => {
    const onChange = vi.fn();
    draw(["2026-12-24", "2026-12-25"], onChange);
    fireEvent.click(screen.getByRole("button", { name: "Remove 24 Dec 2026" }));
    expect(onChange).toHaveBeenCalledWith(["2026-12-25"]);
  });

  it("stops taking dates at the cap", () => {
    draw(["2026-12-25"], vi.fn(), 1);
    expect((screen.getByLabelText("Pick a date") as HTMLInputElement).disabled).toBe(true);
  });
});
