/// <reference types="node" />
// Style sheets are read from disk: under Vitest a `.css` import comes back empty.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sheet = (rel: string) =>
  readFileSync(path.resolve(import.meta.dirname, "..", "..", rel), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
const block = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the record page on a narrow screen", () => {
  it("keeps the tabs in one row that scrolls sideways, never a second row", () => {
    const list = block(sheet("crud/pages/recordPage.module.css"), ".tabsList");
    expect(list).toMatch(/flex-wrap:\s*nowrap/);
    expect(list).toMatch(/overflow-x:\s*auto/);
    expect(list).not.toMatch(/flex-wrap:\s*wrap/);
  });

  it("tightens the tabs on a phone, so the four of a record sit in 375 pixels without one half behind the edge", () => {
    const css = sheet("crud/pages/recordPage.module.css");
    const phone = css.slice(css.indexOf("@media (max-width: 640px)"));
    expect(css).toContain("@media (max-width: 640px)");
    expect(block(phone, ".tabsList")).toMatch(/padding:\s*0 6px/);
    expect(phone).toMatch(/\.tab,\s*\.more\s*\{[^}]*padding-inline:\s*8px/);
  });

  it("cuts a long slug under the name to one line instead of wrapping it", () => {
    const line = block(sheet("components/profile/profileBand.module.css"), ".placement");
    expect(line).toMatch(/white-space:\s*nowrap/);
    expect(line).toMatch(/text-overflow:\s*ellipsis/);
  });

  it("lets the line under the name wrap on a phone, where the moves sit under the name and not beside it", () => {
    const css = sheet("components/profile/profileBand.module.css");
    const phone = css.slice(css.indexOf("@media (max-width: 640px)"));
    const line = block(phone, ".profile[data-compact] .placement");
    expect(line).toMatch(/white-space:\s*normal/);
    expect(line).not.toMatch(/text-overflow/);
    expect(css.split(".profile[data-compact] .placement {")).toHaveLength(2);
  });
});
