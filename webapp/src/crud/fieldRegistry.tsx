import { useWatch } from "react-hook-form";
import {
  RHFCurrencyInput,
  RHFDateInput,
  RHFDateTimeInput,
  RHFNumberInput,
  RHFSelect,
  RHFSwitch,
  RHFTextarea,
  RHFTextInput,
} from "@/components/form/inputs";
import { resourceLabels } from "@/crud/labels";
import { isMoneyField } from "@/lib/currency";
import { t as tNow, useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { appOfKey, findItem } from "@/menu";
import { resolveDomainInput } from "./domainFieldInputs";
import { fieldLabel, optionWord } from "./fieldLabels";
import { getResource } from "./registry";
import type { CrudFieldInputProps, FieldMeta } from "./types";
import { useRelationSearch } from "./useRelationOptions";

// useWatch needs a field name; watch this never-defined key when a relation has
// no parent so the hook subscribes narrowly instead of to the whole form.
const NO_PARENT = " __no_parent__";

/**
 * Whether a `date`-kind field carries a time.
 *
 * The schema states it — `z.string().date()` against `z.string().datetime()` —
 * and `FieldMeta.dateOnly` carries that through, so it is read rather than
 * guessed. The `_at` suffix remains the fallback for the fields the schema
 * leaves open (a bare `z.date()`), which is where the guess came from; on its
 * own it was wrong for every `check_in`, `date_begin` and `due_date`, all of
 * which are timestamps with no `_at` in sight.
 */
function isDateTimeField(meta: FieldMeta): boolean {
  if (meta.dateOnly !== undefined) return !meta.dateOnly;
  return /_at$/.test(meta.name);
}

/**
 * Maps `FieldMeta.kind` → RHF input component. A `FieldOverride.input`
 * override replaces this component per field (a customization seam, similar to
 * `type`/`component` in sugar-react).
 */

/** Async select for relations: options are pulled from the related resource's
 *  repository. For a cascading reference (`relation.dependsOn`), the field stays
 *  disabled until the parent has a value and then fetches only the rows that
 *  match it (e.g. provinces of the chosen country). */
/**
 * What to say when a reference table has no rows in it at all.
 *
 * "No data" is honest and inert: it reports that the list is empty and nothing
 * about what to do, which is the same hidden knowledge this app keeps asking
 * people to supply from memory. The table is a screen somebody can open, so the
 * message names it — and names it the way the menu does, so looking for it
 * succeeds.
 */
export function emptyReferenceMessage(resource: string | undefined): string {
  const d = resource ? getResource(resource) : undefined;
  const what = d ? midSentence(resourceLabels(d).plural) : tNow("form.ref.options");
  const group = resource ? appOfKey(resource) : undefined;
  const item = group && resource ? findItem(group.id, resource) : undefined;
  return item && group
    ? tNow("form.ref.emptyWhere", { what, group: group.name, item: item.label })
    : tNow("form.ref.empty", { what });
}

function RHFAsyncSelect(props: CrudFieldInputProps) {
  const t = useT();
  const { control, name, label, relation, disabled } = props;
  const dependsOn = relation?.dependsOn;
  const parentRaw = useWatch({ control, name: dependsOn ?? NO_PARENT });
  const parentValue = parentRaw ? String(parentRaw) : "";
  const gated = !!dependsOn && !parentValue; // waiting on the parent selection

  const chosenRaw = useWatch({ control, name });
  // Searched on the service, so a table past the first page of 100 is reached whole.
  const { options, isLoading, isFetching, term, searchProps } = useRelationSearch(
    relation?.resource,
    relation?.labelField,
    {
      enabled: !gated,
      filter: dependsOn && parentValue ? { field: dependsOn, value: parentValue } : undefined,
      selected: chosenRaw ? String(chosenRaw) : null,
    },
  );

  // Only when the table itself is empty. A search that matches none of several
  // rows is a different situation, and telling someone to go and create a row
  // there would be wrong.
  const tableIsEmpty = !gated && !isLoading && !term && options.length === 0;

  return (
    <RHFSelect
      control={control}
      name={name}
      label={label}
      data={options}
      searchable
      clearable
      disabled={disabled || gated}
      {...searchProps}
      nothingFoundMessage={
        isFetching
          ? t("actions.verb.searching")
          : tableIsEmpty
            ? emptyReferenceMessage(relation?.resource)
            : t("form.ref.noMatch")
      }
      placeholder={
        gated
          ? t("form.ref.selectFirst", { field: fieldLabel(props.resource, dependsOn) })
          : undefined
      }
    />
  );
}

/** Render a single form field based on its metadata + overrides. */
export function renderField(props: CrudFieldInputProps) {
  const { control, name, label, meta, disabled, options } = props;
  const common = { control, name, label, disabled } as const;

  // A RESOLVED relation gets the picker — which is a better signal than the name
  // convention in both directions. The schema states targets for reference fields
  // not named `*_id` at all (`approved_by`), and those deserve a picker; while a
  // field that merely ends in `_id` and points nowhere this app can show (a SAML
  // entity id, a gateway's own transaction id, a reference into a module that is
  // not generated here) used to get a select with nothing in it, which is a dead
  // end. Unresolved, it falls through to the kind switch and stays editable text.
  if (props.relation) return <RHFAsyncSelect {...props} />;

  // Field-name auto-wiring (email, nik, npwp, postal, url, percentage, …) takes
  // precedence over the generic kind switch. A descriptor.fields override still
  // wins — it's applied upstream of renderField.
  const Domain = resolveDomainInput(meta);
  if (Domain) return <Domain {...props} />;

  // A text field its resource gives a fixed set of answers (`descriptor.fields[].options`) is a choice of them,
  // not a box to type a value the service would refuse.
  if (options && meta.kind === "string")
    return <RHFSelect {...common} data={options} clearable={!meta.required} />;

  switch (meta.kind) {
    case "number":
      return isMoneyField(meta.name) ? (
        <RHFCurrencyInput {...common} />
      ) : (
        <RHFNumberInput {...common} />
      );
    case "boolean":
      return <RHFSwitch {...common} />;
    case "enum": {
      const data =
        options ??
        meta.enumValues?.map((v) => ({
          value: v,
          label: optionWord(props.resource, meta.name, v),
        })) ??
        [];
      // A choice the record must have, or one that starts on a default, has nothing to clear back to.
      return (
        <RHFSelect
          {...common}
          data={data}
          clearable={!meta.required && meta.defaultValue === undefined}
        />
      );
    }
    case "date":
      return isDateTimeField(meta) ? (
        <RHFDateTimeInput {...common} />
      ) : (
        <RHFDateInput {...common} dateOnly={meta.dateOnly === true} />
      );
    case "text":
      return <RHFTextarea {...common} />;
    default:
      return <RHFTextInput {...common} />;
  }
}
