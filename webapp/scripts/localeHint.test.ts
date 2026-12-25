import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Bundle,
  hintScript,
  languageFiles,
  languageOf,
  loadedByPage,
  SESSION_KEY,
  signInFiles,
} from "./localeHint";

const chunk = (
  fileName: string,
  facadeModuleId: string | null,
  imports: string[] = [],
  isDynamicEntry = false,
) => ({ type: "chunk" as const, fileName, facadeModuleId, imports, isDynamicEntry });

const bundle: Bundle = {
  "assets/index-a.js": chunk("assets/index-a.js", "/app/src/main.tsx"),
  "assets/vendor-react-a.js": chunk("assets/vendor-react-a.js", null),
  "assets/en-a.js": chunk(
    "assets/en-a.js",
    "/app/src/lib/i18n/messages/en/index.ts",
    ["assets/vendor-react-a.js", "assets/shared-a.js"],
    true,
  ),
  "assets/id-a.js": chunk("assets/id-a.js", "/app/src/lib/i18n/messages/id/index.ts", [], true),
  "assets/id-b.js": chunk("assets/id-b.js", "/app/src/shop/messages/id.ts", [], true),
  "assets/shared-a.js": chunk("assets/shared-a.js", null),
  "assets/Page-a.js": chunk("assets/Page-a.js", "/app/src/screens/Page.tsx", [], true),
  "assets/areas-a.js": chunk(
    "assets/areas-a.js",
    "/app/src/lib/i18n/messages/en/account.ts",
    [],
    true,
  ),
};

describe("localeHint", () => {
  it("names a language by where its module lives, and nothing else", () => {
    expect(languageOf("/app/src/lib/i18n/messages/id/index.ts")).toBe("id");
    expect(languageOf("C:\\app\\src\\messages\\pt-BR.ts")).toBe("pt-br");
    expect(languageOf("/app/src/lib/i18n/messages/en/account.ts")).toBeNull();
    expect(languageOf("/app/src/screens/Page.tsx")).toBeNull();
    expect(languageOf(null)).toBeNull();
  });

  it("lists each language's files, with what they import, minus what the page already loads", () => {
    const skip = new Set(["assets/vendor-react-a.js"]);
    expect(languageFiles(bundle, skip)).toEqual({
      en: ["assets/en-a.js", "assets/shared-a.js"],
      id: ["assets/id-a.js", "assets/id-b.js"],
    });
  });

  it("finds the files the page loads from its script and preload tags, under any base", () => {
    const html = `<script type="module" crossorigin src="/admin/assets/index-a.js"></script>
      <link rel="modulepreload" crossorigin href="/admin/assets/vendor-react-a.js">
      <link rel="icon" href="/admin/favicon.png">`;
    expect([...loadedByPage(html, bundle)].sort()).toEqual([
      "assets/index-a.js",
      "assets/vendor-react-a.js",
    ]);
  });

  it("writes a script that reads the saved language, falls back to the starting one, then to English", () => {
    const script = hintScript(
      { en: ["assets/en-a.js"], id: ["assets/id-a.js"] },
      "/admin/",
      "id-ID",
    );
    expect(script).toContain('"bb.locale"');
    expect(script).toContain('d="id"');
    expect(script).toContain('p="/admin/"');
    expect(script).toContain('"id":["assets/id-a.js"]');
    expect(script).not.toMatch(/<\/?script/);
  });

  it("runs: a saved language wins, an unknown one gives the starting language", () => {
    const run = (saved: string | null, starting: string) => {
      const links: string[] = [];
      const doc = {
        head: { appendChild: (l: { href: string }) => links.push(l.href) },
        createElement: () => ({}) as { href: string },
      };
      const storage = { getItem: () => saved };
      new Function(
        "document",
        "localStorage",
        hintScript({ en: ["a/en.js"], id: ["a/id.js"] }, "/", starting),
      )(doc, storage);
      return links;
    };
    expect(run("en", "id-ID")).toEqual(["/a/en.js"]);
    expect(run(null, "id-ID")).toEqual(["/a/id.js"]);
    expect(run("xx", "id-ID")).toEqual(["/a/id.js"]);
    expect(run(null, "fr-FR")).toEqual(["/a/en.js"]);
  });
});

describe("the sign-in page hint", () => {
  const withSignIn: Bundle = {
    ...bundle,
    "assets/LoginPage-a.js": chunk(
      "assets/LoginPage-a.js",
      "/app/src/features/auth/LoginPage.tsx",
      ["assets/vendor-react-a.js", "assets/AuthCard-a.js"],
      true,
    ),
    "assets/AuthCard-a.js": {
      ...chunk("assets/AuthCard-a.js", null, ["assets/shared-a.js"]),
      viteMetadata: { importedCss: new Set(["assets/AuthCard-a.css"]) },
    },
    "assets/Other-a.js": chunk(
      "assets/Other-a.js",
      "/app/src/features/auth/LoginPage.test.tsx",
      [],
      true,
    ),
  };

  it("finds the sign-in page's chunk and what it imports, then their stylesheets, minus what the page already loads", () => {
    const skip = new Set(["assets/vendor-react-a.js"]);
    expect(signInFiles(withSignIn, skip)).toEqual([
      "assets/LoginPage-a.js",
      "assets/AuthCard-a.js",
      "assets/shared-a.js",
      "assets/AuthCard-a.css",
    ]);
    expect(signInFiles(withSignIn, new Set(["assets/AuthCard-a.css"]))).not.toContain(
      "assets/AuthCard-a.css",
    );
  });

  it("finds nothing in a build with no sign-in page, or one that is not a chunk of its own", () => {
    expect(signInFiles(bundle)).toEqual([]);
    const inline = { ...withSignIn };
    inline["assets/LoginPage-a.js"] = chunk(
      "assets/LoginPage-a.js",
      "/app/src/features/auth/LoginPage.tsx",
      [],
      false,
    );
    expect(signInFiles(inline)).toEqual([]);
  });

  it("uses the key the token store keeps the cached profile under", () => {
    const store = readFileSync(
      path.resolve(import.meta.dirname, "../src/auth/tokenStore.ts"),
      "utf8",
    );
    expect(store).toContain(`const USER_KEY = "${SESSION_KEY}";`);
  });

  type Link = { rel?: string; as?: string; href: string };
  const runLinks = (store: Record<string, string>, signIn: boolean) => {
    const links: Link[] = [];
    const doc = {
      head: { appendChild: (l: Link) => links.push(l) },
      createElement: () => ({}) as Link,
    };
    const storage = { getItem: (key: string) => store[key] ?? null };
    new Function(
      "document",
      "localStorage",
      hintScript(
        { en: ["a/en.js", "a/shared.js"], id: ["a/id.js"] },
        "/",
        "id-ID",
        signIn
          ? { files: ["a/login.js", "a/shared.js", "a/login.css"], sessionKey: SESSION_KEY }
          : undefined,
      ),
    )(doc, storage);
    return links;
  };
  const run = (store: Record<string, string>, signIn: boolean) =>
    runLinks(store, signIn).map((l) => l.href);

  it("adds the sign-in files for a visitor with no cached profile, once each", () => {
    expect(run({ "bb.locale": "en" }, true)).toEqual([
      "/a/en.js",
      "/a/shared.js",
      "/a/login.js",
      "/a/login.css",
    ]);
  });

  it("asks for a stylesheet as a preload of style and for a script as a module preload", () => {
    const links = runLinks({ "bb.locale": "en" }, true);
    expect(links.find((l) => l.href === "/a/login.js")?.rel).toBe("modulepreload");
    const css = links.find((l) => l.href === "/a/login.css");
    expect(css?.rel).toBe("preload");
    expect(css?.as).toBe("style");
  });

  it("leaves them out for a returning session", () => {
    expect(run({ "bb.locale": "en", [SESSION_KEY]: "{}" }, true)).toEqual([
      "/a/en.js",
      "/a/shared.js",
    ]);
  });

  it("is the language hint alone when the build has no sign-in files", () => {
    expect(run({ "bb.locale": "id" }, false)).toEqual(["/a/id.js"]);
  });

  it("is plain ES5 and carries no inline script tag", () => {
    const script = hintScript({ en: ["a/en.js"] }, "/", "en", {
      files: ["a/login.js"],
      sessionKey: SESSION_KEY,
    });
    expect(script).not.toMatch(/<\/?script|=>|\blet\b|\bconst\b/);
  });
});
