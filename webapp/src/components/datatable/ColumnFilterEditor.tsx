import { Stack } from "@mantine/core";
import type { Column } from "@tanstack/react-table";
import type { ColumnFilterMeta, ColumnFilterValue } from "@/crud/types";
import { BooleanEditor } from "./filter/BooleanEditor";
import { DateEditor } from "./filter/DateEditor";
import { EnumEditor } from "./filter/EnumEditor";
import { NumberEditor } from "./filter/NumberEditor";
import { NO_VALUE_OPS } from "./filter/ops";
import { RelationEditor } from "./filter/RelationEditor";
import { StringEditor } from "./filter/StringEditor";

/**
 * Per-column filter editor, keyed by the schema-derived `FieldKind`. Each kind's
 * editor (in ./filter/*) emits a `{ op, value }` into the column's TanStack filter
 * state; the page maps that to backbone-orm's `field[op]=value` wire syntax
 * (docs/search.md §1). Operator keywords MUST match backbone exactly — unknown
 * ops are silently dropped.
 */
export function ColumnFilterEditor<T>({
  column,
  meta,
  onApply,
}: {
  column: Column<T, unknown>;
  meta: ColumnFilterMeta;
  onApply: () => void;
}) {
  const current = column.getFilterValue() as ColumnFilterValue | undefined;

  const apply = (op: string, value: string) => {
    if (!NO_VALUE_OPS.has(op) && value === "") column.setFilterValue(undefined);
    else column.setFilterValue({ op, value } satisfies ColumnFilterValue);
    onApply();
  };
  const clear = () => {
    column.setFilterValue(undefined);
    onApply();
  };

  return (
    // Rendered inside the column's kebab Menu. Stop key events (except Escape)
    // from bubbling so the Menu's keyboard nav doesn't hijack typing in the inputs.
    <Stack
      gap="xs"
      px="sm"
      pb={4}
      onKeyDown={(e) => {
        if (e.key !== "Escape") e.stopPropagation();
      }}
    >
      <Editor meta={meta} current={current} onApply={apply} onClear={clear} />
    </Stack>
  );
}

function Editor({
  meta,
  current,
  onApply,
  onClear,
}: {
  meta: ColumnFilterMeta;
  current?: ColumnFilterValue;
  onApply: (op: string, value: string) => void;
  onClear: () => void;
}) {
  switch (meta.kind) {
    case "relation":
      return <RelationEditor meta={meta} current={current} onApply={onApply} onClear={onClear} />;
    case "boolean":
      return <BooleanEditor current={current} onApply={onApply} onClear={onClear} />;
    case "enum":
      return (
        <EnumEditor
          enumValues={meta.enumValues ?? []}
          resource={meta.resource}
          field={meta.field}
          current={current}
          onApply={onApply}
          onClear={onClear}
        />
      );
    case "number":
      return <NumberEditor current={current} onApply={onApply} onClear={onClear} />;
    case "date":
      return <DateEditor current={current} onApply={onApply} onClear={onClear} />;
    default:
      return <StringEditor current={current} onApply={onApply} onClear={onClear} />;
  }
}
