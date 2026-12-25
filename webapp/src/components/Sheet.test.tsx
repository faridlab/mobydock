import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BottomSheet } from "./BottomSheet";
import { Sheet } from "./Sheet";
import { theme } from "./theme/theme";

afterEach(cleanup);

function Opener() {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpened(true)}>
        Edit address
      </button>
      <Sheet
        opened={opened}
        onClose={() => setOpened(false)}
        title="Delivery address"
        footer={<button type="button">Save</button>}
      >
        <input aria-label="Street" />
      </Sheet>
    </>
  );
}

/** Opens the dialog from its button, as a person on a keyboard does. */
function open() {
  render(
    <MantineProvider theme={theme} env="test">
      <Opener />
    </MantineProvider>,
  );
  const opener = screen.getByRole("button", { name: "Edit address" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("the dialog's frame", () => {
  it("is named by its title and holds the content and the footer", async () => {
    open();
    expect(await screen.findByRole("dialog", { name: "Delivery address" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Street" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("has a close button that says what it does, and gives focus back to the opener", async () => {
    const opener = open();
    await screen.findByRole("dialog");
    await waitFor(() => expect(document.activeElement).not.toBe(opener));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await closed();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("closes on Escape and gives focus back to the opener", async () => {
    const opener = open();
    await screen.findByRole("dialog");
    await waitFor(() => expect(document.activeElement).not.toBe(opener));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await closed();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe("the phone's sheet", () => {
  it("is named by its title and its close button says what it does", async () => {
    render(
      <MantineProvider theme={theme} env="test">
        <BottomSheet opened onClose={() => {}} title="Sort and filter">
          <span>choices</span>
        </BottomSheet>
      </MantineProvider>,
    );
    expect(await screen.findByRole("dialog", { name: "Sort and filter" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });
});
