import { describe, expect, it } from "vitest";
import { ignoreAbortRejections } from "./ignoreAbort";

/** An `unhandledrejection` as the browser raises it (jsdom has no constructor for it). */
function rejection(reason: unknown) {
  const event = new Event("unhandledrejection", { cancelable: true });
  Object.defineProperty(event, "reason", { value: reason });
  return event;
}

describe("ignoreAbortRejections", () => {
  it("drops a cancellation that escaped as an unhandled rejection, and nothing else", () => {
    const target = new EventTarget();
    ignoreAbortRejections(target as unknown as Window);
    const abort = rejection(new DOMException("signal is aborted without reason", "AbortError"));
    target.dispatchEvent(abort);
    expect(abort.defaultPrevented).toBe(true);
    for (const reason of [new Error("boom"), new TypeError("x"), "AbortError", null, undefined]) {
      const other = rejection(reason);
      target.dispatchEvent(other);
      expect(other.defaultPrevented).toBe(false);
    }
  });
});
