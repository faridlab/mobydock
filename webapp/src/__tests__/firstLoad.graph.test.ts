import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "..");
const SHARED_BARREL = path.join(SRC, "components/shared/index.ts");

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveFile(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null; // a package
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/** Every file under `dir`, for the globs a module expands at build time. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

function globToRegExp(glob: string): RegExp {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "(?:.*/)?")
    .replace(/\*/g, "[^/]*");
  return new RegExp(`^${body}$`);
}

/** The files a module pulls in at load: its static imports and the eager `import.meta.glob` patterns. */
function staticImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const out: string[] = [];
  const add = (spec: string) => {
    const target = resolveFile(file, spec);
    if (target) out.push(target);
  };
  // `import x from "y"`, `import "y"`, `export … from "y"`; a statement whose names are all types is erased.
  const statement =
    /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;"']*?)\s*(?:from\s*)?["']([^"']+)["']/g;
  for (const m of text.matchAll(statement)) {
    const [, kind, typeOnly, names, spec] = m;
    if (typeOnly) continue;
    if (kind === "export" && !/\bfrom\b/.test(m[0])) continue;
    const inner = names.match(/\{([^}]*)\}/)?.[1];
    if (inner && !names.replace(/\{[^}]*\}/, "").replace(/[\s,]/g, "")) {
      const specifiers = inner
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (specifiers.length > 0 && specifiers.every((s) => s.startsWith("type "))) continue;
    }
    add(spec);
  }
  for (const m of text.matchAll(
    /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|"[^"]*")\s*,\s*\{([^}]*)\}/g,
  )) {
    if (!/eager:\s*true/.test(m[2])) continue;
    for (const pattern of [...m[1].matchAll(/"([^"]+)"/g)].map((p) => p[1])) {
      const absolute = path.resolve(path.dirname(file), pattern);
      const root = absolute.slice(
        0,
        absolute.search(/[*]/) === -1 ? undefined : absolute.search(/[*]/),
      );
      const dir = root.endsWith("/") ? root : path.dirname(root);
      const re = globToRegExp(absolute);
      for (const candidate of walk(dir)) if (re.test(candidate)) out.push(candidate);
    }
  }
  return out;
}

/** Every module the start page loads before its first screen: what `main.tsx` imports, statically, all the way down. */
function firstLoadGraph(entry: string): Map<string, string | null> {
  const parent = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (!/\.(ts|tsx)$/.test(file)) continue;
    for (const dep of staticImports(file)) {
      if (parent.has(dep)) continue;
      parent.set(dep, file);
      queue.push(dep);
    }
  }
  return parent;
}

const chainTo = (graph: Map<string, string | null>, file: string): string =>
  [
    ...(function* () {
      for (let f: string | null | undefined = file; f; f = graph.get(f))
        yield path.relative(SRC, f);
    })(),
  ]
    .reverse()
    .join(" -> ");

/**
 * The start page ships in the first load whatever it imports statically. The shared-parts barrel
 * (`@/components/shared`) re-exports the form inputs, the save bar, bulk editing, the inbox frame and the report
 * parts, and the bundler cannot prove each of those modules free of side effects, so one start-page import of the
 * barrel keeps them all in the first load. Code the start page reaches imports a part from its own file; the
 * barrel stays for screens that load on demand.
 */
describe("the first load", () => {
  it("never reaches the shared-parts barrel", () => {
    const graph = firstLoadGraph(path.join(SRC, "main.tsx"));
    expect(graph.size).toBeGreaterThan(50); // the walk found the app
    const importers = [...graph.keys()]
      .filter((file) => /\.(ts|tsx)$/.test(file) && staticImports(file).includes(SHARED_BARREL))
      .map((file) => chainTo(graph, file));
    expect(importers, "import the part from its own file, not from @/components/shared").toEqual(
      [],
    );
  });

  it("leaves the screens that open on demand to their own chunks", () => {
    const graph = firstLoadGraph(path.join(SRC, "main.tsx"));
    for (const screen of ["people/MembersPage.tsx", "features/auth/TwoFactorEnrollmentPage.tsx"]) {
      const file = path.join(SRC, screen);
      expect(
        graph.has(file) ? chainTo(graph, file) : "not reached",
        `${screen} loads with a dynamic import`,
      ).toBe("not reached");
    }
  });

  it("leaves the resource registry to its own chunk", () => {
    // The registry builds every descriptor from the generated contracts and each resource's config, with the screens
    // and inputs those name: the pages before sign-in never read one, and the shell's guard fetches it
    // (`loadResources`). A static import of it from anything the start page reaches puts all of that back.
    const graph = firstLoadGraph(path.join(SRC, "main.tsx"));
    const registry = path.join(SRC, "resources/index.ts");
    expect(
      graph.has(registry) ? chainTo(graph, registry) : "not reached",
      "use loadResources() from @/crud/loadResources, not a static import of @/resources",
    ).toBe("not reached");
  });

  it("leaves the shell setup to its own chunk", () => {
    // The product's overviews, menus, search, counts and tab bar are registered by `src/shellSetup.ts`, which the
    // shell's guard fetches with the registry (`loadResources`). A static import of it from anything the start page
    // reaches puts everything those registrations import back into the first load.
    const graph = firstLoadGraph(path.join(SRC, "main.tsx"));
    const setup = path.join(SRC, "shellSetup.ts");
    expect(
      graph.has(setup) ? chainTo(graph, setup) : "not reached",
      "use loadShellSetup() from @/crud/loadResources, not a static import of @/shellSetup",
    ).toBe("not reached");
  });
});
