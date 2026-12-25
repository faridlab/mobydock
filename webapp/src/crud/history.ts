import { useQueries, useQuery } from "@tanstack/react-query";
import { httpRequest } from "@/generated/shared/http";
import type { AnyResourceDescriptor } from "./types";

/**
 * A record's recorded changes: `GET {collection}/{id}/history`.
 *
 * The endpoint keeps three answers apart, and so does this, because folding
 * any two of them would read as "nothing ever happened to this record":
 *
 * - `entries` — the table is audited; the list may be empty, which then truly
 *   means untouched.
 * - `not_audited` — the table records nothing, so there is nothing to have missed.
 * - `unavailable` — the service serves no history at all (501), or the read failed.
 *
 * The generated client has no `history()` method yet, so the URL is taken from
 * the resource's own generated client and fetched through the same generated
 * transport every CRUD call uses (auth and tenant headers included). When the
 * generator emits the method, this becomes a one-line call like `aggregate`.
 */

export interface HistoryChange {
  field: string;
  from?: unknown;
  to?: unknown;
}

export interface HistoryEntry {
  at: string;
  /** insert | update | delete, or a verb the service named. */
  action: string;
  actor: string;
  changes: HistoryChange[];
  reason: string | null;
}

export type RecordHistory =
  | { kind: "entries"; entries: HistoryEntry[] }
  | { kind: "not_audited" }
  | { kind: "unavailable" };

type Raw = Record<string, unknown>;
const pick = (r: Raw, ...keys: string[]) => keys.map((k) => r[k]).find((v) => v !== undefined);

/** `{field: {from, to}}` → one change per field, in the order the diff names them. */
function changesOf(changed: unknown): HistoryChange[] {
  if (!changed || typeof changed !== "object") return [];
  return Object.entries(changed as Raw).map(([field, v]) => {
    const pair = v && typeof v === "object" ? (v as Raw) : { to: v };
    return { field, from: pair.from, to: pair.to };
  });
}

export function parseHistory(body: unknown): RecordHistory {
  const data = ((body as Raw | null)?.data ?? body) as Raw | null;
  if (data?.audited !== true) return { kind: "not_audited" };
  const rows = Array.isArray(data.entries) ? (data.entries as Raw[]) : [];
  return {
    kind: "entries",
    entries: rows.map((r) => ({
      at: String(pick(r, "occurred_at", "occurredAt") ?? ""),
      action: String(r.action ?? ""),
      actor: String(r.actor ?? ""),
      changes: changesOf(r.changed),
      reason: (r.reason as string | null | undefined) ?? null,
    })),
  };
}

/** The record's own URL, from its generated client. */
function historyUrl(d: AnyResourceDescriptor, id: string): string | null {
  const client = d.service?.() as unknown as { url?: (path: string) => string } | undefined;
  return typeof client?.url === "function"
    ? client.url(`/${encodeURIComponent(id)}/history?limit=50`)
    : null;
}

export function useRecordHistory(d: AnyResourceDescriptor | null | undefined, id: string | null) {
  return useQuery(historyQuery(d, id));
}

/**
 * The recorded changes of several records of one resource, read side by side —
 * for a screen that tells the story of a set (the items of one structure) as
 * one timeline. Each id is the same query `useRecordHistory` makes, so a
 * record's own history pane and the set share the cache.
 */
export function useRecordHistories(
  d: AnyResourceDescriptor | null | undefined,
  ids: readonly string[],
) {
  return useQueries({ queries: ids.map((id) => historyQuery(d, id)) });
}

function historyQuery(d: AnyResourceDescriptor | null | undefined, id: string | null) {
  return {
    // Under the resource's root, so the writes that invalidate the record's
    // lists refresh its history too.
    queryKey: [d?.name ?? "", "history", id],
    enabled: !!d && !!id,
    // History is read, not written, here; a minute old is fresh enough.
    staleTime: 60_000,
    queryFn: async (): Promise<RecordHistory> => {
      const url = d && id ? historyUrl(d, id) : null;
      if (!url) return { kind: "unavailable" };
      const res = await httpRequest(url, { method: "GET" });
      if (res.status === 501 || res.status === 404) return { kind: "unavailable" };
      if (!res.ok) throw new Error(`history read failed with status ${res.status}`);
      return parseHistory(await res.json());
    },
  };
}

/** One change to one field: its value before and after, who made it and when. */
export interface FieldChange {
  from: unknown;
  to: unknown;
  at: string;
  /** The user id the audit trail recorded, or `"system"`. */
  actor: string;
  /** update, or the verb the service named when a move made the change. */
  action: string;
  reason: string | null;
}

/** Bookkeeping the engine writes on every change; never a change a person made to a field. */
const BOOKKEEPING = new Set(["metadata", "updated_at", "created_at", "updated_by", "created_by"]);

/**
 * A record's changes grouped by the field they changed, newest first — what the
 * record screen shows beside each value. A create is not a change to a field, so
 * only updates and verbs count.
 */
export function changesByField(entries: readonly HistoryEntry[]): Record<string, FieldChange[]> {
  const out: Record<string, FieldChange[]> = {};
  const newest = [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  for (const e of newest) {
    if (e.action === "insert" || e.action === "delete") continue;
    for (const c of e.changes) {
      if (BOOKKEEPING.has(c.field)) continue;
      if (!out[c.field]) out[c.field] = [];
      out[c.field].push({
        from: c.from,
        to: c.to,
        at: e.at,
        actor: e.actor,
        action: e.action,
        reason: e.reason,
      });
    }
  }
  return out;
}
