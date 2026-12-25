import { Loader, MultiSelect, Select } from "@mantine/core";
import { useState } from "react";
import type { ColumnFilterMeta } from "@/crud/types";
import { useRelationSearch } from "@/crud/useRelationOptions";
import { useT } from "@/lib/i18n";
import { NO_VALUE_OPS, RELATION_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

/**
 * Filter a reference (FK) column by the related record. Options are fetched from
 * the referenced resource's own endpoint (same source the form's relation select
 * uses), so the dropdown lists e.g. providers when filtering `provider_id`. The
 * emitted value is the related record id(s); the wire field is the FK (mapped in
 * ResourceListPage), so it serializes as `provider_id[eq]=<uuid>`.
 */
export function RelationEditor({
  meta,
  current,
  onApply,
  onClear,
}: EditorProps & { meta: ColumnFilterMeta }) {
  const [op, setOp] = useState(current?.op ?? "eq");
  const [values, setValues] = useState<string[]>(current?.value ? current.value.split(",") : []);
  const t = useT();
  const ops = useOpOptions(RELATION_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  const single = op === "eq" || op === "ne";

  // Options come from the related resource's endpoint; skip the fetch for the
  // value-less ops (isnull/isnotnull). Label is read by both casings inside the hook.
  // Searched on the service as typed, so a related table past its first 100 rows is reached whole.
  const { options, isLoading, isFetching, searchProps } = useRelationSearch(
    meta.relation?.resource,
    meta.relation?.labelField,
    { enabled: !noValue, selected: values },
  );

  const selectExtras = {
    searchable: true,
    clearable: true,
    nothingFoundMessage: isLoading || isFetching ? t("common.loading") : t("table.filter.noData"),
    rightSection: isLoading ? <Loader size="xs" /> : undefined,
    comboboxProps: { withinPortal: false },
    "data-autofocus": true,
    ...searchProps,
  } as const;

  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "eq")} {...opSelectProps} />
      {noValue && <NoValueHint />}
      {!noValue && single && (
        <Select
          data={options}
          value={values[0] ?? ""}
          onChange={(v) => setValues(v ? [v] : [])}
          placeholder={t("table.filter.select")}
          {...selectExtras}
        />
      )}
      {!noValue && !single && (
        <MultiSelect
          data={options}
          value={values}
          onChange={setValues}
          placeholder={t("table.filter.select")}
          {...selectExtras}
        />
      )}
      <ApplyBar onApply={() => onApply(op, noValue ? "1" : values.join(","))} onClear={onClear} />
    </>
  );
}
