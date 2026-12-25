import { Box, Group, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { Chip } from "@/components/controls";
import { EmptyState, ListRow, Mark, StatusPill } from "@/components/primitives";
import { SkeletonLines } from "@/components/SkeletonLines";
import type { ChildRelation } from "@/crud/childRelations";
import { useResourceList } from "@/crud/hooks";
import { getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { planFields, toSeedRecord } from "@/data/live";
import type { SeedRecord } from "@/data/types";
import { useT } from "@/lib/i18n";
import { initialsOf } from "@/lib/initials";
import { midSentence } from "@/lib/words";
import { appOfKey } from "@/menu";
import { paths, useGo } from "@/paths";

/**
 * A record's child collections, as tabs and as the table under one.
 *
 * A country holds provinces, a province holds cities, an order holds its lines:
 * the schema says so already, through the key each child carries back to its
 * parent (`src/crud/childRelations.ts`). These two pieces render that — a chip
 * carrying the collection's name and how many there are, and a table of the
 * rows themselves, filtered to the record in view.
 *
 * Nothing here is authored per entity. The columns are the same ones the
 * child's own list would show, derived from its schema by the same planner, so
 * a tab on a parent and the child's own screen never disagree about what a row
 * says.
 */

/** Rows per page inside a tab. A tab is a way in, not the list screen. */
const PAGE_SIZE = 10;

/** The query behind one collection: the child's rows, keyed to this parent. */
function useChildRows(relation: ChildRelation, parentId: string, page: number) {
  const descriptor = getResource(relation.resource);
  const filters = useMemo(
    () => [{ field: relation.fk, op: "eq", value: parentId }],
    [relation.fk, parentId],
  );
  // The descriptor is always present — `childRelationsOf` only names registered
  // resources — but the hook has to be called unconditionally either way, so a
  // missing one becomes a query over an empty stand-in rather than a branch.
  const query = useResourceList(descriptor ?? EMPTY_DESCRIPTOR, {
    page,
    pageSize: PAGE_SIZE,
    filters,
  });
  return { descriptor, query };
}

/**
 * One tab: the collection's name and its size.
 *
 * The count is the reason this is its own component. A record can be pointed at
 * by fifty other entities, and asking for every count at once would be fifty
 * requests to label a row of chips — so each chip owns the one query that
 * labels it, and a screen decides how many chips it can afford to show.
 */
export function ChildTab({
  relation,
  label,
  parentId,
  active,
  onClick,
}: {
  relation: ChildRelation;
  /** Disambiguated by the screen when two collections share a name. */
  label: string;
  parentId: string;
  active: boolean;
  onClick: () => void;
}) {
  const query = useChildCount(relation, parentId);
  return (
    <Chip active={active} onClick={onClick} count={query.data?.total ?? undefined}>
      {label}
    </Chip>
  );
}

/**
 * How many of a collection hang off one parent. One row is enough to learn the
 * total, so the query reads a single row rather than a page it will never show.
 *
 * The row is also the proof that the count is this parent's. A service that does
 * not filter a list by the key it is asked for answers with the whole collection,
 * and that total would read as "four refunds" on a record none of them point at.
 * When the row read back names another parent, the filter was not applied, so the
 * result carries no data and the screens show no count rather than a wrong one.
 */
export function useChildCount(relation: ChildRelation, parentId: string) {
  const descriptor = getResource(relation.resource);
  const filters = useMemo(
    () => [{ field: relation.fk, op: "eq", value: parentId }],
    [relation.fk, parentId],
  );
  // The key is asked for so the row carries it, even where the list does not show it.
  const fields = useMemo(() => [relation.fk], [relation.fk]);
  const query = useResourceList(descriptor ?? EMPTY_DESCRIPTOR, {
    page: 1,
    pageSize: 1,
    filters,
    fields,
  });
  const sample = (query.data?.data?.[0] ?? undefined) as Record<string, unknown> | undefined;
  const key = sample?.[relation.fk];
  const filtered = key === undefined || key === null || String(key) === parentId;
  return filtered ? query : { ...query, data: undefined };
}

/** The table under an open tab. */
export function ChildRecordsPanel({
  relation,
  label,
  parentId,
  parentName,
}: {
  relation: ChildRelation;
  label: string;
  parentId: string;
  /** The record these rows hang off, named in the empty state. */
  parentName: string;
}) {
  const go = useGo();
  const tr = useT();
  const [page, setPage] = useState(1);
  const { descriptor, query } = useChildRows(relation, parentId, page);

  const plan = useMemo(() => (descriptor ? planFields(descriptor) : null), [descriptor]);
  const rows = useMemo(() => {
    if (!plan) return [];
    const data = (query.data?.data ?? []) as Record<string, unknown>[];
    return data.map((r) => toSeedRecord(r, plan));
  }, [query.data, plan]);

  // A child with a screen of its own is a link; one that only ever lives inside
  // a parent is not, because there is nowhere to send the reader.
  const app = appOfKey(relation.resource);
  const openRow = app
    ? (row: SeedRecord) => go(paths.record(app.id, relation.resource, row.id))
    : undefined;

  const total = query.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (query.isLoading) {
    return <SkeletonLines lines={4} title={false} />;
  }

  if (query.error) {
    return (
      <EmptyState
        title={tr("record.child.loadFailed", { label: midSentence(label) })}
        body={(query.error as Error).message}
      />
    );
  }

  if (!rows.length) {
    return (
      <EmptyState
        title={tr("record.child.empty", { label: midSentence(label) })}
        body={tr("record.child.emptyBody", { name: parentName })}
      />
    );
  }

  return (
    <Box>
      {rows.map((row, i) => (
        <ListRow key={row.id} first={i === 0} onClick={openRow ? () => openRow(row) : undefined}>
          <Group gap={11} wrap="nowrap" align="center">
            <Mark size={30} mono={false}>
              {initialsOf(row.name)}
            </Mark>
            <Box style={{ flex: 1, minWidth: 0 }}>
              <Text fz={13.5} fw={500} truncate>
                {row.name}
              </Text>
              <Text fz={12} c="var(--bb-dim)" truncate>
                {row.sub}
              </Text>
            </Box>
            {/* The child's own columns, as its list would show them. Kept to
                two: this is a glance at what hangs off the record, and the
                child's list screen is where the full set belongs. */}
            {row.cells.slice(0, 2).map((cell, c) => (
              <Text
                // biome-ignore lint/suspicious/noArrayIndexKey: a cell's slot is its identity
                key={c}
                fz={13}
                c="var(--bb-text)"
                style={{ flex: "0 1 160px", minWidth: 0 }}
                truncate
              >
                {cell}
              </Text>
            ))}
            {row.status ? <StatusPill status={row.status} /> : null}
          </Group>
        </ListRow>
      ))}

      {total > PAGE_SIZE ? (
        <Group justify="space-between" mt={14}>
          <Text fz={12.5} c="var(--bb-dim)">
            {tr("record.child.range", {
              from: (page - 1) * PAGE_SIZE + 1,
              to: Math.min(page * PAGE_SIZE, total),
              total,
            })}
          </Text>
          <Group gap={8}>
            <Chip onClick={page > 1 ? () => setPage(page - 1) : undefined}>
              {tr("common.previous")}
            </Chip>
            <Chip onClick={page < lastPage ? () => setPage(page + 1) : undefined}>
              {tr("common.next")}
            </Chip>
          </Group>
        </Group>
      ) : null}
    </Box>
  );
}

/**
 * Stands in for a descriptor that could not be resolved, so the hooks above
 * stay unconditional. Its repository returns nothing rather than throwing: a
 * tab whose resource vanished should render empty, not take the screen down.
 */
const EMPTY_DESCRIPTOR = {
  name: "",
  label: { singular: "", plural: "" },
  schema: { create: undefined, update: undefined },
  repository: () => ({ findAll: async () => ({ data: [], total: 0 }) }),
} as unknown as AnyResourceDescriptor;
