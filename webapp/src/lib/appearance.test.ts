import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A device whose light or dark setting a test can flip, and the listeners that hear of it. */
function fakeDevice(dark: boolean) {
  const listeners = new Set<() => void>();
  const device = {
    dark,
    flip(next: boolean) {
      device.dark = next;
      for (const l of listeners) l();
    },
  };
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("dark") && device.dark;
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia;
  return device;
}

const scheme = () => document.documentElement.getAttribute("data-mantine-color-scheme");

/** A fresh copy of the module, as a browser loads it on a visit. */
async function visit() {
  vi.resetModules();
  return import("./appearance");
}

const original = window.matchMedia;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-mantine-color-scheme");
});

afterEach(() => {
  window.matchMedia = original;
  localStorage.clear();
});

describe("a person's own choice of look", () => {
  it("starts light when nothing was chosen, even on a device set to dark", async () => {
    fakeDevice(false);
    const a = await visit();
    expect(a.chosenAppearance()).toBeNull();
    expect(a.getAppearance()).toBe("light");
    expect(scheme()).toBe("light");

    fakeDevice(true);
    const b = await visit();
    expect(b.getAppearance()).toBe("light");
    expect(b.resolvedScheme()).toBe("light");
    expect(scheme()).toBe("light");
  });

  it("follows a device set to dark once System is picked", async () => {
    fakeDevice(true);
    const a = await visit();
    a.chooseAppearance("system");
    expect(a.resolvedScheme()).toBe("dark");
    expect(scheme()).toBe("dark");
  });

  it("switches at once, paints the page, and is kept in this browser", async () => {
    fakeDevice(false);
    const a = await visit();
    const heard = vi.fn();
    a.subscribeAppearance(heard);

    a.chooseAppearance("dark");
    expect(a.getAppearance()).toBe("dark");
    expect(a.resolvedScheme()).toBe("dark");
    expect(scheme()).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(localStorage.getItem("bb.appearance")).toBe("dark");
    expect(a.chosenAppearance()).toBe("dark");
    expect(heard).toHaveBeenCalledTimes(1);

    a.chooseAppearance("light");
    expect(scheme()).toBe("light");
    expect(localStorage.getItem("bb.appearance")).toBe("light");
  });

  it("is the look the next visit opens in, over the device's setting", async () => {
    fakeDevice(false);
    localStorage.setItem("bb.appearance", "dark");
    const dark = await visit();
    expect(dark.getAppearance()).toBe("dark");
    expect(scheme()).toBe("dark");

    fakeDevice(true);
    localStorage.setItem("bb.appearance", "light");
    const light = await visit();
    expect(light.resolvedScheme()).toBe("light");
    expect(scheme()).toBe("light");
  });

  it("lets System follow the device while the app is open, and the other two ignore it", async () => {
    const device = fakeDevice(false);
    const a = await visit();
    a.chooseAppearance("system");
    const heard = vi.fn();
    a.subscribeAppearance(heard);

    device.flip(true);
    expect(a.resolvedScheme()).toBe("dark");
    expect(scheme()).toBe("dark");
    expect(heard).toHaveBeenCalledTimes(1);

    device.flip(false);
    expect(scheme()).toBe("light");

    a.chooseAppearance("light");
    heard.mockClear();
    device.flip(true);
    expect(scheme()).toBe("light");
    expect(heard).not.toHaveBeenCalled();

    a.chooseAppearance("system");
    expect(scheme()).toBe("dark");
  });

  it("follows a pick made in another tab", async () => {
    fakeDevice(false);
    const a = await visit();
    localStorage.setItem("bb.appearance", "dark");
    window.dispatchEvent(new StorageEvent("storage", { key: "bb.appearance" }));
    expect(a.getAppearance()).toBe("dark");
    expect(scheme()).toBe("dark");
  });

  it("is forgotten by resetAppearance, and a stored value that is not a look is ignored", async () => {
    fakeDevice(false);
    const a = await visit();
    a.chooseAppearance("dark");
    a.resetAppearance();
    expect(a.chosenAppearance()).toBeNull();
    expect(a.getAppearance()).toBe("light");
    expect(scheme()).toBe("light");

    for (const junk of ["sepia", "<script>", ""]) {
      localStorage.setItem("bb.appearance", junk);
      expect(a.chosenAppearance()).toBeNull();
    }
    localStorage.setItem("bb.appearance", "sepia");
    const b = await visit();
    expect(b.getAppearance()).toBe("light");
  });

  it("holds the light look for a product that offers no choice, whatever is stored or set on the device", async () => {
    fakeDevice(true);
    localStorage.setItem("bb.appearance", "dark");
    const a = await visit();
    expect(scheme()).toBe("dark");

    a.lockAppearance(true);
    expect(a.resolvedScheme()).toBe("light");
    expect(scheme()).toBe("light");
    // The pick is still kept, so turning the choice back on finds it.
    expect(a.getAppearance()).toBe("dark");

    a.lockAppearance(false);
    expect(scheme()).toBe("dark");
  });

  it("still switches for this visit when the browser refuses to keep it", async () => {
    fakeDevice(false);
    const a = await visit();
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => a.chooseAppearance("dark")).not.toThrow();
    expect(scheme()).toBe("dark");
    refuse.mockRestore();
  });

  it("reads as light on a browser that has no media queries", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: removing a browser API
    (window as any).matchMedia = undefined;
    const a = await visit();
    expect(a.resolvedScheme()).toBe("light");
  });
});
