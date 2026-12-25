#!/usr/bin/env node
// Reports what a build ships, and fails it when a file the service worker precaches is over its limit.
//
//   node scripts/check-bundle.mjs [dir] [--limit=<bytes>] [--warn=<bytes>] [--top=<n>]
//
// `dir` is a build's output (default `dist`). It prints the first load (what `index.html` pulls in), the
// precache (every file listed in `sw.js`) and the largest files, and exits 1 when a precached file is
// larger than `--limit`. The limit is the service worker's `maximumFileSizeToCacheInBytes` in `vite.config.ts`:
// the build already fails above it, and this check keeps that failing loudly (and visible) if that setting
// is ever raised or dropped. A file past `--warn` (default: three quarters of the limit) is flagged while the
// build still passes, so the split is made before the next screen breaks it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** Keep equal to `workbox.maximumFileSizeToCacheInBytes` in `vite.config.ts`. */
export const PRECACHE_LIMIT = 4 * 1024 * 1024;

const MIB = 1024 * 1024;
const fmt = (bytes) => `${(bytes / MIB).toFixed(2)} MiB`;
const fmtKib = (bytes) => `${(bytes / 1024).toFixed(0)} KiB`;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

/** The files `sw.js` precaches (its manifest's `url`s), or every static file when there is no service worker. */
function precachedFiles(dir) {
  const sw = path.join(dir, "sw.js");
  if (!existsSync(sw)) return { files: walk(dir), source: "all files (no sw.js)" };
  const urls = [...readFileSync(sw, "utf8").matchAll(/url:\s*"([^"]+)"/g)].map((m) => m[1]);
  const files = urls.map((u) => path.join(dir, u.split("?")[0])).filter((f) => existsSync(f));
  return { files, source: "sw.js" };
}

/** The files `index.html` loads at once (its script, its preloaded chunks and stylesheets), and its entry script. */
function firstLoad(dir) {
  const html = path.join(dir, "index.html");
  if (!existsSync(html)) return { files: [], entry: null };
  const text = readFileSync(html, "utf8");
  // Addresses carry the build's base (`/admin/assets/x.js`): the part from `assets/` on is the file.
  const resolve = (ref) =>
    path.join(dir, ref.includes("assets/") ? ref.slice(ref.indexOf("assets/")) : ref);
  const tags = [...text.matchAll(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>/g)];
  const scripts = tags.map((m) => resolve(m[2]));
  // The entry is the module script; a small classic script ahead of it (the language hint) is not the app.
  const entryTag = tags.find((m) => /\btype="module"/.test(m[1] + m[3])) ?? tags[0];
  const links = [
    ...text.matchAll(/<link[^>]+rel="(?:modulepreload|stylesheet)"[^>]+href="([^"]+)"/g),
  ].map((m) => resolve(m[1]));
  const files = [...new Set([...scripts, ...links])].filter((f) => existsSync(f));
  const entry = entryTag ? resolve(entryTag[2]) : null;
  return { files, entry: entry && existsSync(entry) ? entry : null };
}

/**
 * Measures a build's output directory.
 * @returns the sizes found, the files over `warn` and over `limit`, and whether the check passes.
 */
export function analyzeBundle(
  dir,
  { limit = PRECACHE_LIMIT, warn = Math.floor(limit * 0.75), top = 10 } = {},
) {
  const sizeOf = (f) => statSync(f).size;
  const rel = (f) => path.relative(dir, f);
  const { files, source } = precachedFiles(dir);
  const sized = files
    .map((f) => ({ file: rel(f), bytes: sizeOf(f) }))
    .sort((a, b) => b.bytes - a.bytes);
  const { files: first, entry } = firstLoad(dir);
  const startFile = first.find((f) => /^start-.*\.js$/.test(path.basename(f)));
  const firstBytes = first.reduce((sum, f) => sum + sizeOf(f), 0);
  const firstGzip = first.reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);
  return {
    dir,
    source,
    precache: { count: sized.length, bytes: sized.reduce((sum, f) => sum + f.bytes, 0) },
    firstLoad: { count: first.length, bytes: firstBytes, gzip: firstGzip },
    entry: entry ? { file: rel(entry), bytes: sizeOf(entry) } : null,
    // The app's own code the start page loads (`vite.config.ts` puts it in a chunk named `start`).
    start: startFile ? { file: rel(startFile), bytes: sizeOf(startFile) } : null,
    largest: sized.slice(0, top),
    overLimit: sized.filter((f) => f.bytes > limit),
    overWarn: sized.filter((f) => f.bytes > warn && f.bytes <= limit),
    limit,
    warn,
    ok: sized.every((f) => f.bytes <= limit),
  };
}

export function formatReport(r) {
  const lines = [`Bundle check: ${r.dir}`];
  lines.push(
    `  first load   ${r.firstLoad.count} files, ${fmt(r.firstLoad.bytes)} raw, ${fmt(r.firstLoad.gzip)} gzip`,
  );
  if (r.entry) lines.push(`  entry chunk  ${r.entry.file}  ${fmt(r.entry.bytes)}`);
  if (r.start) lines.push(`  start chunk  ${r.start.file}  ${fmt(r.start.bytes)}`);
  lines.push(
    `  precache     ${r.precache.count} files, ${fmt(r.precache.bytes)} (from ${r.source})`,
  );
  lines.push(`  limit        ${fmt(r.limit)} per precached file; flagged above ${fmt(r.warn)}`);
  lines.push("  largest files");
  for (const f of r.largest) {
    const flag = f.bytes > r.limit ? "  OVER LIMIT" : f.bytes > r.warn ? "  near limit" : "";
    lines.push(`    ${fmtKib(f.bytes).padStart(9)}  ${f.file}${flag}`);
  }
  if (r.overLimit.length > 0) {
    lines.push(
      `FAIL: ${r.overLimit.length} precached file(s) over ${fmt(r.limit)}; split them (lazy screen, vendor chunk).`,
    );
  } else if (r.overWarn.length > 0) {
    lines.push(
      `WARN: ${r.overWarn.length} file(s) over ${fmt(r.warn)}, close to the ${fmt(r.limit)} limit.`,
    );
  }
  return lines.join("\n");
}

function main(argv) {
  const flags = Object.fromEntries(
    argv.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")),
  );
  const dir = argv.find((a) => !a.startsWith("--")) ?? "dist";
  if (!existsSync(dir)) {
    console.error(`check-bundle: no build at ${dir}; run the build first.`);
    return 1;
  }
  const limit = flags.limit ? Number(flags.limit) : PRECACHE_LIMIT;
  const report = analyzeBundle(dir, {
    limit,
    warn: flags.warn ? Number(flags.warn) : Math.floor(limit * 0.75),
    top: flags.top ? Number(flags.top) : 10,
  });
  console.log(formatReport(report));
  return report.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
