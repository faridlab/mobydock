import { describe, expect, it } from "vitest";

/**
 * OPERATOR GUARD: every filter the app writes must use an operator the list parser knows. An unknown one
 * is not an error on the wire: the service drops it and answers with the rows unfiltered, so a typo such as
 * `nin` for `notin` reads as data, not as a bug.
 *
 * Scans the literal `op: "…"` in app code. The filter panels hold their conditions in words ("is",
 * "contains") and translate through `toFilterSpec`; those words are allowed in the panel files and nowhere
 * else.
 */
const WIRE = new Set([
  "eq",
  "ne",
  "noteq",
  "gt",
  "gte",
  "gteq",
  "lt",
  "lte",
  "lteq",
  "like",
  "ilike",
  "notlike",
  "contain",
  "notcontain",
  "startwith",
  "startswith",
  "endwith",
  "endswith",
  "in",
  "notin",
  "between",
  "notbetween",
  "isnull",
  "isnotnull",
]);
const PANEL_WORDS = new Set([
  "is",
  "is not",
  "contains",
  "starts with",
  "is empty",
  "is not empty",
]);
/** laravel-search-query's spelling, which the salt adapter translates to (`salt.ts`). */
const SALT_WIRE = new Set([
  "eq",
  "notEq",
  "gt",
  "gtEq",
  "lt",
  "ltEq",
  "like",
  "notlike",
  "ilike",
  "contain",
  "notcontain",
  "startwith",
  "endwith",
  "in",
  "notin",
  "between",
  "notbetween",
  "isnull",
  "isnotnull",
]);

const DIALECTS: Record<string, Set<string>> = {
  "/src/lib/api/adapters/salt.ts": SALT_WIRE,
};

/** The files that hold a condition in words and translate it before it reaches the wire. */
const PANELS = new Set<string>(["/src/crud/pages/ResourceListPage.tsx"]);

const files = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/generated/**", "!/src/**/*.test.*"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("filter operators", () => {
  it("scans the app", () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    // The two special files are really in the scan, or their exemptions would guard nothing.
    expect(Object.keys(files)).toContain("/src/lib/api/adapters/salt.ts");
    expect(Object.keys(files)).toContain("/src/crud/pages/ResourceListPage.tsx");
  });

  it("writes only operators the list parser knows", () => {
    const bad: string[] = [];
    for (const [path, src] of Object.entries(files)) {
      for (const m of src.matchAll(/\bop:\s*"([^"]+)"/g)) {
        const op = m[1];
        if ((DIALECTS[path] ?? WIRE).has(op)) continue;
        if (PANELS.has(path) && PANEL_WORDS.has(op)) continue;
        bad.push(`${path}: ${op}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
