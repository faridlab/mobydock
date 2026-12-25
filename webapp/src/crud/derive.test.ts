import { describe, expect, it } from "vitest";
import { derivationsOf, deriveText } from "./derive";
import type { FieldMeta } from "./types";

const text = (name: string): FieldMeta => ({ name, kind: "string", required: false });

describe("a field filled in from another", () => {
  it("reads an address name and a code off the words", () => {
    expect(deriveText("Mesin Bor 12V & Aksesori", "slug")).toBe("mesin-bor-12v-aksesori");
    expect(deriveText("  Crème brûlée ", "slug")).toBe("creme-brulee");
    expect(deriveText("Daya listrik (W)", "snake")).toBe("daya_listrik_w");
    expect(deriveText("12 volt", "snake")).toBe("x_12_volt");
    expect(deriveText("", "slug")).toBe("");
  });

  it("derives a slug from the record's name unless the resource says otherwise", () => {
    expect(derivationsOf({}, [text("name"), text("slug")])).toEqual([
      { field: "slug", from: "name", style: "slug" },
    ]);
    expect(derivationsOf({}, [text("label"), text("slug")])[0]?.from).toBe("label");
    expect(derivationsOf({}, [text("name")])).toEqual([]);
    expect(
      derivationsOf({ derived: { code: { from: "label", style: "snake" } } }, [
        text("label"),
        text("code"),
        text("slug"),
      ]),
    ).toEqual([{ field: "code", from: "label", style: "snake" }]);
  });
});
