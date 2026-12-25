import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { fetchAggregate } from "./aggregate";
import { crudKeys } from "./hooks";
import type { AnyResourceDescriptor, FilterSpec, SortSpec } from "./types";
import { buildListWire } from "./wire";

type Row = Record<string, unknown>;

/** A line in a grouped list that is not a record: a group's heading or its "more" line. */
export type GroupLine =
  | {
      __kind: "head";
      key: string | null;
      count: number;
      open: boolean;
      /** Too large to read inside a group: it opens as a filtered list instead. */
      big: boolean;
      id: string;
    }
  | { __kind: "more"; key: string | null; shown: number; count: number; id: string };

export const isGroupLine = (row: Row): row is Row & GroupLine =>
  row.__kind === "head" || row.__kind === "more";

/** How many rows a group shows when first opened, and how many each "more" adds. */
const STEP = 10;
/** Groups opened on arrival: the largest few; the rest wait for a click. */
const OPEN_FIRST = 4;
/**
 * A group past this many rows is not read inside the grouped list: its first
 * rows "newest first" can take the database longer than a request may wait on
 * a log of millions. Its heading offers it as a filtered list instead.
 */
export const BIG_GROUP = 50_000;

/**
 * A list read in groups. The groups and their counts come from one aggregate
 * over the list's filters, so a group's count is the server's, not the page
 * in hand's; each open group then reads its own first rows, so grouping a
 * table of millions reads a few dozen rows, not the table.
 *
 * The result is one array of rows for one table — headings and "more" lines
 * between the records — so the columns stay aligned under one header.
 */
export function useGroupedRows({
  d,
  field,
  filters,
  sort,
  fields,
  search,
  openAll = false,
  step = STEP,
  order,
}: {
  d: AnyResourceDescriptor;
  /** The field to group by; null reads nothing (the list is not grouped). */
  field: string | null;
  filters: readonly FilterSpec[];
  sort?: SortSpec[];
  fields?: string[];
  search?: string;
  /** Every group open (a board's columns), not only the largest few. */
  openAll?: boolean;
  /** Rows a group shows at first, and how many each "more" adds. */
  step?: number;
  /** The groups in this order (a status's own order); otherwise largest first. */
  order?: readonly string[];
}) {
  const groups = useQuery({
    queryKey: [d.name, "groups", field, filters],
    queryFn: () => fetchAggregate(d, filters, { groupBy: field as string, groupLimit: 50 }),
    enabled: field != null,
  });
  const ordered = useMemo(() => {
    const all = (groups.data?.groups ?? []).slice();
    if (!order?.length) return all.sort((a, b) => b.count - a.count);
    const rank = (key: string | null) => {
      const i = key == null ? -1 : order.indexOf(key);
      return i === -1 ? order.length : i;
    };
    return all.sort((a, b) => rank(a.key) - rank(b.key));
  }, [groups.data, order]);
  // What the reader opened or closed, and how far they read into each group;
  // a group they never touched follows the "largest few open" rule.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [limit, setLimit] = useState<Record<string, number>>({});
  const k = (key: string | null) => key ?? "∅";
  const countOf = (key: string | null) => ordered.find((g) => g.key === key)?.count ?? 0;
  const isOpen = (key: string | null, i: number) =>
    countOf(key) <= BIG_GROUP && (toggled[k(key)] ?? (openAll || i < OPEN_FIRST));

  const openGroups = field == null ? [] : ordered.filter((g, i) => isOpen(g.key, i));
  const reads = useQueries({
    queries: openGroups.map((g) => {
      const where: FilterSpec[] = [
        ...filters,
        g.key == null
          ? { field: field as string, op: "isnull", value: "1" }
          : { field: field as string, op: "eq", value: String(g.key) },
      ];
      const params = {
        page: 1,
        pageSize: limit[k(g.key)] ?? step,
        sort,
        search: search || undefined,
        filters: where,
        fields,
      };
      return {
        queryKey: crudKeys(d.name).list({ ...params, trashed: false }),
        queryFn: () => {
          const { wire, query } = buildListWire(d, params);
          return d.repository().findAll(query, wire);
        },
      };
    }),
  });

  const rowsOf = new Map(openGroups.map((g, i) => [k(g.key), reads[i]?.data]));
  const rows: Row[] = [];
  ordered.forEach((g, i) => {
    const open = isOpen(g.key, i);
    rows.push({
      __kind: "head",
      key: g.key,
      count: g.count,
      open,
      big: g.count > BIG_GROUP,
      id: `head:${k(g.key)}`,
    });
    if (!open) return;
    const page = rowsOf.get(k(g.key));
    const got = (page?.data ?? []) as Row[];
    rows.push(...got);
    const shown = got.length;
    if (page && shown < g.count)
      rows.push({ __kind: "more", key: g.key, shown, count: g.count, id: `more:${k(g.key)}` });
  });

  // The same rows by group, for a board's columns.
  const byGroup = ordered.map((g, i) => {
    const page = rowsOf.get(k(g.key));
    return {
      key: g.key,
      count: g.count,
      big: g.count > BIG_GROUP,
      open: isOpen(g.key, i),
      rows: (page?.data ?? []) as Row[],
      loading: isOpen(g.key, i) && !page,
    };
  });

  return {
    rows,
    byGroup,
    groups: ordered,
    total: groups.data?.total.count,
    truncated: groups.data?.truncated ?? false,
    isPending: groups.isPending,
    error: groups.error ?? reads.find((r) => r.error)?.error ?? null,
    loadingRows: reads.some((r) => r.isPending),
    toggle: (key: string | null) =>
      setToggled((t) => {
        const i = ordered.findIndex((g) => g.key === key);
        return { ...t, [k(key)]: !isOpen(key, i) };
      }),
    more: (key: string | null) =>
      setLimit((l) => ({ ...l, [k(key)]: (l[k(key)] ?? step) + step * 2 })),
  };
}
