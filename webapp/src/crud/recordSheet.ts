import type { ZodTypeAny } from "zod";
import { CURRENCY } from "@/lib/config";
import { writesGenerically } from "./editability";
import { callerCanRead } from "./fieldPermissions";
import { deriveFields, fieldsWithInput, formFields, isBlank } from "./introspect";
import { isRawField } from "./rawFields";
import { resolveRelation } from "./relations";
import type { AnyResourceDescriptor, FieldMeta } from "./types";

/**
 * WHAT A RECORD'S DETAILS LIST.
 *
 * Pure (no React), so the record screen can tell whether its Details card has a row to show before it draws
 * one, and the inline form draws exactly those rows.
 */

/**
 * The schema a record is read through in place. A resource the generic writes do not reach (`verbs-only`,
 * `readonly`) has an update contract with nothing in it, so its record would list no field at all: it is
 * read through the entity's own schema instead, every field shown and none editable.
 */
export function recordSchemaOf(d: AnyResourceDescriptor): ZodTypeAny {
  return !writesGenerically(d) && d.schema.entity ? d.schema.entity : d.schema.update;
}

/**
 * The fields a record shows in place, in the schema's order: the ones the caller may read, less its plumbing
 * (`rawFields.ts`) and the fields a resource hides.
 */
export function readableFieldsOf(
  d: AnyResourceDescriptor,
  metas: readonly FieldMeta[],
): FieldMeta[] {
  const names = metas.map((m) => m.name);
  const hidden = new Set((d.fields ?? []).filter((f) => f.hidden).map((f) => f.field));
  return formFields([...metas], fieldsWithInput(d)).filter(
    (m) =>
      callerCanRead(d, m.name) &&
      !hidden.has(m.name) &&
      !isRawField(d, m.name, names, () => !!resolveRelation(d, m)),
  );
}

/** The field that names a record's currency (`currency`, `currency_code`). */
const CURRENCY_FIELD = /^currency(_code)?$/i;

/**
 * Whether a read-only value is just the app's own currency, which a store that works in one currency gains
 * nothing from reading on every record ("Currency: USD"). A record in any other currency still says so.
 */
function isHomeCurrency(name: string, value: unknown): boolean {
  return (
    CURRENCY_FIELD.test(name) &&
    typeof value === "string" &&
    value.trim().toUpperCase() === CURRENCY.toUpperCase()
  );
}

/**
 * Whether a field earns a row in Details: not one the screen already says above it (`said`), not an
 * empty value nobody can fill in here, and not a read-only currency that is the app's own. A blank field that
 * can be edited keeps its row, since that is where it is filled.
 */
export function showsInDetails(
  name: string,
  value: unknown,
  editable: ReadonlySet<string>,
  said: ReadonlySet<string>,
): boolean {
  if (said.has(name) && !editable.has(name)) return false;
  if (!editable.has(name) && isHomeCurrency(name, value)) return false;
  return editable.has(name) || !isBlank(value);
}

/** The names of the fields a record's Details card lists; none means the card is not drawn. */
export function detailFieldsOf(
  d: AnyResourceDescriptor,
  values: Record<string, unknown>,
  editable: ReadonlySet<string>,
  said: ReadonlySet<string>,
): string[] {
  return readableFieldsOf(d, deriveFields(recordSchemaOf(d)))
    .filter((m) => showsInDetails(m.name, values[m.name], editable, said))
    .map((m) => m.name);
}
