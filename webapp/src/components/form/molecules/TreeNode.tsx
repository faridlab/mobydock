import { Group, Select, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useController, useWatch } from "react-hook-form";
import { fieldLabel } from "@/crud/fieldLabels";
import type { AnyResourceDescriptor, CrudMoleculeProps } from "@/crud/types";
import { useT } from "@/lib/i18n";

/**
 * The parent picker for a self-referencing hierarchy.
 *
 * Ten entities are trees: `Account` (chart of accounts), `CostCenter`, `FiscalPeriod`,
 * `Company`, `Department`, `Industry`, `Structure`, `Territory`, `FileComment`
 * (threaded), `MailMessageSubtype`.
 *
 * The reason this is a molecule and not a plain relation select: a node may not be its
 * own parent, nor the parent of any of its DESCENDANTS — choosing one creates a cycle
 * that breaks every tree walk downstream. That check is the one piece of logic all ten
 * would otherwise reimplement, and the one most likely to be got wrong.
 *
 * `level` and `path` are derived by the backend; where bound they are displayed, never
 * offered for editing.
 *
 * Slots: `parent` (required), `level`, `path`, `is_group`, `sort_order`.
 */

interface Row {
  id: string;
  parent: string | null;
  label: string;
}

/** Ids that would create a cycle: the node itself, plus everything beneath it. */
export function cyclicIds(rows: Row[], selfId: string | undefined): Set<string> {
  const out = new Set<string>();
  if (!selfId) return out;
  out.add(selfId);
  const children = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.parent) continue;
    const arr = children.get(r.parent) ?? [];
    arr.push(r.id);
    children.set(r.parent, arr);
  }
  const walk = (id: string) => {
    for (const child of children.get(id) ?? []) {
      if (out.has(child)) continue; // already-cyclic data must not hang the walk
      out.add(child);
      walk(child);
    }
  };
  walk(selfId);
  return out;
}

/** The tree's own rows, keeping `parent_id` — `useRelationOptions` drops it, and
 *  without it descendants cannot be computed. */
function useTreeRows(descriptor: AnyResourceDescriptor, parentField: string, labelField: string) {
  const { data } = useQuery({
    // Under the resource's root, so a write to it refreshes the tree as well.
    queryKey: [descriptor.name, "tree-rows", parentField],
    queryFn: () => descriptor.repository().findAll({ page: 1, limit: 500, sortOrder: "asc" }),
  });
  return useMemo<Row[]>(
    () =>
      // biome-ignore lint/suspicious/noExplicitAny: rows are per-resource
      ((data?.data ?? []) as any[]).map((r) => ({
        id: String(r.id),
        parent: r[parentField] ? String(r[parentField]) : null,
        label: String(r[labelField] ?? r.name ?? r.id),
      })),
    [data, parentField, labelField],
  );
}

export function TreeNode({ control, bind, descriptor, disabled }: CrudMoleculeProps) {
  const t = useT();
  const parentName = bind.parent;
  const [selfId, level, path] = useWatch({
    control,
    name: ["id", bind.level ?? "", bind.path ?? ""],
  }) as unknown[];
  const rows = useTreeRows(descriptor, parentName ?? "parent_id", descriptor.labelField ?? "name");
  const { field } = useController({ control, name: parentName ?? "" });

  const excluded = useMemo(
    () => cyclicIds(rows, typeof selfId === "string" ? selfId : undefined),
    [rows, selfId],
  );
  const options = useMemo(
    () => rows.filter((r) => !excluded.has(r.id)).map((r) => ({ value: r.id, label: r.label })),
    [rows, excluded],
  );

  if (!parentName) return null;

  return (
    <Group align="flex-start" gap="sm" wrap="nowrap">
      <Select
        style={{ flex: 1 }}
        label={fieldLabel(descriptor, parentName)}
        data={options}
        value={typeof field.value === "string" ? field.value : null}
        onChange={field.onChange}
        onBlur={field.onBlur}
        searchable
        clearable
        disabled={disabled}
        nothingFoundMessage={t("inputs.tree.noParent")}
      />
      {(typeof level === "number" || typeof path === "string") && (
        <div>
          <Text size="sm" fw={500} mb={4}>
            {t("inputs.tree.depth")}
          </Text>
          <Text size="sm" c="dimmed" pt={7} title={typeof path === "string" ? path : undefined}>
            {typeof level === "number" ? t("inputs.tree.level", { level }) : String(path)}
          </Text>
        </div>
      )}
    </Group>
  );
}
