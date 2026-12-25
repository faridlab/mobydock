import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getNotificationSound,
  playNotificationSound,
  resetNotificationSound,
  setNotificationSound,
} from "./notificationSound";

/** A stand-in for WebAudio that counts the tones started, and starts suspended like a page nobody touched. */
function installAudio(options: { state?: AudioContextState; refuseResume?: boolean } = {}) {
  const made = { contexts: 0, tones: 0, resumed: 0 };
  class FakeContext {
    state: AudioContextState = options.state ?? "suspended";
    currentTime = 0;
    destination = {};
    constructor() {
      made.contexts += 1;
    }
    resume() {
      made.resumed += 1;
      if (options.refuseResume) return Promise.reject(new Error("blocked"));
      this.state = "running";
      return Promise.resolve();
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {
          made.tones += 1;
        },
        stop() {},
      };
    }
  }
  vi.stubGlobal("AudioContext", FakeContext);
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  return made;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetNotificationSound();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetNotificationSound();
});

describe("the notification sound", () => {
  it("is off until a person switches it on, and is kept in this browser", () => {
    expect(getNotificationSound()).toBe(false);
    setNotificationSound(true);
    expect(getNotificationSound()).toBe(true);
    expect(localStorage.getItem("bb.notificationSound")).toBe("on");
    setNotificationSound(false);
    expect(localStorage.getItem("bb.notificationSound")).toBeNull();
  });

  it("makes no sound while it is switched off, even after the page was touched", async () => {
    const made = installAudio();
    window.dispatchEvent(new Event("pointerdown"));
    playNotificationSound();
    await flush();
    expect(made.tones).toBe(0);
  });

  it("makes no sound before the person has touched the page, and does not start the audio", async () => {
    const made = installAudio();
    setNotificationSound(true);
    playNotificationSound();
    await flush();
    expect(made.tones).toBe(0);
    expect(made.contexts).toBe(0);
  });

  it("plays a two-note chime once the sound is on and the page was touched", async () => {
    const made = installAudio();
    setNotificationSound(true);
    window.dispatchEvent(new Event("pointerdown"));
    playNotificationSound();
    await flush();
    expect(made.tones).toBe(2);
  });

  it("plays a preview on request even while the switch is still off", async () => {
    const made = installAudio();
    window.dispatchEvent(new Event("keydown"));
    playNotificationSound({ force: true });
    await flush();
    expect(made.tones).toBe(2);
  });

  it("stays silent and throws nothing when the browser refuses to start the audio", async () => {
    const made = installAudio({ refuseResume: true });
    setNotificationSound(true);
    window.dispatchEvent(new Event("pointerdown"));
    expect(() => playNotificationSound()).not.toThrow();
    await flush();
    expect(made.tones).toBe(0);
  });

  it("stays silent and throws nothing in a browser without WebAudio", async () => {
    (window as unknown as { AudioContext?: unknown }).AudioContext = undefined;
    setNotificationSound(true);
    window.dispatchEvent(new Event("pointerdown"));
    expect(() => playNotificationSound()).not.toThrow();
  });
});
