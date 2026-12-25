import { keepPreviousData, useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { toApiError } from "@/lib/api/client";
import { crudKeys } from "./hooks";
import { getResource } from "./registry";
import { buildListWire, type ResourceListParams } from "./wire";

type Row = Record<string, unknown>;

/** A foreign key on the rows, and the resource its ids belong to. */
export interface RefSpec {
  field: string;
  resource: string;
  /** What the lookup must bring back to print a label. */
  reads?: string[];
}

/** At most this many ids a list read left out are read one by one; past it they stay unresolved. */
export const READ_BY_ID_LIMIT = 25;

/**
 * The records a list read brought back, plus the ones it left out, read by id. A service whose list does not
 * filter by id answers with whatever page it likes (its newest records), so an id on screen can be missing from
 * the answer; each of those is read on its own, up to `READ_BY_ID_LIMIT`, in parallel. A read that fails leaves
 * that id unresolved, as a list read refused for the reader does. A list that refuses the id filter outright (400)
 * gets the same reads by id.
 */
export async function withMissingReadById(
  d: { repository: () => { findById: (id: string) => Promise<unknown> } },
  ids: readonly string[],
  listed: Row[],
): Promise<Row[]> {
  const found = new Set(listed.map((r) => String(r.id)));
  const missing = ids.filter((id) => !found.has(id)).slice(0, READ_BY_ID_LIMIT);
  if (missing.length === 0) return listed;
  const read = await Promise.all(
    missing.map((id) =>
      d
        .repository()
        .findById(id)
        .catch(() => null),
    ),
  );
  return [...listed, ...read.filter((r): r is Row => !!r && typeof r === "object")];
}

/** A list read the service refused for its query (a filter it does not allow), not for the reader. */
function refusesTheFilter(error: unknown): boolean {
  const direct =
    typeof error === "object" && error !== null
      ? (error as { status?: unknown }).status
      : undefined;
  return (typeof direct === "number" ? direct : toApiError(error).status) === 400;
}

/**
 * Resolve the ids a page of rows points at into the records behind them —
 * one `id[in]` read per referenced resource, for exactly the ids on screen.
 *
 * It exists for the lists whose endpoint does not hydrate a relation: rather
 * than show a uuid, or download a whole master to find twenty names, the page
 * asks for the twenty. The cost stays one request per resource however large
 * the table, and the reads share the list cache, so paging back is free. A
 * service that ignores the id filter still resolves: the ids its answer left
 * out are read one by one (`withMissingReadById`).
 *
 * Returns `field → (id → record)`.
 */
export function useRefLookups(specs: readonly RefSpec[], rows: readonly Row[]) {
  const byResource = useMemo(() => {
    const out = new Map<string, Set<string>>();
    const reads = new Map<string, Set<string>>();
    for (const s of specs) {
      const r = reads.get(s.resource) ?? new Set<string>();
      for (const f of s.reads ?? []) r.add(f);
      reads.set(s.resource, r);
      const ids = out.get(s.resource) ?? new Set<string>();
      for (const r of rows) {
        const v = r[s.field];
        if (typeof v === "string" && v) ids.add(v);
      }
      out.set(s.resource, ids);
    }
    return [...out.entries()]
      .filter(([, ids]) => ids.size > 0)
      .map(([resource, ids]) => ({
        resource,
        ids: [...ids].sort(),
        reads: [...(reads.get(resource) ?? [])].sort(),
      }));
  }, [specs, rows]);

  const results = useQueries({
    queries: byResource.map(({ resource, ids, reads }) => {
      const d = getResource(resource);
      const params: ResourceListParams = {
        page: 1,
        pageSize: ids.length,
        filters: [{ field: "id", op: "in", value: ids.join(",") }],
        fields: reads,
      };
      return {
        queryKey: crudKeys(resource).list({ ...params, trashed: false }),
        queryFn: async () => {
          if (!d) return { data: [] as Row[] };
          const { wire, query } = buildListWire(d, params);
          let listed: Row[];
          try {
            listed = ((await d.repository().findAll(query, wire)) as { data: Row[] }).data ?? [];
          } catch (error) {
            // A list that refuses the id filter itself (400) still has each record to read by id; a refusal
            // of the reader (403) leaves the ids unresolved.
            if (!refusesTheFilter(error)) throw error;
            listed = [];
          }
          return { data: await withMissingReadById(d, ids, listed) };
        },
        enabled: !!d,
        placeholderData: keepPreviousData,
        staleTime: 60_000,
      };
    }),
  });

  return useMemo(() => {
    const records = new Map<string, Map<string, Row>>();
    byResource.forEach(({ resource }, i) => {
      const m = new Map<string, Row>();
      for (const r of (results[i]?.data?.data ?? []) as Row[]) m.set(String(r.id), r);
      records.set(resource, m);
    });
    const out = new Map<string, Map<string, Row>>();
    for (const s of specs) out.set(s.field, records.get(s.resource) ?? new Map());
    return out;
  }, [byResource, results, specs]);
}
