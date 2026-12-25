import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installPlatform,
  isInstalledApp,
  promptInstall,
  watchInstallPrompt,
} from "./installPrompt";

/** The event Chromium fires, with a dialog that answers as the test says. */
function offer(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  };
  event.prompt = vi.fn(() => Promise.resolve());
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

let stop: () => void;
beforeEach(() => {
  stop = watchInstallPrompt(window);
});
afterEach(() => stop());

describe("the browser's install dialog", () => {
  it("offers nothing until the browser announces it, and holds the announcement back from the browser's own bar", async () => {
    expect(await promptInstall()).toBe("unavailable");
    const event = offer("accepted");
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("shows the dialog once, and says what the person chose", async () => {
    const event = offer("dismissed");
    window.dispatchEvent(event);
    expect(await promptInstall()).toBe("dismissed");
    expect(event.prompt).toHaveBeenCalledTimes(1);
    // The browser's offer is spent: a second press has nothing to show.
    expect(await promptInstall()).toBe("unavailable");
  });

  it("knows the app is installed once the browser says so", async () => {
    window.dispatchEvent(offer("accepted"));
    window.dispatchEvent(new Event("appinstalled"));
    expect(await promptInstall()).toBe("unavailable");
  });
});

describe("what kind of device it is", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
  const MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
  const WINDOWS =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";

  it("tells iPhone, Android and a computer apart", () => {
    expect(installPlatform(IPHONE, 5)).toBe("ios");
    expect(installPlatform(ANDROID, 5)).toBe("android");
    expect(installPlatform(WINDOWS, 0)).toBe("desktop");
  });

  it("reads an iPad, which calls itself a Mac, by its touch screen", () => {
    expect(installPlatform(MAC, 5)).toBe("ios");
    expect(installPlatform(MAC, 0)).toBe("desktop");
  });
});

describe("running as an installed app", () => {
  const win = (standalone: boolean, flag?: boolean) =>
    ({
      matchMedia: () => ({ matches: standalone }),
      navigator: { standalone: flag },
    }) as unknown as Window;

  it("is true in a window of its own, or from an iPhone's home screen", () => {
    expect(isInstalledApp(win(true))).toBe(true);
    expect(isInstalledApp(win(false, true))).toBe(true);
    expect(isInstalledApp(win(false))).toBe(false);
  });
});
