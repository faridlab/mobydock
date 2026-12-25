import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setStatusTones } from "../theme/tone";
import { CountTabs } from "./CountTabs";
import { PeriodStepper } from "./PeriodStepper";
import { isStateField } from "./StateWord";
import { toneOfState } from "./ToneChip";

afterEach(() => {
  cleanup();
  setStatusTones({});
});

const mount = (ui: React.ReactNode) => render(<MantineProvider env="test">{ui}</MantineProvider>);

describe.each(["underline", "segment"] as const)("CountTabs, %s", (variant) => {
  it("marks the open view, leaves off a count not yet known and reports a pick", () => {
    const onChange = vi.fn();
    mount(
      <CountTabs
        variant={variant}
        label="Requests"
        value="open"
        onChange={onChange}
        items={[
          { value: "open", label: "Open", count: 0 },
          { value: "done", label: "Done" },
        ]}
      />,
    );
    expect(screen.getByRole("tablist", { name: "Requests" })).toBeTruthy();
    const [open, done] = screen.getAllByRole("tab");
    expect(open.getAttribute("aria-selected")).toBe("true");
    expect(done.getAttribute("aria-selected")).toBe("false");
    // A real zero shows; an unknown count is not drawn as one.
    expect(open.textContent).toBe("Open0");
    expect(done.textContent).toBe("Done");
    fireEvent.click(done);
    expect(onChange).toHaveBeenCalledWith("done");
  });
});

describe("PeriodStepper", () => {
  it("names its arrows by the step and does not step past a bound", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    mount(<PeriodStepper unit="day" onPrev={onPrev} onNext={onNext} nextDisabled />);
    fireEvent.click(screen.getByRole("button", { name: /previous day/i }));
    fireEvent.click(screen.getByRole("button", { name: /next day/i }));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
  });
});

describe("a state on a desk", () => {
  it("is a status or state field by its name", () => {
    expect(["status", "state", "row_status", "approval_state"].every(isStateField)).toBe(true);
    expect(["statement", "state_code", "estate"].some(isStateField)).toBe(false);
  });

  it("keeps the desk's own tone, unless the product set one", () => {
    expect(toneOfState("posted")).toBe("good");
    expect(toneOfState(" Overdue ")).toBe("warn");
    setStatusTones({ overdue: "bad" });
    expect(toneOfState("overdue")).toBe("crit");
  });
});
