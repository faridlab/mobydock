import { describe, expect, it } from "vitest";
import type { ZodTypeAny } from "zod";
import { deriveFields } from "@/crud/introspect";

/**
 * VALIDATION GUARD for `includes` (the FK → label-column expansion authored as an `includes`
 * export in `src/resources/<name>/index.ts`). Unlike FieldGroups there's no rendering-time safety
 * net: a wrong `resource` or `label` silently shows a raw UUID or a blank cell. For every config
 * that exports `includes`, assert each entry:
 *   1. `fk` is a real field on the SOURCE entity (its re-exported `schema`),
 *   2. `resource` resolves to a known resource route key (a config folder name),
 *   3. `label` (camelCase → snake_case) is a real field on the TARGET entity.
 *
 * The folder name IS the resource route key, so no name derivation is needed — `inc.resource`
 * references the same keys.
 */
const configModules = import.meta.glob("/src/resources/*/index.ts", {
  eager: true,
}) as Record<string, Record<string, unknown>>;

const camelToSnake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const folderName = (path: string) => path.match(/\/resources\/([^/]+)\/index\.ts$/)?.[1] ?? path;

interface Info {
  name: string;
  fields: Set<string>;
  // biome-ignore lint/suspicious/noExplicitAny: includes array shape is structural
  includes?: any[];
}
const byName = new Map<string, Info>();
const infos: Info[] = [];
for (const [path, mod] of Object.entries(configModules)) {
  const schema = mod.schema as ZodTypeAny | undefined;
  if (!schema) continue;
  const name = folderName(path);
  const fields = new Set(deriveFields(schema).map((f) => f.name));
  // biome-ignore lint/suspicious/noExplicitAny: includes array shape is structural
  const includes = mod.includes as any[] | undefined;
  const info: Info = { name, fields, includes };
  infos.push(info);
  byName.set(name, info);
}

describe("entity Includes", () => {
  it("every include resolves to a real resource + source fk + target label", () => {
    const errors: string[] = [];
    for (const info of infos) {
      if (!info.includes) continue;
      for (const inc of info.includes) {
        if (!info.fields.has(inc.fk)) {
          errors.push(`${info.name}: fk "${inc.fk}" is not a field on ${info.name}`);
        }
        const target = byName.get(inc.resource);
        if (!target) {
          errors.push(`${info.name}: include "${inc.name}" → unknown resource "${inc.resource}"`);
          continue;
        }
        const snake = camelToSnake(inc.label);
        if (!target.fields.has(snake)) {
          errors.push(
            `${info.name}: label "${inc.label}" (→ ${snake}) is not a field on "${inc.resource}"`,
          );
        }
      }
    }
    expect(errors, `Invalid includes:\n${errors.join("\n")}`).toEqual([]);
  });
});
