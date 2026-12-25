import { Anchor, Box, Breadcrumbs, Group, Loader, Text, UnstyledButton } from "@mantine/core";
import { IconChevronRight, IconGripVertical } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { EmptyState } from "@/components/primitives";
import { RecordPicture } from "@/components/RecordPicture";
import { SortableGrid, type SortHandle } from "@/components/SortableGrid";
import { TREE_LIMIT, TREE_PAGE } from "@/components/TreeList";
import { useToast } from "@/components/toastStore";
import { planFields, toSeedRecord } from "@/data/live";
import type { SeedRecord } from "@/data/types";
import { useT } from "@/lib/i18n";
import { assertOnline } from "@/lib/offline/OfflineError";
import { crudKeys } from "./hooks";
import { resourceLabels } from "./labels";
import {
  byPlace,
  type PlaceChange,
  planReorder,
  type ReorderSpec,
  undoOf,
  withPlaces,
} from "./reorder";
import s from "./reorderView.module.css";
import { treeParentOf } from "./tree";
import type { AnyResourceDescriptor } from "./types";
import { buildListWire } from "./wire";

type Row = Record<string, unknown> & { id: string };

/** The query key of the rows the ordering mode reads. */
export const reorderKey = (d: AnyResourceDescriptor) => [d.name, "reorder"] as const;

/**
 * Write one record's new place, the way its resource says (`ReorderSpec`): a PATCH of the field, or a PUT of the
 * update the service takes.
 */
export function writePlace(
  d: AnyResourceDescriptor,
  spec: ReorderSpec,
  row: Record<string, unknown>,
  value: number,
): Promise<unknown> {
  assertOnline();
  const id = String(row.id);
  const body = spec.body ? spec.body(row, value) : { [spec.field]: value };
  if (spec.method === "put") return d.repository().update(id, body as never);
  const service = d.service?.();
  if (!service) return d.repository().update(id, body as never);
  return service.patch(id, body as never);
}

/**
 * Write a set of place changes at once. Every write is sent; when one is refused, the ones that landed are written
 * back to their old places, so the records are left as they were, and the promise rejects.
 */
export async function writePlaces(
  d: AnyResourceDescriptor,
  spec: ReorderSpec,
  rows: readonly Record<string, unknown>[],
  changes: readonly PlaceChange[],
): Promise<void> {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const results = await Promise.allSettled(
    changes.map((c) => writePlace(d, spec, byId.get(c.id) ?? { id: c.id }, c.to)),
  );
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (!failed) return;
  const landed = changes.filter((_, i) => results[i]?.status === "fulfilled");
  await Promise.allSettled(
    landed.map((c) =>
      writePlace(d, spec, { ...(byId.get(c.id) ?? { id: c.id }), [spec.field]: c.to }, c.from),
    ),
  );
  throw failed.reason;
}

/**
 * Write a level's whole order in one call (`ReorderSpec.writeLevel`): the ids of the records under `parent`, in the
 * order the changes leave them.
 */
export async function writeLevel(
  spec: ReorderSpec,
  rows: readonly Record<string, unknown>[],
  changes: readonly PlaceChange[],
  level: { parent: string | null; of: (row: Record<string, unknown>) => boolean },
): Promise<void> {
  assertOnline();
  const placed = withPlaces(rows, changes, spec.field);
  const ids = byPlace(placed.filter(level.of), spec.field).map((r) => String(r.id));
  await spec.writeLevel?.(ids, { parent: level.parent });
}

/** Every record of the resource, lowest place first, read page by page up to `TREE_LIMIT`. */
function useOrderedRows(d: AnyResourceDescriptor, field: string) {
  return useQuery({
    queryKey: reorderKey(d),
    queryFn: async () => {
      const data: Row[] = [];
      let total = Number.POSITIVE_INFINITY;
      for (let page = 1; data.length < Math.min(total, TREE_LIMIT); page++) {
        const { wire, query } = buildListWire(d, {
          page,
          pageSize: TREE_PAGE,
          sort: [{ field, dir: "asc" }],
          allFields: true,
        });
        const answer = (await d.repository().findAll(query, wire)) as {
          data?: Row[];
          total?: number;
        };
        const rows = answer.data ?? [];
        data.push(...rows);
        total = typeof answer.total === "number" ? answer.total : data.length;
        if (rows.length < TREE_PAGE) break;
      }
      return { rows: byPlace(data, field), total };
    },
  });
}

/**
 * The ordering mode of a list: the resource's records in their order, each with a handle that drags it to a new
 * place (`SortableGrid`, so the mouse, touch and the keyboard all move it, and each move is announced). A
 * hierarchy is ordered one level at a time, among the records that share a parent: the person steps into a
 * record to order what is under it, and back out by the path above.
 *
 * A drop shows at once and saves only the records whose place changed. A drop that changes nothing sends nothing.
 * A refused save puts the order back and says so; a saved one offers to undo it.
 */
export function ReorderView({ descriptor: d }: { descriptor: AnyResourceDescriptor }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const spec = d.reorder as ReorderSpec;
  const field = spec.field;
  const parentField = treeParentOf(d);
  const plural = resourceLabels(d).plural;
  const plan = useMemo(() => planFields(d), [d]);
  const read = useOrderedRows(d, field);
  // The order on screen: the read, then each drop on top of it until the read comes back.
  const [local, setLocal] = useState<Row[] | null>(null);
  const [parent, setParent] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = local ?? read.data?.rows ?? [];

  const parentOf = useCallback(
    (r: Row): string | null => {
      if (!parentField) return null;
      const v = r[parentField];
      return typeof v === "string" && v !== "" ? v : null;
    },
    [parentField],
  );
  const ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  // A record whose parent is not among the rows is ordered with the top level, as the tree draws it.
  const levelOf = useCallback(
    (r: Row): string | null => {
      const p = parentOf(r);
      return p && ids.has(p) ? p : null;
    },
    [parentOf, ids],
  );
  const siblings = useMemo(
    () =>
      byPlace(
        rows.filter((r) => levelOf(r) === parent),
        field,
      ),
    [rows, levelOf, parent, field],
  );
  const childCount = useMemo(() => {
    const out = new Map<string, number>();
    for (const r of rows) {
      const p = levelOf(r);
      if (p) out.set(p, (out.get(p) ?? 0) + 1);
    }
    return out;
  }, [rows, levelOf]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const seed = useCallback((r: Row): SeedRecord => toSeedRecord(r, plan), [plan]);

  // The way from the top down to the level being ordered.
  const path = useMemo(() => {
    const out: Row[] = [];
    const seen = new Set<string>();
    let at = parent ? byId.get(parent) : undefined;
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      out.unshift(at);
      const p = levelOf(at);
      at = p ? byId.get(p) : undefined;
    }
    return out;
  }, [parent, byId, levelOf]);

  /** Apply `changes` to what is on screen and write them; on a refusal, put `before` back. */
  const commit = useCallback(
    async (before: Row[], changes: PlaceChange[], undoing: boolean) => {
      if (changes.length === 0) return;
      setLocal(withPlaces(before, changes, field));
      setSaving(true);
      try {
        if (spec.writeLevel) {
          await writeLevel(spec, before, changes, {
            parent,
            of: (r) => levelOf(r as Row) === parent,
          });
        } else {
          await writePlaces(d, spec, before, changes);
        }
      } catch {
        setLocal(before);
        setSaving(false);
        toast(t("list.reorder.failed"));
        return;
      }
      const after = withPlaces(before, changes, field);
      if (spec.writeLevel) {
        // The service renumbered the level its own way: read the places it gave, then show them.
        await qc.invalidateQueries({ queryKey: reorderKey(d) });
      } else {
        qc.setQueryData(reorderKey(d), (old: { rows: Row[]; total: number } | undefined) =>
          old ? { ...old, rows: byPlace(withPlaces(old.rows, changes, field), field) } : old,
        );
      }
      setSaving(false);
      setLocal(null);
      // Every other read of the resource (the list, the tree, a record) reads the new places again.
      void qc.invalidateQueries({
        queryKey: crudKeys(d.name).all,
        predicate: (q) => q.queryKey[1] !== "reorder",
      });
      if (undoing) {
        toast(t("list.reorder.undone"));
        return;
      }
      toast(t("list.reorder.saved"), {
        label: t("actions.undo"),
        run: () => {
          void commit(after, undoOf(changes), true);
        },
      });
    },
    [d, spec, field, parent, levelOf, qc, toast, t],
  );

  const onReorder = (next: string[]) => {
    const changes = planReorder(siblings, next, field);
    // A drop that leaves every record where it was writes nothing.
    if (changes.length === 0) return;
    void commit(rows, changes, false);
  };

  if (read.isLoading) {
    return (
      <Group justify="center" py={32}>
        <Loader size="sm" />
      </Group>
    );
  }
  if (rows.length === 0) {
    return <EmptyState title={t("list.reorder.empty")} />;
  }

  const capped = (read.data?.total ?? 0) > (read.data?.rows.length ?? 0);

  return (
    <Box className={s.view} data-reorder>
      <Text className={s.hint}>{t("list.reorder.hint")}</Text>
      {capped ? (
        <Text className={s.hint}>{t("list.reorder.capped", { count: rows.length })}</Text>
      ) : null}
      {parentField && parent ? (
        <Breadcrumbs separator={<IconChevronRight size={12} />} className={s.path}>
          <Anchor component="button" type="button" fz={13} onClick={() => setParent(null)}>
            {t("list.reorder.top")}
          </Anchor>
          {path.map((p, i) =>
            i === path.length - 1 ? (
              <Text key={p.id} fz={13} fw={600} c="var(--bb-ink)">
                {seed(p).name}
              </Text>
            ) : (
              <Anchor
                key={p.id}
                component="button"
                type="button"
                fz={13}
                onClick={() => setParent(p.id)}
              >
                {seed(p).name}
              </Anchor>
            ),
          )}
        </Breadcrumbs>
      ) : null}
      {saving ? (
        <Text className={s.saving} role="status">
          {t("list.reorder.saving")}
        </Text>
      ) : null}
      <SortableGrid
        items={siblings}
        getId={(r) => r.id}
        nameOf={(r) => seed(r).name}
        label={t("list.reorder.label", { plural: plural.toLowerCase() })}
        layout="column"
        gap={0}
        disabled={saving}
        onReorder={onReorder}
        renderItem={(r, _i, handle, dragging) => (
          <ReorderRow
            row={seed(r)}
            handle={handle}
            dragging={dragging}
            hidden={r.is_visible === false || r.visible === false || r.is_active === false}
            count={childCount.get(r.id) ?? 0}
            onOpen={parentField ? () => setParent(r.id) : undefined}
          />
        )}
      />
    </Box>
  );
}

function ReorderRow({
  row,
  handle,
  dragging,
  hidden,
  count,
  onOpen,
}: {
  row: SeedRecord;
  handle: SortHandle;
  dragging: boolean;
  hidden: boolean;
  /** How many records hang under this one. */
  count: number;
  onOpen?: () => void;
}) {
  const t = useT();
  return (
    <div className={s.row} data-dragging={dragging || undefined}>
      <button
        type="button"
        className={s.handle}
        aria-label={t("list.reorder.handle", { name: row.name })}
        {...handle}
      >
        <IconGripVertical size={18} stroke={1.6} aria-hidden />
      </button>
      {row.picture ? <RecordPicture picture={row.picture} name={row.name} size={32} /> : null}
      <div className={s.name}>
        <Text fz={14} fw={500} c={hidden ? "var(--bb-dim)" : "var(--bb-ink)"} truncate>
          {row.name}
        </Text>
        {row.sub && row.sub !== "—" ? (
          <Text fz={12} c="var(--bb-dim)" truncate>
            {row.sub}
          </Text>
        ) : null}
      </div>
      {hidden ? (
        <Text component="span" fz={11.5} c="var(--bb-dim)" className={s.tag}>
          {t("views.tree.hidden")}
        </Text>
      ) : null}
      {onOpen && count > 0 ? (
        <UnstyledButton
          className={s.open}
          onClick={onOpen}
          aria-label={t("list.reorder.open", { name: row.name, count })}
        >
          <span>{count}</span>
          <IconChevronRight size={14} stroke={1.8} aria-hidden />
        </UnstyledButton>
      ) : null}
    </div>
  );
}
