/// <reference types="node" />
// Style sheets are read from disk: under Vitest a `.css` import comes back empty.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(import.meta.dirname, "page.module.css"), "utf8");
const block = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  return at === -1 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("a card's header on a narrow screen", () => {
  it("moves wide actions under the title instead of squeezing it into a column a few letters wide", () => {
    expect(block(".cardHead")).toMatch(/flex-wrap:\s*wrap/);
    // The title keeps a readable width of its own; actions that do not fit beside it take the next line.
    expect(block(".cardHeading")).toMatch(/flex:\s*1 1 12rem/);
    expect(block(".cardHeading")).toMatch(/min-width:\s*0/);
  });

  it("breaks a title only where a single word is wider than the card", () => {
    expect(block(".cardTitle")).toMatch(/overflow-wrap:\s*break-word/);
  });
});
