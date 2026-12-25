import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "./ToastHost";
import { useToasts } from "./toastStore";

afterEach(() => {
  cleanup();
  useToasts.setState({ toasts: [] });
});

describe("the app's toasts", () => {
  it("draws a raised toast, and its action runs once and closes it", () => {
    render(
      <MantineProvider>
        <ToastHost />
      </MantineProvider>,
    );
    const run = vi.fn();
    act(() => useToasts.getState().toast("Price updated", { label: "Undo", run }));
    expect(screen.getByRole("status").textContent).toContain("Price updated");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
