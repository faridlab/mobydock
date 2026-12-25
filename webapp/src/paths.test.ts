import { describe, expect, it } from "vitest";
import { paths } from "./paths";

describe("paths.item", () => {
  it("opens the list of the resource a menu item names", () => {
    expect(paths.item("catalog", { key: "product" })).toBe("/catalog/product");
  });

  it("opens the path of a screen the product wrote itself", () => {
    expect(paths.item("settings", { key: "store-settings", to: "/settings/store" })).toBe(
      "/settings/store",
    );
  });
});
