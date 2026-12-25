import type { MessageKey } from "@/lib/i18n/core";

/**
 * Operator vocabularies for the per-kind column filter editors. Each `*_OPS`
 * array is the applicable operator set for one FieldKind; the keyword `value`
 * MUST match backbone-orm exactly (docs/search.md §1) — unknown ops are silently
 * dropped by the parser. The three Sets classify how a value input behaves.
 */

/** One operator in a filter's condition picker: its wire keyword and the key of the words it shows. */
export interface FilterOp {
  value: string;
  label: MessageKey;
}

/** Operators that carry no value — backbone wants a placeholder (`=1`). */
export const NO_VALUE_OPS = new Set(["isnull", "isnotnull"]);
/** Operators that take exactly two comma-joined values. */
export const RANGE_OPS = new Set(["between", "notbetween"]);
/** Operators that take a comma-separated list. */
export const LIST_OPS = new Set(["in", "notin"]);

export const TEXT_OPS: FilterOp[] = [
  { value: "contain", label: "table.op.contains" },
  { value: "notcontain", label: "table.op.notContains" },
  { value: "eq", label: "table.op.equals" },
  { value: "ne", label: "table.op.notEquals" },
  { value: "startwith", label: "table.op.startsWith" },
  { value: "endwith", label: "table.op.endsWith" },
  { value: "like", label: "table.op.like" },
  { value: "ilike", label: "table.op.ilike" },
  { value: "in", label: "table.op.inList" },
  { value: "notin", label: "table.op.notInList" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];

export const NUMBER_OPS: FilterOp[] = [
  { value: "eq", label: "table.op.eqSign" },
  { value: "ne", label: "table.op.neSign" },
  { value: "gt", label: "table.op.gtSign" },
  { value: "gte", label: "table.op.gteSign" },
  { value: "lt", label: "table.op.ltSign" },
  { value: "lte", label: "table.op.lteSign" },
  { value: "between", label: "table.op.between" },
  { value: "notbetween", label: "table.op.notBetween" },
  { value: "in", label: "table.op.inList" },
  { value: "notin", label: "table.op.notInList" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];

export const DATE_OPS: FilterOp[] = [
  { value: "eq", label: "table.op.on" },
  { value: "ne", label: "table.op.notOn" },
  { value: "gt", label: "table.op.after" },
  { value: "gte", label: "table.op.onOrAfter" },
  { value: "lt", label: "table.op.before" },
  { value: "lte", label: "table.op.onOrBefore" },
  { value: "between", label: "table.op.between" },
  { value: "notbetween", label: "table.op.notBetween" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];

export const ENUM_OPS: FilterOp[] = [
  { value: "in", label: "table.op.inList" },
  { value: "notin", label: "table.op.notInList" },
  { value: "eq", label: "table.op.equals" },
  { value: "ne", label: "table.op.notEquals" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];

export const BOOLEAN_OPS: FilterOp[] = [
  { value: "eq", label: "table.op.equals" },
  { value: "ne", label: "table.op.notEquals" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];

export const RELATION_OPS: FilterOp[] = [
  { value: "eq", label: "table.op.is" },
  { value: "ne", label: "table.op.isNot" },
  { value: "in", label: "table.op.isAnyOf" },
  { value: "notin", label: "table.op.isNoneOf" },
  { value: "isnull", label: "table.op.isEmpty" },
  { value: "isnotnull", label: "table.op.isNotEmpty" },
];
