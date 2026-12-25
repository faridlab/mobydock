import { describe, expect, it } from "vitest";

/**
 * PURITY GUARD: generated code (`src/generated/**`) must be framework-free
 * (genotype). It may only `import` from `zod`, relative paths (`./` `../`), or the
 * generated alias (`@/generated/...`). No React/Mantine/TanStack/ky/gRPC allowed.
 *
 * Reads files via import.meta.glob (Vite) so we don't need Node fs types.
 */
const FORBIDDEN = [
  "react",
  "react-dom",
  "@mantine/",
  "@tanstack/",
  "ky",
  "@hookform/",
  "react-hook-form",
  "react-router",
  "nice-grpc",
  "@sentry/",
];

const files = import.meta.glob("/src/generated/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const IMPORT_FROM = /(?:import|export)[\s\S]*?from\s*['"]([^'"]+)['"]/g;

describe("generated code purity", () => {
  it("finds generated files", () => {
    // The skeleton ships only src/generated/shared until `pnpm schema:gen` runs;
    // any generated entities are added on top, so this just guards the glob works.
    expect(Object.keys(files).length).toBeGreaterThan(0);
  });

  it("has no framework imports in generated code", () => {
    const offenders: string[] = [];
    const stripComments = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const [path, raw] of Object.entries(files)) {
      const src = stripComments(raw);
      for (const match of src.matchAll(IMPORT_FROM)) {
        const spec = match[1];
        if (FORBIDDEN.some((f) => spec === f || spec.startsWith(f))) {
          offenders.push(`${path} -> ${spec}`);
        }
      }
    }
    expect(
      offenders,
      `Framework imports leaked into generated code:\n${offenders.join("\n")}`,
    ).toEqual([]);
  });
});
