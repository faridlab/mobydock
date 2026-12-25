import { createContext, useContext } from "react";
import { getLocale, type Locale } from "@/lib/i18n/core";
import { useLocale } from "@/lib/i18n/react";
import { valueLabel } from "@/lib/valueLabel";
import { sentenceCase } from "@/lib/words";
import { humanize, valueWords } from "./introspect";
import { getResource } from "./registry";
import type { AnyResourceDescriptor } from "./types";

/**
 * The words a resource gives its data, per language.
 *
 * A field name (`price_amount`) and an enum value (`pending_payment`) are the schema's, so on their own they
 * read as English ("Price amount", "Pending payment"). A resource config can word them in each language:
 *
 *   export const fieldLabels = { id: { price_amount: "Harga" } };
 *   export const valueLabels = { id: { status: { pending_payment: "Menunggu pembayaran" } } };
 *
 * Every surface that names a field or shows an enum value reads them from here: list headers, cells, filters,
 * tabs, the record, form labels, status pills and the palette. Anything the config leaves out reads as it
 * always did (`humanize` for a name, `valueLabel` for a value), so a resource can word only what it needs.
 */

/** A resource, by its route key or by the descriptor (which also serves when it was never registered). */
export type ResourceRef =
  | string
  | Pick<AnyResourceDescriptor, "name" | "fieldLabels" | "valueLabels">;

/** The name of a resource handed in by name or as a descriptor. */
export const resourceNameOf = (of: ResourceRef | undefined): string | undefined =>
  typeof of === "string" ? of : of?.name;

function descriptorOf(of: ResourceRef | undefined): Partial<AnyResourceDescriptor> | undefined {
  if (!of) return undefined;
  if (typeof of === "string") return getResource(of);
  // A descriptor handed in may be the engine's own copy or a bare one: prefer what it carries.
  return of.fieldLabels || of.valueLabels ? of : getResource(of.name);
}

/** The resource's own word for a field in `locale`, if it gave one. */
export function givenFieldLabel(
  of: ResourceRef | undefined,
  field: string,
  locale: Locale = getLocale(),
): string | undefined {
  return descriptorOf(of)?.fieldLabels?.[locale]?.[field];
}

/** A field's name in `locale` (the current language by default): the resource's word for it, else `humanize`. */
export function fieldLabel(
  of: ResourceRef | undefined,
  field: string,
  locale: Locale = getLocale(),
): string {
  return givenFieldLabel(of, field, locale) ?? humanize(field);
}

/**
 * A field's column heading: the resource's word for it as given, else the name in sentence case. A heading
 * a resource wrote is never recased.
 */
export function columnHeader(
  of: ResourceRef | undefined,
  field: string,
  locale: Locale = getLocale(),
): string {
  return givenFieldLabel(of, field, locale) ?? sentenceCase(humanize(field));
}

/** The resource's own word for a value, if it gave one in `locale`. */
export function givenValueWord(
  of: ResourceRef | undefined,
  field: string | undefined,
  value: unknown,
  locale: Locale = getLocale(),
): string | undefined {
  if (!field || value === null || value === undefined || typeof value === "object")
    return undefined;
  return descriptorOf(of)?.valueLabels?.[locale]?.[field]?.[String(value)];
}

/** A stored value in words: the resource's word for it in `locale`, else the general `valueLabel`. */
export function valueWord(
  of: ResourceRef | undefined,
  field: string | undefined,
  value: unknown,
  locale: Locale = getLocale(),
): string {
  return givenValueWord(of, field, value, locale) ?? valueLabel(value, field);
}

/**
 * A value as a choice in a menu or filter: the resource's word for it, else the value read as words
 * (`valueWords`, which keeps a stored value's own wording, not the shared status words).
 */
export function optionWord(
  of: ResourceRef | undefined,
  field: string | undefined,
  value: string,
  locale: Locale = getLocale(),
): string {
  return givenValueWord(of, field, value, locale) ?? valueWords(value);
}

/** The resource a subtree reads its data words from, so a compound input needs no `resource` prop. */
const ResourceScope = createContext<string | undefined>(undefined);
export const ResourceScopeProvider = ResourceScope.Provider;

/** `fieldLabel` for a component: re-read when the language changes. Without `of`, the surrounding scope. */
export function useFieldLabel(of?: ResourceRef): (field: string) => string {
  const locale = useLocale();
  const scope = useContext(ResourceScope);
  const resource = of ?? scope;
  return (field) => fieldLabel(resource, field, locale);
}

/** `optionWord` for a component: re-read when the language changes. Without `of`, the surrounding scope. */
export function useOptionWord(
  of?: ResourceRef,
): (field: string | undefined, value: string) => string {
  const locale = useLocale();
  const scope = useContext(ResourceScope);
  const resource = of ?? scope;
  return (field, value) => optionWord(resource, field, value, locale);
}

/** `valueWord` for a component: re-read when the language changes. Without `of`, the surrounding scope. */
export function useValueWord(
  of?: ResourceRef,
): (field: string | undefined, value: unknown) => string {
  const locale = useLocale();
  const scope = useContext(ResourceScope);
  const resource = of ?? scope;
  return (field, value) => valueWord(resource, field, value, locale);
}
