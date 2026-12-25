import { readFileSync } from "node:fs";
import { MantineProvider } from "@mantine/core";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OFFLINE_BAR_VAR, OfflineBanner } from "./OfflineBanner";

/** A ResizeObserver that reports `height` for whatever it watches, as soon as it starts watching. */
function observeWithHeight(height: number) {
  Object.defineProperty(window, "ResizeObserver", {
    configurable: true,
    value: class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(target: Element) {
        this.cb(
          [
            {
              target,
              contentRect: { height },
              borderBoxSize: [{ blockSize: height }],
            } as unknown as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  });
}

const root = () => document.documentElement;

beforeEach(() => {
  observeWithHeight(40);
  onlineManager.setOnline(true);
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

const mount = () =>
  render(
    <MantineProvider env="test">
      <OfflineBanner />
    </MantineProvider>,
  );

describe("OfflineBanner", () => {
  it("renders nothing and reserves nothing while online", () => {
    mount();
    expect(screen.queryByRole("status")).toBeNull();
    expect(root().style.getPropertyValue(OFFLINE_BAR_VAR)).toBe("");
  });

  it("is a strip over the top edge, not a pill over the foot of the screen", () => {
    onlineManager.setOnline(false);
    mount();
    const banner = screen.getByRole("status");
    expect(banner.style.top).toBe("0px");
    expect(banner.style.bottom).toBe("");
    expect(banner.style.left).toBe("0px");
    expect(banner.style.right).toBe("0px");
  });

  it("sits under Mantine's modals and sheets (z-index 200), so one that opens is never beneath it", () => {
    onlineManager.setOnline(false);
    mount();
    expect(Number(screen.getByRole("status").style.zIndex)).toBeLessThan(200);
  });

  it("lets its sentence wrap instead of clipping it at a narrow screen", () => {
    onlineManager.setOnline(false);
    mount();
    expect(screen.getByRole("status").style.whiteSpace).not.toBe("nowrap");
    expect(screen.getByText(/Offline|offline/).style.whiteSpace).not.toBe("nowrap");
  });

  it("reserves its measured height at the top of the page while it shows, and gives it back when the signal returns", () => {
    onlineManager.setOnline(false);
    mount();
    expect(root().style.getPropertyValue(OFFLINE_BAR_VAR)).toBe("40px");
    act(() => onlineManager.setOnline(true));
    expect(root().style.getPropertyValue(OFFLINE_BAR_VAR)).toBe("");
  });

  it("gives the room back when it unmounts while offline", () => {
    onlineManager.setOnline(false);
    const view = mount();
    expect(root().style.getPropertyValue(OFFLINE_BAR_VAR)).toBe("40px");
    view.unmount();
    expect(root().style.getPropertyValue(OFFLINE_BAR_VAR)).toBe("");
  });
});

describe("the room the banner reserves is taken from the frames", () => {
  const css = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

  it("the shell frames are as tall as the page less the banner, never a bare 100dvh", () => {
    for (const file of [
      "./shell/shell.module.css",
      "./shell/sidebarHeader.module.css",
      "./shell/focusedFrame.module.css",
    ]) {
      const source = css(file);
      expect(source, file).toContain("var(--bb-app-height");
      expect(source, file).not.toMatch(/height:\s*100dvh/);
    }
  });

  it("no rule sizes a frame by the bare window height (100vh), which ignores the banner's strip", () => {
    expect(css("./theme/tokens.css")).not.toMatch(/\b100vh\b/);
  });

  it("the page starts below the banner", () => {
    expect(css("./theme/tokens.css")).toMatch(
      /--bb-app-height:\s*calc\(100dvh - var\(--bb-offline-bar/,
    );
    expect(css("./theme/tokens.css")).toMatch(/padding-top:\s*var\(--bb-offline-bar/);
  });
});
