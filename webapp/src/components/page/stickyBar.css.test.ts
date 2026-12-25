/// <reference types="node" />
// Style sheets are read from disk: under Vitest a `.css` import comes back empty.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(import.meta.dirname, "page.module.css"), "utf8");
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return css.slice(at, css.indexOf("}", at));
};

describe("the action bar on a phone", () => {
  it("gives long labels a line each instead of cutting them, and lets a button alone on its line fill it", () => {
    expect(block('\n.bar[data-mode="sticky"]')).toMatch(/flex-wrap:\s*wrap/);
    expect(block('\n.bar[data-mode="sticky"] .secondary')).toMatch(/flex:\s*1 1 auto/);
    expect(block('\n.bar[data-mode="sticky"] .primary')).toMatch(/flex:\s*999 1 auto/);
  });
});
