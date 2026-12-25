import { describe, expect, it } from "vitest";
import { wrongName } from "./name";
import cases from "./names.json";

describe("a name while it is typed", () => {
  it("is refused as the program refuses it", () => {
    for (const { written, wrong } of cases) {
      expect(wrongName(written), JSON.stringify(written)).toBe(wrong);
    }
  });
});
