import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetI18n, setLocale } from "@/lib/i18n/core";
import { watchInstallPrompt } from "@/lib/pwa/installPrompt";
import { InstallAppPage } from "./InstallAppPage";

const show = () =>
  render(
    <MantineProvider>
      <InstallAppPage />
    </MantineProvider>,
  );

/** Answers the "running as an installed app" query as asked, and every other query as the default stub does. */
const displayMode = (standalone: boolean) => {
  const before = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: standalone && query.includes("standalone"),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = before;
  };
};

let stop: () => void;
let restore: () => void;
beforeEach(() => {
  setLocale("en");
  stop = watchInstallPrompt(window);
  restore = displayMode(false);
});
afterEach(() => {
  cleanup();
  stop();
  restore();
  resetI18n();
});

describe("the install page", () => {
  it("gives the steps for every kind of device, and no install button the browser has not offered", () => {
    const { container } = show();
    expect(screen.getByRole("heading", { name: "Install the app" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install now" })).toBeNull();
    for (const kind of ["ios", "android", "desktop"]) {
      expect(container.querySelector(`[data-platform="${kind}"]`)).toBeTruthy();
    }
  });

  it("offers the browser's dialog once the browser announces it", async () => {
    show();
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" }>;
    };
    event.prompt = vi.fn(() => Promise.resolve());
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    act(() => {
      window.dispatchEvent(event);
    });
    fireEvent.click(screen.getByRole("button", { name: "Install now" }));
    await act(async () => {});
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-install="installed"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install now" })).toBeNull();
  });

  it("says so when the app is already installed", () => {
    restore();
    restore = displayMode(true);
    show();
    expect(document.querySelector('[data-install="installed"]')).toBeTruthy();
  });

  it("is worded in Indonesian", () => {
    setLocale("id");
    show();
    expect(screen.getByRole("heading", { name: "Pasang aplikasi" })).toBeTruthy();
  });
});
