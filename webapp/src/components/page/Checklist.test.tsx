import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { Checklist } from "./Checklist";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const draw = () =>
  render(
    <MantineProvider>
      <Checklist
        label="Before it opens"
        title="Ready to open?"
        items={[
          { key: "point", label: "A point on the map", done: true, hint: "never shown when done" },
          {
            key: "prices",
            label: "A price list",
            done: false,
            hint: "Add at least one row.",
            action: <button type="button">Add prices</button>,
          },
          { key: "days", label: "Open days", done: false },
        ]}
      />
    </MantineProvider>,
  );

describe("a checklist of what must hold first", () => {
  it("counts the steps behind and names the list", () => {
    draw();
    expect(screen.getByText("1 of 3 done")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Before it opens" })).toBeTruthy();
  });

  it("says done or not done in words, not by colour alone", () => {
    draw();
    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("done")).toBeTruthy();
    expect(within(items[1]).getByText("not done")).toBeTruthy();
  });

  it("shows the hint and the way to fix it only for a step still open", () => {
    draw();
    expect(screen.getByText("Add at least one row.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add prices" })).toBeTruthy();
    expect(screen.queryByText("never shown when done")).toBeNull();
  });

  it("speaks Indonesian", () => {
    setLocale("id");
    draw();
    expect(screen.getByText("1 dari 3 selesai")).toBeTruthy();
  });
});
