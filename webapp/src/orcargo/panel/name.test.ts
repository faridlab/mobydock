import { describe, expect, it } from "vitest";
import { isLocal, unserved, wrongName } from "./name";
import cases from "./names.json";

describe("a name while it is typed", () => {
  it("is refused as the program refuses it", () => {
    for (const { written, wrong, local } of cases) {
      expect(wrongName(written), JSON.stringify(written)).toBe(wrong);
      if (wrong === null) expect(isLocal(written), JSON.stringify(written)).toBe(local);
    }
  });

  it("is refused by a gateway that does not serve its kind", () => {
    expect(unserved("shop.localhost", false)).toBeNull();
    expect(unserved("shop.example.com", true)).toBeNull();
    expect(unserved("Shop.LocalHost.", true)).toMatch(/serves no \.localhost names/);
    expect(unserved("shop.example.com", false)).toMatch(/for this machine only/);
  });
});
