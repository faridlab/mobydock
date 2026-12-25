#!/usr/bin/env node
// Fails when the built page would not load under a strict `script-src 'self'` policy.
//
// A host that serves this build under that policy (a store platform, a hardened deployment) cannot
// run an inline script or an inline event handler. Vite and the PWA plugin can each emit one by
// default; this keeps the build from regressing without anyone noticing until the page is blank.
//
//   pnpm build && pnpm check:csp [dist/index.html]
import { readFileSync } from "node:fs";

const file = process.argv[2] ?? "dist/index.html";
const html = readFileSync(file, "utf8");
const problems = [];

for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  const attrs = m[1];
  const body = m[2].trim();
  if (!/\bsrc\s*=/.test(attrs) && body) problems.push(`an inline script: ${body.slice(0, 60)}…`);
  if (/\bsrc\s*=\s*["']?(?:https?:)?\/\//i.test(attrs))
    problems.push("a script from another origin");
}
for (const m of html.matchAll(/\son[a-z]+\s*=\s*["']/gi))
  problems.push(`an inline handler: ${m[0].trim()}`);
if (/javascript:/i.test(html)) problems.push("a javascript: URL");

// Style policy. A strict `style-src 'self' 'nonce-…'` blocks an inline <style> block and a style="…" attribute written
// into the page, so the build must not emit either. The nonce path is on when the build wrote its meta tag
// (`html.cspNonce`): the host must then replace its placeholder on every response. A script or stylesheet file from the
// page's own origin needs no nonce under `'self'`, so only the meta tag is required.
const styleProblems = [];
if (/<style\b/i.test(html)) styleProblems.push("an inline <style> block in the page");
if (/\sstyle\s*=\s*["']/i.test(html)) styleProblems.push("a style attribute in the page");
const nonceMeta = html.match(/<meta\b[^>]*property=["']csp-nonce["'][^>]*>/i);
if (nonceMeta) {
  const placeholder = nonceMeta[0].match(/nonce=["']([^"']+)["']/i)?.[1];
  if (!placeholder) styleProblems.push("the csp-nonce meta tag has no nonce value");
}
problems.push(...styleProblems);

if (problems.length) {
  console.error(`${file} would not load under a strict script-src 'self' / style-src policy:`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `${file}: no inline script, handler or foreign script; loads under script-src 'self'.` +
    (nonceMeta ? " The style nonce meta tag is present." : ""),
);
