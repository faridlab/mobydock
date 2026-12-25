import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A session the service ended for a reason a product worded is said again on the sign-in page, until the next
 * sign-in begins. The module is loaded fresh per test so its registry starts empty.
 */
async function fresh() {
  vi.resetModules();
  return import("./sessionEnded");
}

beforeEach(() => vi.resetModules());

describe("the reason a session ended", () => {
  it("knows only the codes a product registered", async () => {
    const ended = await fresh();
    expect(ended.endsSession("idle_limit")).toBe(false);
    ended.setSessionEndReasons([{ code: "idle_limit", text: () => "Signed out after a while." }]);
    expect(ended.endsSession("idle_limit")).toBe(true);
    expect(ended.endsSession("other")).toBe(false);
    expect(ended.endsSession(undefined)).toBe(false);
  });

  it("says the noted reason until a new sign-in clears it", async () => {
    const ended = await fresh();
    ended.setSessionEndReasons([{ code: "idle_limit", text: () => "Signed out after a while." }]);
    expect(ended.sessionEndedText()).toBeNull();
    ended.noteSessionEnded("idle_limit");
    expect(ended.sessionEndedText()).toBe("Signed out after a while.");
    ended.clearSessionEnded();
    expect(ended.sessionEndedText()).toBeNull();
  });

  it("says nothing for a reason nobody worded, and reads the words when asked, not when registered", async () => {
    const ended = await fresh();
    let words = "first";
    ended.setSessionEndReasons([{ code: "idle_limit", text: () => words }]);
    ended.noteSessionEnded("unknown_reason");
    expect(ended.sessionEndedText()).toBeNull();
    ended.noteSessionEnded("idle_limit");
    words = "second";
    expect(ended.sessionEndedText()).toBe("second");
  });
});
