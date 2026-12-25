import { Loader, Select } from "@mantine/core";
import { useRelationSearch } from "@/crud/useRelationOptions";
import { useT } from "@/lib/i18n";
import { useCellEditor } from "./CellEditorFrame";
import type { CellEditorProps } from "./types";

/** relation: a list of the related records; choosing one saves its id into the key field. */
export function RelationCell({ relation, meta }: CellEditorProps) {
  const t = useT();
  const { draft, pick, variant, fieldProps } = useCellEditor();
  // Searched on the service as typed, so a related table past its first 100 rows is reached whole.
  const { options, isLoading, isFetching, searchProps } = useRelationSearch(
    relation?.resource,
    relation?.labelField,
    { selected: (draft as string) || null },
  );
  return (
    <Select
      {...fieldProps}
      data={options}
      value={(draft as string) || null}
      onChange={(v) => pick(v ?? "")}
      searchable
      {...searchProps}
      clearable={!meta?.required}
      defaultDropdownOpened={variant === "cell"}
      rightSection={isLoading ? <Loader size={14} aria-label={t("common.loading")} /> : undefined}
      nothingFoundMessage={isLoading || isFetching ? t("common.loading") : t("table.filter.noData")}
      comboboxProps={{ withinPortal: true }}
    />
  );
}
