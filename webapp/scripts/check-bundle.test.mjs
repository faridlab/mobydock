import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeBundle, formatReport } from "./check-bundle.mjs";

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A build output: `files` (name to size) under `assets/`, an `index.html` loading `entry`, a `sw.js` precaching all. */
function build(files, entry = "index.js") {
  const dir = mkdtempSync(path.join(tmpdir(), "bundle-"));
  dirs.push(dir);
  mkdirSync(path.join(dir, "assets"));
  for (const [name, size] of Object.entries(files)) {
    writeFileSync(path.join(dir, "assets", name), "x".repeat(size));
  }
  writeFileSync(
    path.join(dir, "index.html"),
    `<html><script type="module" src="/admin/assets/${entry}"></script></html>`,
  );
  const manifest = Object.keys(files)
    .map((name) => `{url:"assets/${name}",revision:null}`)
    .join(",");
  writeFileSync(path.join(dir, "sw.js"), `precacheAndRoute([${manifest}])`);
  return dir;
}

describe("check-bundle", () => {
  it("passes a build whose files are under the limit and lists the largest first", () => {
    const dir = build({ "index.js": 3000, "vendor.js": 5000, "page.js": 1000 });
    const report = analyzeBundle(dir, { limit: 10_000, top: 2 });
    expect(report.ok).toBe(true);
    expect(report.largest.map((f) => f.file)).toEqual([
      path.join("assets", "vendor.js"),
      path.join("assets", "index.js"),
    ]);
    expect(report.precache).toEqual({ count: 3, bytes: 9000 });
    expect(report.entry?.file).toBe(path.join("assets", "index.js"));
  });

  it("names the module script as the entry when a small classic script comes first", () => {
    const dir = build({ "index.js": 3000, "hint.js": 100 });
    writeFileSync(
      path.join(dir, "index.html"),
      `<html><script async src="/admin/assets/hint.js"></script><script type="module" crossorigin src="/admin/assets/index.js"></script></html>`,
    );
    const report = analyzeBundle(dir, { limit: 10_000 });
    expect(report.entry?.file).toBe(path.join("assets", "index.js"));
    expect(report.firstLoad.count).toBe(2);
  });

  it("names the start chunk the first load carries beside the entry", () => {
    const dir = build({ "index-a.js": 700, "start-b.js": 9000, "page.js": 100 }, "index-a.js");
    writeFileSync(
      path.join(dir, "index.html"),
      `<html><script type="module" crossorigin src="/admin/assets/index-a.js"></script><link rel="modulepreload" crossorigin href="/admin/assets/start-b.js"></html>`,
    );
    const report = analyzeBundle(dir, { limit: 20_000 });
    expect(report.start?.file).toBe(path.join("assets", "start-b.js"));
    expect(formatReport(report)).toContain("start chunk");
  });

  it("says nothing of a start chunk when the build has none", () => {
    const dir = build({ "index.js": 3000 });
    expect(analyzeBundle(dir, { limit: 10_000 }).start).toBeNull();
    expect(formatReport(analyzeBundle(dir, { limit: 10_000 }))).not.toContain("start chunk");
  });

  it("fails a build with a precached file over the limit and says which", () => {
    const dir = build({ "index.js": 12_000, "page.js": 100 });
    const report = analyzeBundle(dir, { limit: 10_000 });
    expect(report.ok).toBe(false);
    expect(report.overLimit.map((f) => f.file)).toEqual([path.join("assets", "index.js")]);
    expect(formatReport(report)).toContain("FAIL");
  });

  it("warns about a file near the limit without failing", () => {
    const dir = build({ "index.js": 8000 });
    const report = analyzeBundle(dir, { limit: 10_000 });
    expect(report.ok).toBe(true);
    expect(formatReport(report)).toContain("WARN");
  });
});
