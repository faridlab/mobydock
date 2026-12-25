import { describe, expect, it } from "vitest";
import { FORMAT_TOKEN_NAMES } from "@/crud/formatTokens";
import type { CellFormat } from "@/crud/types";

/**
 * GUARD for per-entity LIST-cell formatting. For every resource whose
 * `src/resources/<name>/index.ts` config exports `formats`, assert each value is usable:
 * a function (computed/derived cell) OR a string token that resolves in the registry.
 * Keys are intentionally NOT required to be schema fields — a non-field key is a
 * virtual computed column (see buildColumns). Resources without a `formats` export are
 * skipped, so this stays green during incremental rollout and ratchets per entity.
 */
const configModules = import.meta.glob("/src/resources/*/index.ts", {
  eager: true,
}) as Record<string, Record<string, unknown>>;

const folderName = (path: string) => path.match(/\/resources\/([^/]+)\/index\.ts$/)?.[1] ?? path;

const withFormats: { path: string; formats: Record<string, CellFormat> }[] = [];
for (const [path, mod] of Object.entries(configModules)) {
  const formats = mod.formats as Record<string, CellFormat> | undefined;
  if (!formats) continue;
  withFormats.push({ path: `src/resources/${folderName(path)}`, formats });
}

describe("per-entity Formats", () => {
  it("the format-token registry is importable and non-empty", () => {
    expect(FORMAT_TOKEN_NAMES.length).toBeGreaterThan(0);
  });

  if (withFormats.length === 0) {
    it.skip("no entity has opted into Formats yet", () => {});
    return;
  }

  it.each(withFormats)("$path uses only valid tokens or functions", ({ formats }) => {
    const bad = Object.entries(formats)
      .filter(([, spec]) => typeof spec !== "function" && !FORMAT_TOKEN_NAMES.includes(spec))
      .map(([field, spec]) => `${field}:${String(spec)}`);
    expect(bad, `unknown format token(s): ${bad.join(", ")}`).toEqual([]);
  });
});
