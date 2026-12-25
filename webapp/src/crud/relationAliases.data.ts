// Product data: what a reference field points at when the schema does not say.
// Logic lives in relations.ts. A MINIMAL EXAMPLE for the skeleton — a product fills it in.
//
// Three sources answer "what does this field reference" before this file does: an authored
// `includes`, the generated `relationTargets` map, and the field name itself (`country_id` →
// `country`). What remains here is the part no generator can derive: references the schema states
// in no form, and fields that only LOOK like references (an external system's own id), marked
// `opaque` so they render as the identifier they are rather than a picker for a screen that will
// never exist. Targets are named by SCHEMA ENTITY, not by route key.

/** How one field resolves. */
export type RelationAlias =
  /** Points at the entity it sits on: a reversal, a parent, a previous version. */
  | { kind: "self" }
  /** Points at this schema entity, wherever the registry has it. */
  | { kind: "entity"; entity: string }
  /** Not a reference into this app at all — an identifier some other system owns. */
  | { kind: "opaque" };

/** Field-name rules applied to every entity. */
export const ALIAS_RULES: { test: RegExp; alias: RelationAlias }[] = [
  { test: /^(parent_id|reverses_id|reversed_by_id|previous_version_id)$/, alias: { kind: "self" } },
];

/** Per-entity entries, keyed `<resource>.<field>` (the resource is the route key). */
export const ALIAS_BY_FIELD: Record<string, RelationAlias> = {};

/** The alias for one field, if this table has an answer. A `@foreign_key` declaration wins. */
export function aliasFor(resource: string, field: string): RelationAlias | undefined {
  const explicit = ALIAS_BY_FIELD[`${resource}.${field}`];
  if (explicit) return explicit;
  return ALIAS_RULES.find((r) => r.test.test(field))?.alias;
}
