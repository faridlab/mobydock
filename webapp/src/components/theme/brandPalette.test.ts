import { beforeEach, describe, expect, it, vi } from "vitest";

const INDIGO = [
  "#eef1fa",
  "#dde3f5",
  "#c0cbeb",
  "#a1b1e0",
  "#8598d5",
  "#6a80c6",
  "#3f56a8",
  "#2c3d7f",
  "#22306a",
  "#1a2554",
];

beforeEach(() => vi.resetModules());

describe("the brand palette", () => {
  it("is the skeleton's teal until a product sets its own", async () => {
    const { theme } = await import("./theme");
    expect(theme.colors?.brand?.[6]).toBe("#34b4b5");
  });

  it("is a product's own when it is set before the theme is built", async () => {
    const { setBrandPalette } = await import("./brandPalette");
    setBrandPalette(INDIGO);
    const { theme } = await import("./theme");
    expect(theme.colors?.brand?.[6]).toBe("#3f56a8");
    expect(theme.colors?.brand).toHaveLength(10);
  });

  it("refuses a palette that is not ten colours", async () => {
    const { setBrandPalette } = await import("./brandPalette");
    expect(() => setBrandPalette(INDIGO.slice(0, 9))).toThrow(/ten colours/);
    expect(() => setBrandPalette([...INDIGO.slice(0, 9), "blue"])).toThrow(/ten colours/);
  });

  it("refuses to be set after the theme was built, rather than change nothing", async () => {
    const { setBrandPalette } = await import("./brandPalette");
    await import("./theme");
    expect(() => setBrandPalette(INDIGO)).toThrow(/after the theme was built/);
  });
});
