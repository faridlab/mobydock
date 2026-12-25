import { humanize } from "@/crud/introspect";
import type { AnyResourceDescriptor } from "@/crud/types";
import { recordErrorsOf } from "@/lib/api/fieldErrors";
import { type Locale, t } from "@/lib/i18n";

/**
 * What a refused save said that the form did not put on a field, for the screens that make a record (the create
 * page and the record dialog). A refusal names its fields by their wire names; a person reads the words the form
 * gave them, so every note starts with the field's label.
 */

/** The labels a form shows for a resource's fields in `locale`, by field name: its `fieldLabels`, then a field's own `label`. */
export function fieldLabelsOf(
  descriptor: Pick<AnyResourceDescriptor, "fieldLabels" | "fields">,
  locale: Locale,
): ReadonlyMap<string, string> {
  return new Map([
    ...Object.entries(descriptor.fieldLabels?.[locale] ?? {}),
    ...(descriptor.fields ?? []).flatMap((f): [string, string][] =>
      f.label ? [[f.field, f.label]] : [],
    ),
  ]);
}

/** A field's name as a person reads it, a child row's with its row: `lines.3.amount` → "Amount (lines, row 4)". */
export function errorLabel(path: string, labels: ReadonlyMap<string, string>): string {
  const parts = path.split(".");
  if (parts.length === 1) return labels.get(path) ?? humanize(path);
  const leaf = humanize(parts[parts.length - 1]);
  const row = parts.find((p) => /^\d+$/.test(p));
  const list = humanize(parts[0]).toLowerCase();
  return row === undefined
    ? t("form.error.inList", { field: leaf, list })
    : t("form.error.inRow", { field: leaf, list, row: Number(row) + 1 });
}

/**
 * What a refusal said that the form did not put on a field: the whole-record rules, then each field error that has
 * no visible field, named by its field. `placed` lists the fields the form did show an error on.
 */
export function unplacedErrors(
  errors: Record<string, string>,
  placed: readonly string[],
  labels: ReadonlyMap<string, string> = new Map(),
): string[] {
  const on = new Set(placed);
  return [
    ...recordErrorsOf(errors),
    ...Object.entries(errors)
      .filter(([name]) => !on.has(name) && name !== "_record")
      .map(([name, message]) => `${errorLabel(name, labels)}: ${message}`),
  ];
}
