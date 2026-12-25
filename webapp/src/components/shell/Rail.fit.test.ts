/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Reads a style sheet from disk: under Vitest a `.css` import comes back empty. */
const css = readFileSync(path.resolve(import.meta.dirname, "shell.module.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the rail on a short window", () => {
  it("scrolls its apps and keeps the foot, with the bell and the person, always on screen", () => {
    // Without this a window under about 500px tall pushed the foot below the screen edge, out of reach.
    const apps = block(".railApps");
    expect(apps).toMatch(/overflow-y:\s*auto/);
    expect(apps).toMatch(/min-height:\s*0/);
    expect(block(".railFoot")).toMatch(/flex:\s*none/);
  });
});
