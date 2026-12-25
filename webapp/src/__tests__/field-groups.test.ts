import { describe, expect, it } from "vitest";
import type { ZodTypeAny } from "zod";
import { INPUT_TOKEN_NAMES } from "@/crud/inputTokens";
import { deriveFields, formFields } from "@/crud/introspect";
import { MOLECULE_TOKEN_NAMES } from "@/crud/moleculeTokens";
import { fieldNameOf, groupFields } from "@/crud/sections";
import type { FieldGroup, FieldGroupField } from "@/crud/types";

/**
 * COMPLETENESS GUARD for per-entity form grouping. For every resource whose
 * `src/resources/<name>/index.ts` config exports `fieldGroups` (validated against the entity
 * `schema` the same file re-exports), assert the grouping is internally consistent so authors
 * don't silently drop or mistype a field:
 *
 *  1. Coverage   — every FORMABLE field (post-`formFields`, i.e. minus audit/json/id)
 *                  is referenced by some group.
 *  2. No phantom — every referenced name is a real schema field (catches typos /
 *                  fields renamed by a later `schema:gen`).
 *  3. No dupes   — no field appears in more than one group.
 *  4. Valid token — every pinned `input` token resolves in the registry.
 *  5. Valid molecule — every group `component` token resolves, and every `bind`
 *                  target names a real schema field.
 *  6. Explained   — every section carries a `description`, and no section is called
 *                  "Details" or "Other details". Both are what a screen looks like
 *                  before anyone classified it: a title that names no idea, and a
 *                  heading with nothing under it saying why those fields are one
 *                  group. All 292 entities are authored now, so this is a floor
 *                  rather than a target — it fails the build for the next entity
 *                  that arrives half-done.
 *
 * Resources WITHOUT a `fieldGroups` export are skipped. There are none today, and
 * `nav-classification.test.ts` is what keeps a menu from having no config at all.
 */
const configModules = import.meta.glob("/src/resources/*/index.ts", {
  eager: true,
}) as Record<string, Record<string, unknown>>;

// A group entry is one field or a row of them, so every check below reads the
// flattened list — a field paired into a row is still a field this guards.
const itemToken = (i: FieldGroupField) => (typeof i === "string" ? undefined : i.input);
const folderName = (path: string) => path.match(/\/resources\/([^/]+)\/index\.ts$/)?.[1] ?? path;

interface GroupedEntity {
  path: string;
  schema: ZodTypeAny;
  groups: FieldGroup[];
  /** Fields the config hides on every screen (`fields: [{ field, hidden: true }]`). */
  hidden: Set<string>;
  /** Fields only the create form asks for (`createExtras`): real form fields, outside the entity schema. */
  extras: Set<string>;
}

const grouped: GroupedEntity[] = [];
for (const [path, mod] of Object.entries(configModules)) {
  const schema = mod.schema as ZodTypeAny | undefined;
  const groups = mod.fieldGroups as FieldGroup[] | undefined;
  if (!schema || !groups) continue;
  const overrides = (mod.fields ?? []) as { field: string; hidden?: boolean }[];
  const hidden = new Set(overrides.filter((o) => o.hidden).map((o) => o.field));
  const extras = new Set(Object.keys((mod.createExtras ?? {}) as Record<string, unknown>));
  grouped.push({ path: `src/resources/${folderName(path)}`, schema, groups, hidden, extras });
}

describe("per-entity FieldGroups", () => {
  it("the engine wiring is importable and has tokens", () => {
    expect(INPUT_TOKEN_NAMES.length).toBeGreaterThan(0);
    expect(MOLECULE_TOKEN_NAMES.length).toBeGreaterThan(0);
  });

  if (grouped.length === 0) {
    it.skip("no entity has opted into FieldGroups yet", () => {});
    return;
  }

  it.each(grouped)("$path is consistent", ({ schema, groups, hidden, extras }) => {
    const all = deriveFields(schema);
    // A field the config hides is on no screen, so it needs no group.
    const formable = new Set(
      formFields(all)
        .map((f) => f.name)
        .filter((n) => !hidden.has(n)),
    );
    const schemaNames = new Set([...all.map((f) => f.name), ...extras]);
    const referenced = groups.flatMap((g) => groupFields(g.fields).map(fieldNameOf));

    // 2. no phantom field names
    const phantom = referenced.filter((n) => !schemaNames.has(n));
    expect(phantom, `unknown field(s) in groups: ${phantom.join(", ")}`).toEqual([]);

    // 3. no field in two groups
    const counts = new Map<string, number>();
    for (const n of referenced) counts.set(n, (counts.get(n) ?? 0) + 1);
    const dupes = [...counts].filter(([, c]) => c > 1).map(([n]) => n);
    expect(dupes, `field(s) listed in multiple groups: ${dupes.join(", ")}`).toEqual([]);

    // 1. every formable field is covered
    const refSet = new Set(referenced);
    const missing = [...formable].filter((n) => !refSet.has(n));
    expect(missing, `formable field(s) not in any group: ${missing.join(", ")}`).toEqual([]);

    // 4. every pinned token resolves
    const badTokens = groups
      .flatMap((g) => groupFields(g.fields).map(itemToken))
      .filter((t): t is string => t != null && !INPUT_TOKEN_NAMES.includes(t));
    expect(badTokens, `unknown input token(s): ${badTokens.join(", ")}`).toEqual([]);

    // 6. every group-level molecule token resolves — an unknown one silently
    //    degrades to the per-field grid at runtime, which is easy to miss.
    const badMolecules = groups
      .map((g) => g.component)
      .filter((c): c is string => c != null && !MOLECULE_TOKEN_NAMES.includes(c));
    expect(badMolecules, `unknown molecule token(s): ${badMolecules.join(", ")}`).toEqual([]);

    // 7. every `bind` target is a real schema field. A mistyped target leaves the
    //    molecule's slot unbound, and it renders one input fewer with no error.
    const badBinds = groups
      .flatMap((g) => Object.entries(g.bind ?? {}))
      .filter(([, target]) => !schemaNames.has(target))
      .map(([slot, target]) => `${slot}→${target}`);
    expect(badBinds, `bind target(s) not in the schema: ${badBinds.join(", ")}`).toEqual([]);

    // 5. cascading `dependsOn` references a real, referenced sibling field (and
    //    never itself) — catches typos like `dependsOn: "country"` (missing _id).
    const refSet5 = new Set(referenced);
    const badDeps = groups
      .flatMap((g) => groupFields(g.fields))
      .filter((i): i is { name: string; dependsOn?: string } => typeof i !== "string")
      .filter((i) => i.dependsOn != null && (!refSet5.has(i.dependsOn) || i.dependsOn === i.name))
      .map((i) => `${i.name}→${i.dependsOn}`);
    expect(badDeps, `invalid dependsOn target(s): ${badDeps.join(", ")}`).toEqual([]);

    // 6a. every section says why its fields are together. A title alone names the
    //     group; the clause is what makes the screen explain itself. An untitled
    //     section (a dialog's one section, named by the dialog) has no heading to explain.
    const undescribed = groups
      .filter((g) => g.title.trim() !== "" && !g.description?.trim())
      .map((g) => g.title);
    expect(undescribed, `section(s) with no description: ${undescribed.join(", ")}`).toEqual([]);

    // 6b. "Details" and "Other details" are not classifications — they are the
    //     names a two-bucket dump gets, and 54 entities carried them.
    const placeholder = groups
      .map((g) => g.title)
      .filter((t) => /^(details|other details|other|misc|miscellaneous)$/i.test(t.trim()));
    expect(placeholder, `placeholder section title(s): ${placeholder.join(", ")}`).toEqual([]);
  });
});
