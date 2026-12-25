import { useQuery } from "@tanstack/react-query";
import { httpRequest } from "@/generated/shared/http";
import { toApiError } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";
import type { AnyResourceDescriptor } from "./types";

/**
 * What a bulk edit would do, as the service works it out with nothing written
 * (`POST {resource}/bulk/preview`): the rows it would change with each value
 * before and after, the rows already holding the value, and the rows the write
 * would refuse with the service's own sentence. The same rules the edit
 * applies, so the dialog never promises a different outcome.
 */
export interface BulkPreview {
  willChange: { id: string; changes: { field: string; from: unknown; to: unknown }[] }[];
  unchanged: string[];
  refused: { id: string; code: string; message: string }[];
  total: number;
}

export type BulkPreviewRead =
  | { kind: "preview"; preview: BulkPreview }
  /** The service has no dry run for this resource (501): apply as before. */
  | { kind: "unavailable" }
  /** The resource takes no generic write at all (no route): nothing to apply. */
  | { kind: "closed" };

type Raw = Record<string, unknown>;

export function parseBulkPreview(body: unknown): BulkPreview {
  const d = ((body as Raw | null)?.data ?? body) as Raw;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Raw[]) : []);
  return {
    // The app's transport turns response keys to snake case; a direct read keeps them camel.
    willChange: list(d.willChange ?? d.will_change).map((r) => ({
      id: String(r.id),
      changes: list(r.changes).map((c) => ({ field: String(c.field), from: c.from, to: c.to })),
    })),
    unchanged: list(d.unchanged).map(String),
    refused: list(d.refused).map((r) => ({
      id: String(r.id),
      code: String(r.code ?? "refused"),
      message: String(r.message ?? ""),
    })),
    total: Number(d.total ?? 0) || 0,
  };
}

function previewUrl(d: AnyResourceDescriptor): string | null {
  const client = d.service?.() as unknown as { url?: (path: string) => string } | undefined;
  return typeof client?.url === "function" ? client.url("/bulk/preview") : null;
}

/**
 * The preview for setting `patch` on `ids`. A resource with no generic write
 * route reads as closed; a service without a dry run (501) as unavailable, and
 * the dialog then applies without one.
 */
export function useBulkPreview(
  d: AnyResourceDescriptor,
  ids: readonly string[],
  patch: Record<string, unknown> | null,
) {
  const url = previewUrl(d);
  return useQuery<BulkPreviewRead>({
    queryKey: ["bulk-preview", d.name, ids, patch],
    enabled: !!url && !!patch && ids.length > 0,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<BulkPreviewRead> => {
      try {
        const res = await httpRequest(url as string, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, patch }),
        });
        return { kind: "preview", preview: parseBulkPreview(await res.json()) };
      } catch (err) {
        const e = toApiError(err);
        // Every generic write surface carries the preview, so no route means the
        // resource takes no generic write: its records change through their own
        // actions. A route without a dry run answers 501.
        if (e.status === 404 || e.status === 405) return { kind: "closed" };
        if (e.status === 501) return { kind: "unavailable" };
        throw e;
      }
    },
  });
}

/** Why rows would be refused, each reason with its rows, the largest group first. */
export function refusalGroups(p: BulkPreview): { message: string; ids: string[] }[] {
  const by = new Map<string, string[]>();
  for (const r of p.refused) by.set(r.message, [...(by.get(r.message) ?? []), r.id]);
  return [...by.entries()]
    .map(([message, ids]) => ({ message, ids }))
    .sort((a, b) => b.ids.length - a.ids.length || a.message.localeCompare(b.message));
}

/** "Change 22, skip 2": the button names what pressing it does. */
export function applyLabel(p: BulkPreview | null, selected: number): string {
  if (!p) return t("actions.bulk.applyTo", { count: selected });
  const n = p.willChange.length;
  if (n === 0) return t("actions.bulk.nothing");
  const skip = p.refused.length;
  return skip
    ? t("actions.bulk.changeSkip", { count: n, skip })
    : t("actions.bulk.change", { count: n });
}
