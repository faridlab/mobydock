import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setWorkspaces } from "@/auth/workspace";
import { setPasswordResetMode } from "@/features/auth/forgotPassword";
import { setBackbonePasswordReset } from "@/lib/api/adapters";
import { FrameFixture, seedFixtureWorkspaces } from "./FrameFixture";

afterEach(() => {
  cleanup();
  setWorkspaces(null);
  setPasswordResetMode(null);
  setBackbonePasswordReset(false);
});

const show = (view: "switcher" | "single" | "forgot" | "reset") =>
  render(
    <MantineProvider>
      <FrameFixture view={view} />
    </MantineProvider>,
  );

describe("the frame fixture", () => {
  it("lists the workspaces in the person's menu, ticks the open one, and switches", async () => {
    await act(() => seedFixtureWorkspaces(3));
    show("switcher");
    expect(await screen.findByText("Your branches")).toBeTruthy();
    const item = (name: string) =>
      screen
        .getAllByText(name)
        .map((e) => e.closest("[role=menuitem]"))
        .find(Boolean) as HTMLElement;
    expect(item("North branch").getAttribute("aria-current")).toBe("true");
    expect(item("Harbour kiosk").getAttribute("aria-current")).toBeNull();
    fireEvent.click(item("Harbour kiosk"));
    await waitFor(() =>
      expect(screen.getByTestId("open-workspace").textContent).toBe("Harbour kiosk"),
    );
  });

  it("hides the switcher for a person with one workspace", async () => {
    await act(() => seedFixtureWorkspaces(1));
    show("single");
    expect(await screen.findByRole("menuitem", { name: "My account" })).toBeTruthy();
    expect(screen.queryByText("Your branches")).toBeNull();
    expect(screen.queryByText("Harbour kiosk")).toBeNull();
  });

  it("draws the emailed-code forgot and reset pages", async () => {
    show("forgot");
    expect(await screen.findByRole("button", { name: "Send code" })).toBeTruthy();
    cleanup();
    show("reset");
    expect(await screen.findByText(/We sent a 6-digit code to alex@example.test/)).toBeTruthy();
    expect(screen.getByLabelText("Digit 1 of the code")).toBeTruthy();
  });
});
