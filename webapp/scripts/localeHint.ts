// A build step that lets the page start fetching what its first screen needs while the entry script is still arriving:
// the person's language, and the sign-in page for a visitor with no session.
//
// The words of each language are a file of their own, fetched with a dynamic import once the entry script has run
// (`src/lib/i18n/core.ts`, `extendMessagesLazy`), so without a hint the first render waits for the entry, then for one
// more round trip. The page cannot say which language it needs at build time (a person may have chosen their own, kept
// in `localStorage` under `bb.locale`), and it may not carry an inline script (`script-src 'self'`). So the build writes
// a small script file, listed in the page ahead of the entry, which reads the choice (or the product's starting
// language, `VITE_LOCALE`) and adds a `modulepreload` link for that language's files only.
//
// A language's file is found by where its module lives: a dynamic entry named `messages/<code>` or `messages/<code>/index`
// (`<code>` a language code such as `en` or `pt-BR`), in the engine and in a product alike. The files a language file
// imports are listed with it, except those the page already loads.
//
// The sign-in page is a chunk of its own (`src/features/auth/LoginPage.tsx`, fetched when `/login` opens), so a visitor
// with no session would wait one more round trip for it after the entry has run. The same script therefore adds a
// `modulepreload` link for that page's files when the browser holds no cached profile (`backbone.user`, the key the
// token store writes), the way it tells a returning session from a visitor; a returning session goes to the shell and
// never fetches the sign-in page.
import type { Plugin } from "vite";

/** The part of a bundled file this step reads: the same fields as a Rollup output chunk or asset. */
export type BundleFile =
  | {
      type: "chunk";
      fileName: string;
      imports: string[];
      isDynamicEntry: boolean;
      facadeModuleId: string | null;
      /** The stylesheets the chunk's modules import (Vite lists them here). */
      viteMetadata?: { importedCss?: Set<string> };
    }
  | { type: "asset"; fileName: string; source: string | Uint8Array };

export type Bundle = Record<string, BundleFile>;

/** The sign-in page's module; its chunk and what it imports are fetched ahead for a visitor with no session. */
const SIGN_IN_MODULE = /\/features\/auth\/LoginPage\.[cm]?[jt]sx?$/;

/** The key the token store keeps the cached profile under: present for a returning session. Keep equal to `USER_KEY`. */
export const SESSION_KEY = "backbone.user";

const LANGUAGE_MODULE = /\/messages\/([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)?)(?:\/index)?\.[cm]?[jt]sx?$/;

/** The language code a module's path names (`.../messages/id/index.ts` is `id`), or null when it is not one. */
export function languageOf(moduleId: string | null): string | null {
  const found = LANGUAGE_MODULE.exec((moduleId ?? "").replaceAll("\\", "/"));
  return found ? found[1].toLowerCase() : null;
}

/** The files the page already loads: its scripts and its preloaded modules. */
export function loadedByPage(html: string, bundle: Bundle): Set<string> {
  const loaded = new Set<string>();
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)) {
    const at = m[1].indexOf("assets/");
    const name = at >= 0 ? m[1].slice(at) : m[1];
    if (bundle[name]) loaded.add(name);
  }
  return loaded;
}

/**
 * A chunk and everything it imports, less `skip` (what the page already loads); with `withStyles`, the stylesheets
 * those chunks import follow the scripts.
 */
function chunkFiles(bundle: Bundle, name: string, skip: Set<string>, withStyles = false): string[] {
  const seen = new Set<string>();
  const styles = new Set<string>();
  const visit = (file: string) => {
    const found = bundle[file];
    if (seen.has(file) || found?.type !== "chunk") return;
    seen.add(file);
    for (const css of found.viteMetadata?.importedCss ?? []) styles.add(css);
    for (const dep of found.imports) visit(dep);
  };
  visit(name);
  return [...seen, ...(withStyles ? styles : [])].filter((f) => !skip.has(f));
}

/**
 * The files to fetch for each language: the language's own file and what it imports, minus `skip`.
 * Languages are keyed by lower-case code.
 */
export function languageFiles(
  bundle: Bundle,
  skip: Set<string> = new Set(),
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const file of Object.values(bundle)) {
    if (file.type !== "chunk" || !file.isDynamicEntry) continue;
    const code = languageOf(file.facadeModuleId);
    if (!code) continue;
    out[code] = [...new Set([...(out[code] ?? []), ...chunkFiles(bundle, file.fileName, skip)])];
  }
  return out;
}

/**
 * The files of the sign-in page (its chunk and what it imports, then their stylesheets), minus `skip`; empty when the
 * build has none. A stylesheet is hinted too: the page's chunk is imported with its styles, and the browser would
 * otherwise fetch those only once the import runs, one more round trip before the form can be drawn.
 */
export function signInFiles(
  bundle: Bundle,
  skip: Set<string> = new Set(),
  module: RegExp = SIGN_IN_MODULE,
): string[] {
  const found = Object.values(bundle).find(
    (file) =>
      file.type === "chunk" &&
      file.isDynamicEntry &&
      module.test((file.facadeModuleId ?? "").replaceAll("\\", "/")),
  );
  return found ? chunkFiles(bundle, found.fileName, skip, true) : [];
}

/** The sign-in page's files (scripts and stylesheets) and the storage key that tells a returning session from a visitor. */
export interface SignInHint {
  files: string[];
  sessionKey: string;
}

/**
 * The script's text. It is plain ES5 and carries no address of its own: each file is named against `base`, the
 * build's public path, exactly as the page's own links are.
 * @param starting the product's starting language code; a language with no files here falls back to `en`.
 * @param signIn the sign-in page's files, fetched only when the browser holds no value under `sessionKey`.
 */
export function hintScript(
  files: Record<string, string[]>,
  base: string,
  starting: string,
  signIn?: SignInHint,
): string {
  const code = starting.toLowerCase().split(/[-_]/)[0] || "en";
  const visitor = signIn && signIn.files.length > 0 ? signIn : null;
  const read = visitor ? `;u=localStorage.getItem(${JSON.stringify(visitor.sessionKey)})` : "";
  const list = visitor ? `.concat(u?[]:${JSON.stringify(visitor.files)})` : "";
  const dedupe = visitor ? "o={}," : "";
  const skip = visitor ? "if(o[s[i]])continue;o[s[i]]=1;" : "";
  return `(function(){var f=${JSON.stringify(files)},p=${JSON.stringify(base)},d=${JSON.stringify(code)},${dedupe}l,u;try{l=(localStorage.getItem("bb.locale")||"").toLowerCase().split(/[-_]/)[0]${read}}catch(e){}var s=(f[l]||f[d]||f.en||[])${list};for(var i=0;i<s.length;i++){${skip}var k=document.createElement("link");k.rel="modulepreload";if(/\\.css$/.test(s[i])){k.rel="preload";k.as="style"}k.crossOrigin="";k.href=p+s[i];document.head.appendChild(k)}})();\n`;
}

/** Writes the hint script into a build and lists it in the page ahead of the entry script. */
export function localeHint(
  options: { signInModule?: RegExp | false; sessionKey?: string } = {},
): Plugin {
  let base = "/";
  let starting = "en";
  return {
    name: "locale-hint",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      base = config.base.endsWith("/") ? config.base : `${config.base}/`;
      starting = String(config.env.VITE_LOCALE || "en");
    },
    generateBundle(_options, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") return;
      const html = String(page.source);
      const all = bundle as unknown as Bundle;
      const loaded = loadedByPage(html, all);
      const files = languageFiles(all, loaded);
      const signIn =
        options.signInModule === false ? [] : signInFiles(all, loaded, options.signInModule);
      if (Object.keys(files).length === 0 && signIn.length === 0) return;
      const ref = this.emitFile({
        type: "asset",
        name: "locale-hint.js",
        source: hintScript(files, base, starting, {
          files: signIn,
          sessionKey: options.sessionKey ?? SESSION_KEY,
        }),
      });
      const tag = `<script async src="${base}${this.getFileName(ref)}"></script>`;
      page.source = html.replace(/(\s*)(<script\b[^>]*\btype="module")/, `$1${tag}$1$2`);
    },
  };
}
