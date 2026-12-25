import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdaptiveSheet, SHEET_BELOW } from "./shared";

/** A screen this wide: `(max-width: Npx)` matches when the screen is no wider than N. */
function screenWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY);
    return {
      matches: width <= max,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    };
  }) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  if (!("ResizeObserver" in window))
    Object.defineProperty(window, "ResizeObserver", {
      configurable: true,
      value: class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    });
});
afterEach(cleanup);

const show = (
  opened: boolean,
  onClose = vi.fn(),
  children: Parameters<typeof AdaptiveSheet>[0]["children"] = <p>inside</p>,
) =>
  render(
    <MantineProvider env="test">
      <AdaptiveSheet
        opened={opened}
        onClose={onClose}
        title="Edit row"
        footer={<button type="button">Done</button>}
      >
        {children}
      </AdaptiveSheet>
    </MantineProvider>,
  );

describe("AdaptiveSheet", () => {
  it("opens as a dialog on a wide screen, with its title, content and footer", () => {
    screenWidth(1280);
    show(true);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Edit row")).toBeTruthy();
    expect(screen.getByText("inside")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    expect(document.querySelector(".mantine-Drawer-content")).toBeNull();
  });

  it("rises from the foot of a phone, with the same title, content and footer", () => {
    screenWidth(SHEET_BELOW - 1);
    show(true);
    expect(document.querySelector(".mantine-Drawer-content")).not.toBeNull();
    expect(screen.getByText("Edit row")).toBeTruthy();
    expect(screen.getByText("inside")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("switches at the breakpoint: the width itself is still a dialog", () => {
    screenWidth(SHEET_BELOW);
    show(true);
    expect(document.querySelector(".mantine-Drawer-content")).toBeNull();
  });

  it("mounts nothing while closed", () => {
    screenWidth(1280);
    show(false);
    expect(screen.queryByText("inside")).toBeNull();
  });

  it("tells its content which view it is in", () => {
    screenWidth(375);
    show(true, vi.fn(), ({ phone }) => <p>{phone ? "phone view" : "wide view"}</p>);
    expect(screen.getByText("phone view")).toBeTruthy();
    cleanup();
    screenWidth(1280);
    show(true, vi.fn(), ({ phone }) => <p>{phone ? "phone view" : "wide view"}</p>);
    expect(screen.getByText("wide view")).toBeTruthy();
  });

  it("closes through the close button", () => {
    screenWidth(1280);
    const onClose = vi.fn();
    show(true, onClose);
    fireEvent.click(document.querySelector("button.mantine-Modal-close") as Element);
    expect(onClose).toHaveBeenCalled();
  });
});
