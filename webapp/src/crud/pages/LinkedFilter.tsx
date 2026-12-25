import { Text } from "@mantine/core";
import { referenceLabel } from "@/components/form/molecules/ReferenceValue";
import { fieldLabel, valueWord } from "@/crud/fieldLabels";
import { useResourceItem } from "@/crud/hooks";
import { getResource } from "@/crud/registry";
import { relationTargetOf } from "@/crud/relations";
import type { AnyResourceDescriptor, FilterSpec } from "@/crud/types";
import { formatDateTime } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/core";

/** An instant in an address, as `resolveInstants` writes it. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T[\d:]+Z$/;
const INSTANT_BOUNDS: Record<string, MessageKey | undefined> = {
  gt: "list.linked.after",
  gte: "list.linked.from",
  lt: "list.linked.before",
  lte: "list.linked.until",
};
const SIGNS: Record<string, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
const NEGATED = ["ne", "neq", "noteq", "notin"];
const VALUES = ["eq", "where", "in", ...NEGATED];

/**
 * One condition a list was opened on, said the way a person would: "Variant: Kaos Biru / M", not
 * `variant_id eq 3f2a…`. A condition on a reference reads the record it points at, by its own resource (its title,
 * as everywhere else a record is named); one on a state or a choice reads the resource's word for the value, several
 * values joined by "or". The operator is said in words too. One without words keeps its field, operator and value,
 * so the banner never hides what is narrowing the list.
 */
export function LinkedFilter({
  descriptor,
  filter,
}: {
  descriptor: AnyResourceDescriptor;
  filter: FilterSpec;
}) {
  const tr = useT();
  const label = fieldLabel(descriptor, filter.field);
  const targetKey = filter.op === "eq" ? relationTargetOf(descriptor, filter.field) : undefined;
  const target = targetKey ? getResource(targetKey) : undefined;
  const record = useResourceItem(target, filter.value);
  let value: string;
  if (target) {
    // While the record is on its way the value waits, rather than flashing the id it replaces.
    value = record.isPending
      ? "…"
      : referenceLabel(target, record.data as Record<string, unknown> | undefined, filter.value);
  } else if (VALUES.includes(filter.op)) {
    value = new Intl.ListFormat(getLocale(), { type: "disjunction" }).format(
      (filter.op === "in" || filter.op === "notin" ? filter.value.split(",") : [filter.value]).map(
        (v) => valueWord(descriptor, filter.field, v.trim()),
      ),
    );
  } else if (INSTANT.test(filter.value)) {
    value = formatDateTime(filter.value);
  } else {
    value = filter.value;
  }
  const bound = INSTANT.test(filter.value) ? INSTANT_BOUNDS[filter.op] : undefined;
  // The operators that are a phrase: what comes after the field's name.
  const phrase = NEGATED.includes(filter.op)
    ? `${tr("list.op.isNot")} ${value}`
    : filter.op === "isnull"
      ? tr("list.op.isEmpty")
      : filter.op === "isnotnull"
        ? tr("list.op.isNotEmpty")
        : filter.op === "contain" || filter.op === "like" || filter.op === "ilike"
          ? `${tr("list.op.contains")} ${value.replaceAll("%", "")}`
          : undefined;
  return (
    <Text fz={12} c="var(--bb-text)" data-linked-filter={filter.field}>
      {filter.op === "eq" || filter.op === "where" || filter.op === "in" ? (
        tr("list.linked.eq", { label, value })
      ) : bound ? (
        tr(bound, { label, value })
      ) : (
        <>
          {label} {phrase ?? `${SIGNS[filter.op] ?? filter.op} ${value}`}
        </>
      )}
    </Text>
  );
}
