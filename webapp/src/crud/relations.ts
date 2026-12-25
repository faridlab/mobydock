import { camelToSnake } from "@/lib/casing";
import { getResource, getResourceByEntity } from "./registry";
import { aliasFor } from "./relationAliases.data";
import type { AnyResourceDescriptor, FieldMeta, IncludeConfig } from "./types";
import type { RefSpec } from "./useRefLookups";

/**
 * Resolve a relation field's target resource. Shared by the form engine (which turns
 * it into an async select) and by molecules that render a reference as a resolved
 * label instead of a uuid — it lives here rather than in `CrudForm` so a molecule can
 * use it without importing the form that renders the molecule.
 *
 * Precedence:
 *   1. an explicit `descriptor.fields[].relation` override,
 *   2. the entity's `includes` (fk → resource/label, the authored source),
 *   3. the generated `relationTargets` map — what the SCHEMA says the field points
 *      at, which beats a guess because it is not a guess,
 *   4. a name-derived guess (`country_id` → `country`),
 *   5. the alias table, for the fields none of the above can reach —
 *      `reverses_id`, `snapshot_id`, `bundle_id` — and for the ones that only look
 *      like references, which it marks as belonging to another system entirely.
 * A FK with no resolvable target returns undefined — the caller falls back to a plain
 * text input, or to showing the raw identifier.
 */
export function resolveRelation(
  descriptor: AnyResourceDescriptor,
  meta: FieldMeta,
  override?: { resource: string; labelField: string },
): { resource: string; labelField: string } | undefined {
  if (override) return override;
  const inc = descriptor.includes?.find((i) => i.fk === meta.name);
  if (inc) return { resource: inc.resource, labelField: inc.label };
  const stated = statedTarget(descriptor, meta.name) ?? aliasTarget(descriptor, meta.name);
  if (stated) return { resource: stated.name, labelField: stated.labelField ?? "name" };
  // A field the schema says nothing about is only a reference if its name says so.
  if (meta.kind !== "relation") return undefined;
  const guess = guessTarget(meta.name);
  const related = getResource(guess);
  return guess && related
    ? { resource: guess, labelField: related.labelField ?? "name" }
    : undefined;
}

/**
 * The registry key a FK points at, by field NAME alone — for callers that only have
 * the field (a molecule rendering `journal_id` as a link). Falls back to the
 * name-derived guess, so it works for the many FKs no `includes` entry covers.
 */
export function relationTargetOf(
  descriptor: AnyResourceDescriptor,
  fieldName: string,
): string | undefined {
  const inc = descriptor.includes?.find((i) => i.fk === fieldName);
  if (inc) return inc.resource;
  const stated = statedTarget(descriptor, fieldName) ?? aliasTarget(descriptor, fieldName);
  if (stated) return stated.name;
  const guess = guessTarget(fieldName);
  return guess && getResource(guess) ? guess : undefined;
}

/**
 * The target the schema states for this field, resolved to a registered resource.
 *
 * `relationTargets` is generated from the schema's own note on the field, so it
 * covers what a name cannot: an alias (`reverses_id`, `matched_source_id`), a
 * reference into another module, and the reference fields not named `*_id` at all
 * (`approved_by`, `conducted_by`). It names the ENTITY, so it is resolved through
 * the entity index, preferring the referring resource's own module when two
 * modules define that entity. A target this app does not generate resolves to
 * nothing, and the caller falls through to the name.
 */
function statedTarget(
  descriptor: AnyResourceDescriptor,
  fieldName: string,
): AnyResourceDescriptor | undefined {
  const entity = descriptor.relationTargets?.[fieldName];
  return getResourceByEntity(entity, descriptor.module);
}

/**
 * The target the alias table records for a field the name and the schema both
 * miss — a reversal, a parent, an owning batch. An `opaque` entry deliberately
 * resolves to nothing: the field is somebody else's identifier, and the caller
 * should show it rather than offer to pick a record for it.
 */
function aliasTarget(
  descriptor: AnyResourceDescriptor,
  fieldName: string,
): AnyResourceDescriptor | undefined {
  const alias = aliasFor(descriptor.name, fieldName);
  if (!alias || alias.kind === "opaque") return undefined;
  if (alias.kind === "self") return descriptor;
  return getResourceByEntity(alias.entity, descriptor.module);
}

/** Whether a field only looks like a reference: an identifier another system
 *  owns. Read by the form engine, which must not offer a picker for one. */
export function isOpaqueReference(descriptor: AnyResourceDescriptor, fieldName: string): boolean {
  return aliasFor(descriptor.name, fieldName)?.kind === "opaque";
}

/**
 * The target a field name implies: `country_id` → `country`. A self-reference is
 * handled by the alias table, which names the fields this schema uses for it.
 */
function guessTarget(fieldName: string): string | undefined {
  if (!fieldName.endsWith("_id")) return undefined;
  return fieldName.replace(/_id$/, "").replace(/_/g, "-");
}

// ── Who resolves an include: the service or the webapp ───────────────────────
//
// The service's `?include=` only expands relations the resource's own schema
// declares (`includableRelations`, generated). An include naming anything else —
// the cross-module FKs many lists show, an attendance row's employee — used to
// be silently ignored; the service now refuses it with a 400. Those labels are
// resolved in the webapp instead: the target records are read from the TARGET
// resource's own route and the label falls back to the raw id when that read is
// refused (a reader without the target's permission).

/** The includes the SERVICE hydrates: those naming a declared relation. These
 *  are the only names the wire's `?include=` may carry. */
export function serviceIncludes(d: AnyResourceDescriptor): IncludeConfig[] {
  const accepted = d.includableRelations;
  if (!accepted?.length) return [];
  const names = new Set<string>(accepted);
  return (d.includes ?? []).filter((i) => names.has(i.name));
}

/** The includes the WEBAPP resolves by reading the target records by id. */
export function clientIncludes(d: AnyResourceDescriptor): IncludeConfig[] {
  const expanded = new Set(serviceIncludes(d).map((i) => i.name));
  return (d.includes ?? []).filter((i) => !expanded.has(i.name));
}

/** What the client-resolved includes need to read: one spec per include, asking
 *  for the label field in the snake_case the casing bridge hands back. Feeding
 *  these to `useRefLookups` costs one batched `id[in]` read per target resource
 *  for the rows on screen; a service-expanded include produces no spec, so it is
 *  never fetched twice. */
export function clientRefSpecs(d: AnyResourceDescriptor): RefSpec[] {
  return clientIncludes(d).map((i) => ({
    field: i.fk,
    resource: i.resource,
    reads: [camelToSnake(i.label)],
  }));
}
