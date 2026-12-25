import { describe, expect, it } from "vitest";
import { inboxPosition, NARROW_RAIL } from "./Rail";

describe("the inbox beside the rail", () => {
  it("opens beside the rail on a wide screen", () => {
    expect(inboxPosition(false)).toBe("right-end");
    expect(inboxPosition(undefined)).toBe("right-end");
  });

  it("opens upward on a narrow screen, where a panel beside the rail would leave the screen", () => {
    expect(inboxPosition(true)).toBe("top-start");
  });

  it("treats a phone held upright as narrow", () => {
    expect(NARROW_RAIL).toBe("(max-width: 30em)");
  });
});
