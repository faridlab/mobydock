import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QueueRow } from "./QueueRow";

describe("QueueRow", () => {
  it("keeps the title while drawing a different person's initials", () => {
    render(
      <MantineProvider>
        <QueueRow name="Order 438" avatarName="Dewi Lestari" />
        <QueueRow name="Ayu Santoso" />
      </MantineProvider>,
    );
    expect(within(screen.getByRole("button", { name: /Order 438/ })).getByText("DL")).toBeTruthy();
    expect(
      within(screen.getByRole("button", { name: /Ayu Santoso/ })).getByText("AS"),
    ).toBeTruthy();
  });
});
