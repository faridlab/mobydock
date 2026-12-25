import { Button, Radio, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { keycap } from "@/components/keycap";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/toastStore";
import { resourceLabels } from "@/crud/labels";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { type SheetFormat, writeSheet } from "@/lib/sheet";
import { midSentence } from "@/lib/words";
import { fieldLabel } from "../fieldLabels";
import { useResourceListFetch } from "../hooks";
import { deriveFields, formFields } from "../introspect";
import type { AnyResourceDescriptor, FieldKind, FilterSpec, SortSpec } from "../types";
import s from "./transfer.module.css";

/** Kinds a sheet holds as a plain cell; references, ids and nested data stay out. */
const EXPORTED: ReadonlySet<FieldKind> = new Set([
  "string",
  "text",
  "number",
  "boolean",
  "enum",
  "date",
]);

/** Rows read per request, and the most a file takes. */
const PAGE = 100;
export const EXPORT_MAX = 10_000;

export type ExportScope = "all" | "filtered" | "selected";

/** The columns an export writes: the resource's form fields that a sheet holds as plain cells. */
export function exportColumns(d: AnyResourceDescriptor) {
  const schema = d.schema.entity ?? d.schema.update;
  return schema ? formFields(deriveFields(schema)).filter((f) => EXPORTED.has(f.kind)) : [];
}

/**
 * "Export" in the list's menu (the Figma's Ekspor dialog): which rows (all of them, those the search and filters
 * show, or the ones ticked) and in which format (.xlsx or .csv). The rows are read through the same list wire the
 * screen uses, a page at a time, so a filter means here what it means on screen.
 */
export function ExportDialog({
  descriptor: d,
  opened,
  onClose,
  search,
  filters,
  sort,
  filteredTotal,
  selectedIds,
}: {
  descriptor: AnyResourceDescriptor;
  opened: boolean;
  onClose: () => void;
  search: string;
  filters: readonly FilterSpec[];
  sort?: SortSpec[];
  /** How many rows the search and filters show now. */
  filteredTotal?: number;
  selectedIds: readonly string[];
}) {
  const t = useT();
  const toast = useToast();
  const fetchPage = useResourceListFetch(d);
  const labels = resourceLabels(d);
  const narrowed = search.trim() !== "" || filters.length > 0;
  const [scope, setScope] = useState<ExportScope>(selectedIds.length ? "selected" : "all");
  const [format, setFormat] = useState<SheetFormat>("xlsx");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // How many there are in all, counted once the dialog opens.
  const all = useQuery({
    queryKey: ["export-total", d.name],
    queryFn: async () => (await fetchPage({ page: 1, pageSize: 1 })).total,
    enabled: opened,
    staleTime: 30_000,
  });
  const count = (n: number | undefined) =>
    n === undefined
      ? "…"
      : t("list.transfer.export.count", { count: n, plural: midSentence(labels.plural) });

  async function run() {
    const where: FilterSpec[] =
      scope === "selected"
        ? [{ field: "id", op: "in", value: selectedIds.join(",") }]
        : scope === "filtered"
          ? [...filters]
          : [];
    const columns = exportColumns(d);
    const rows: unknown[][] = [];
    try {
      for (let page = 1; rows.length < EXPORT_MAX; page++) {
        const res = await fetchPage({
          page,
          pageSize: PAGE,
          search: scope === "filtered" ? search.trim() || undefined : undefined,
          filters: where,
          sort,
          allFields: true,
        });
        const total = Math.min(res.total ?? res.data.length, EXPORT_MAX);
        for (const r of res.data as Record<string, unknown>[]) {
          rows.push(
            columns.map((c) =>
              c.kind === "boolean" && r[c.name] !== null && r[c.name] !== undefined
                ? r[c.name]
                  ? t("common.yes")
                  : t("common.no")
                : r[c.name],
            ),
          );
        }
        setProgress({ done: rows.length, total });
        if (res.data.length < PAGE || rows.length >= total) break;
      }
      const stamp = new Date().toISOString().slice(0, 10);
      await writeSheet(
        `${labels.plural.toLowerCase().replace(/\s+/g, "-")}-${stamp}`,
        format,
        columns.map((c) => fieldLabel(d, c.name)),
        rows.slice(0, EXPORT_MAX),
      );
      toast(t("list.transfer.export.done", { count: Math.min(rows.length, EXPORT_MAX) }));
      onClose();
    } catch (err) {
      toast(`${t("list.transfer.export.failed")}: ${getErrorMessage(err)}`);
    } finally {
      setProgress(null);
    }
  }

  return (
    <Sheet
      opened={opened}
      onClose={onClose}
      title={t("list.transfer.export.title", { label: labels.plural })}
      footer={
        <>
          <Button variant="subtle" size="sm" onClick={onClose} rightSection={keycap("esc")}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" onClick={() => void run()} loading={progress !== null}>
            {t("list.transfer.export.submit")}
          </Button>
        </>
      }
    >
      <Stack gap={20}>
        <Radio.Group
          label={t("list.transfer.export.scope")}
          value={scope}
          onChange={(v) => setScope(v as ExportScope)}
        >
          <Stack gap={10} mt={10}>
            <Radio.Card value="all" className={s.option}>
              <Radio.Indicator />
              <span>
                <Text fw={600} size="sm">
                  {t("list.transfer.export.all", { plural: midSentence(labels.plural) })}
                </Text>
                <Text size="xs" c="dimmed">
                  {count(all.data)}
                </Text>
              </span>
            </Radio.Card>
            <Radio.Card value="filtered" className={s.option} disabled={!narrowed}>
              <Radio.Indicator />
              <span>
                <Text fw={600} size="sm">
                  {t("list.transfer.export.filtered")}
                </Text>
                <Text size="xs" c="dimmed">
                  {narrowed ? count(filteredTotal) : t("list.transfer.export.noFilter")}
                </Text>
              </span>
            </Radio.Card>
            <Radio.Card value="selected" className={s.option} disabled={selectedIds.length === 0}>
              <Radio.Indicator />
              <span>
                <Text fw={600} size="sm">
                  {t("list.transfer.export.selected")}
                </Text>
                <Text size="xs" c="dimmed">
                  {selectedIds.length
                    ? count(selectedIds.length)
                    : t("list.transfer.export.pickFirst", { plural: midSentence(labels.plural) })}
                </Text>
              </span>
            </Radio.Card>
          </Stack>
        </Radio.Group>

        <Radio.Group
          label={t("list.transfer.export.format")}
          value={format}
          onChange={(v) => setFormat(v as SheetFormat)}
        >
          <div className={s.formats}>
            <Radio.Card value="xlsx" className={s.option}>
              <Radio.Indicator />
              <Text fw={600} size="sm">
                Excel (.xlsx)
              </Text>
            </Radio.Card>
            <Radio.Card value="csv" className={s.option}>
              <Radio.Indicator />
              <Text fw={600} size="sm">
                CSV (.csv)
              </Text>
            </Radio.Card>
          </div>
        </Radio.Group>

        {progress ? (
          <Text size="sm" c="dimmed">
            {t("list.transfer.export.reading", { done: progress.done, total: progress.total })}
          </Text>
        ) : null}
      </Stack>
    </Sheet>
  );
}
