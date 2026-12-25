import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OptionCard, OptionGroup } from "./controls";

afterEach(cleanup);

const mount = (ui: React.ReactNode) => render(<MantineProvider env="test">{ui}</MantineProvider>);

function Plans() {
  const [plan, setPlan] = useState("basic");
  return (
    <OptionGroup label="Plan">
      {["basic", "pro"].map((p) => (
        <OptionCard key={p} title={p} selected={plan === p} onSelect={() => setPlan(p)}>
          <span>{`${p} detail`}</span>
        </OptionCard>
      ))}
    </OptionGroup>
  );
}

const checked = (name: RegExp) => screen.getByRole("radio", { name }).getAttribute("aria-checked");

describe("OptionCard", () => {
  it("is one choice of a named set, and only the chosen tile shows its detail", () => {
    mount(<Plans />);
    expect(screen.getByRole("radiogroup", { name: "Plan" })).toBeTruthy();
    expect(checked(/basic/)).toBe("true");
    expect(checked(/pro/)).toBe("false");
    expect(screen.getByText("basic detail")).toBeTruthy();
    expect(screen.queryByText("pro detail")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /pro/ }));

    expect(checked(/pro/)).toBe("true");
    expect(checked(/basic/)).toBe("false");
    expect(screen.getByText("pro detail")).toBeTruthy();
    expect(screen.queryByText("basic detail")).toBeNull();
  });

  it("cannot be chosen while disabled", () => {
    const onSelect = vi.fn();
    mount(<OptionCard title="Enterprise" selected={false} disabled onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("radio", { name: /Enterprise/ }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});
