/// <reference types="node" />
// Style sheets are read from disk: under Vitest a `.css` import comes back empty.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Checkbox, MantineProvider, Radio, Switch } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import c from "./controls.module.css";
import { theme } from "./theme";

afterEach(cleanup);

const sheet = readFileSync(path.join(import.meta.dirname, "controls.module.css"), "utf8");

/** The declarations of the first rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const at = sheet.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return sheet.slice(sheet.indexOf("{", at) + 1, sheet.indexOf("}", at));
};

function Toggles() {
  const [on, setOn] = useState(false);
  const [ticked, setTicked] = useState(false);
  return (
    <MantineProvider theme={theme}>
      <Switch label="Has options" checked={on} onChange={(e) => setOn(e.currentTarget.checked)} />
      <Checkbox
        label="Send me news"
        checked={ticked}
        onChange={(e) => setTicked(e.currentTarget.checked)}
      />
    </MantineProvider>
  );
}

function Radios() {
  const [value, setValue] = useState("a");
  return (
    <MantineProvider theme={theme}>
      <Radio.Group value={value} onChange={setValue}>
        <Radio value="a" label="First" description="A longer line under the first choice" />
        <Radio value="b" label="Second" description="Another line under the second choice" />
      </Radio.Group>
    </MantineProvider>
  );
}

describe("the click area of a radio", () => {
  // The label of a radio stretches to the width of its column, which a description under it sets, so a click beside
  // its text selected it. A browser walk proves the empty space; here the label must be as wide as its text.
  it("keeps the label as wide as its text", () => {
    const { container } = render(<Radios />);
    const label = container.querySelector(".mantine-Radio-label");
    expect(label?.tagName).toBe("LABEL");
    expect(label?.classList.contains(c.radioLabel)).toBe(true);
    expect(rule(".radioLabel")).toMatch(/align-self:\s*flex-start/);
  });

  it("still selects from the radio itself and from its own text", () => {
    render(<Radios />);
    const [first, second] = screen.getAllByRole("radio") as HTMLInputElement[];
    fireEvent.click(second as HTMLInputElement);
    expect(second?.checked).toBe(true);
    fireEvent.click(screen.getByText("First"));
    expect(first?.checked).toBe(true);
  });
});

describe("the click area of a switch and a checkbox", () => {
  // jsdom draws no layout, so where a click lands cannot be tried here. What decides it is the width of the
  // switch's root (its invisible input fills it) and of the checkbox's label: each must be only as wide as the
  // control and its text. A browser walk proves the empty space beside them.
  it("keeps what answers a click as wide as the control and its text, for both", () => {
    const { container } = render(<Toggles />);
    // The root is what the switch's invisible input is sized to, and the label body sits inside it.
    const root = container.querySelector(".mantine-Switch-root");
    expect(root?.querySelector(".mantine-Switch-body")?.tagName).toBe("LABEL");
    expect(root?.classList.contains(c.switchRoot)).toBe(true);
    const style = rule(".switchRoot");
    expect(style).toMatch(/width:\s*fit-content/);
    expect(style).toMatch(/max-width:\s*100%/);

    const label = container.querySelector(".mantine-Checkbox-label");
    expect(label?.tagName).toBe("LABEL");
    expect(label?.classList.contains(c.checkboxLabel)).toBe(true);
    expect(rule(".checkboxLabel")).toMatch(/align-self:\s*flex-start/);
  });

  it("still toggles from the control itself and from its own text", () => {
    const { container } = render(<Toggles />);
    const sw = screen.getByRole("switch") as HTMLInputElement;
    const box = screen.getByRole("checkbox") as HTMLInputElement;

    fireEvent.click(container.querySelector(".mantine-Switch-track") as Element);
    expect(sw.checked).toBe(true);
    fireEvent.click(screen.getByText("Has options"));
    expect(sw.checked).toBe(false);

    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.click(screen.getByText("Send me news"));
    expect(box.checked).toBe(false);
  });
});
