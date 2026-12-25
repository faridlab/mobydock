import { afterEach, describe, expect, it } from "vitest";
import "@/resources";
import { registerResources } from "@/crud/registry";
import { resetI18n, setLocale } from "@/lib/i18n";
import { res } from "@/test/fixtures";
import { menuApps, resetMenu } from "./index";

afterEach(() => {
  resetMenu();
  resetI18n();
});

describe("the derived menu's own names", () => {
  it("re-words the fallback group when the language switches, without a reload", () => {
    // A name no group of the example taxonomy claims lands in the fallback group.
    registerResources([
      res({ name: "memo", entity: "Memo", label: { singular: "Memo", plural: "Memos" } }),
    ]);
    const other = () => menuApps().find((app) => app.id === "other");
    expect(other()?.name).toBe("Other");
    expect(other()?.sections[0]?.label).toBe("Other");
    setLocale("id");
    expect(other()?.name).toBe("Lainnya");
    expect(other()?.sections[0]?.label).toBe("Lainnya");
    setLocale("en");
    expect(other()?.name).toBe("Other");
  });
});
