import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { resourceLabels } from "@/crud/labels";
import type { SoftDeleteCrudService } from "@/generated/shared/crud/CrudService";
import { toApiError } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";
import { assertOnline } from "@/lib/offline/OfflineError";
import type { AnyResourceDescriptor } from "./types";
import { buildListWire, type ResourceListParams, readsNoRows } from "./wire";

export type { ResourceListParams } from "./wire";

/** The page of a list no row can meet (`readsNoRows`), answered without asking. */
const noRows = (params: ResourceListParams) =>
  Promise.resolve({
    data: [],
    total: 0,
    page: 1,
    limit: params.pageSize,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });

/** Resolve the generated CRUD service (carries batch ops) or fail clearly. */
function serviceOf(d: AnyResourceDescriptor) {
  const svc = d.service?.();
  if (!svc) throw new Error(t("actions.error.noBatch", { noun: resourceLabels(d).singular }));
  return svc;
}

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous per-resource service types
type AnySoftService = SoftDeleteCrudService<any, any, any, any, any>;

/**
 * Shared mutationFn wrapper: offline write guard + error normalization.
 *
 * Guard — the app is READ-ONLY offline (no outbox/optimistic queue — see
 * docs/plan/offline-capability/00-overview.md): every mutationFn below rejects
 * immediately with `OfflineError` when offline, surfacing through the same
 * red-notification paths as any ApiError. Requires
 * `mutations.networkMode: "always"` (queryClient.ts) — the v5 default would
 * silently PAUSE an offline mutation (infinite spinner) before the mutationFn
 * ever runs.
 *
 * Normalization — failures reject with `ApiError` (via `toApiError`) so
 * `mutateAsync` callers always see the normalized shape. This replaces the old
 * `onError: (err) => Promise.reject(toApiError(err))` per-hook pattern, which
 * stopped working in query-core ≥5.101 (callback errors are isolated with
 * `void Promise.reject(e)`) and emitted an unhandled rejection on every failed
 * mutation.
 */
const online =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    assertOnline();
    try {
      return await fn(...args);
    } catch (err) {
      throw toApiError(err);
    }
  };

/** True when the resource's service supports the soft-delete lifecycle (trash). */
export function isSoftDelete(d: AnyResourceDescriptor): boolean {
  const svc = d.service?.() as Partial<AnySoftService> | undefined;
  return typeof svc?.getDeleted === "function";
}

/** Resolve the soft-delete service (trash/restore ops) or fail clearly. */
function softServiceOf(d: AnyResourceDescriptor): AnySoftService {
  const svc = serviceOf(d) as unknown as AnySoftService;
  if (typeof svc.getDeleted !== "function") {
    throw new Error(t("actions.error.noTrash", { noun: resourceLabels(d).singular }));
  }
  return svc;
}

/** Generic per-resource query-key factory (hierarchical for invalidation). */
export function crudKeys(resource: string) {
  return {
    all: [resource] as const,
    list: (params: object) => [resource, "list", params] as const,
    detail: (id: string) => [resource, "detail", id] as const,
  };
}

/** GET a list (server-side pagination/sort/search/filter) via the repository
 *  port. The wire (bracket-syntax filters/sort, include & fields projection) is
 *  built by `buildListWire` so the format lives in one testable place.
 *
 *  A missing descriptor — a resource this build does not generate — is a query
 *  that never runs, as with `useResourceItem`, so a screen can ask for an
 *  optional resource without guarding the hook call. */
export function useResourceList(
  d: AnyResourceDescriptor | null | undefined,
  params: ResourceListParams,
  opts?: { trashed?: boolean },
) {
  const trashed = opts?.trashed ?? false;
  return useQuery({
    queryKey: crudKeys(d?.name ?? "").list({ ...params, trashed }),
    queryFn: () => {
      if (readsNoRows(params.filters)) return noRows(params);
      const desc = d as AnyResourceDescriptor;
      const { wire, query } = buildListWire(desc, params);
      // Trash view reads soft-deleted rows via the soft-delete service port.
      return trashed
        ? softServiceOf(desc).getDeleted(query, wire)
        : desc.repository().findAll(query, wire);
    },
    enabled: !!d,
    placeholderData: keepPreviousData,
  });
}

/**
 * Read one page of a list on demand, rather than subscribing to it.
 *
 * A list screen wants a query it can watch; an export wants the rows once, at
 * the moment someone presses the button, for whatever filters they settled on.
 * Same key, wire and port as `useResourceList`, so the two cannot disagree
 * about what a filter means and a page already in cache is served from it.
 */
export function useResourceListFetch(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useCallback(
    (params: ResourceListParams, opts?: { trashed?: boolean }) => {
      const trashed = opts?.trashed ?? false;
      return qc.fetchQuery({
        queryKey: crudKeys(d.name).list({ ...params, trashed }),
        queryFn: () => {
          if (readsNoRows(params.filters)) return noRows(params);
          const { wire, query } = buildListWire(d, params);
          return trashed
            ? softServiceOf(d).getDeleted(query, wire)
            : d.repository().findAll(query, wire);
        },
      });
    },
    [qc, d],
  );
}

/** GET a single record by id. */
/** One record by id. The descriptor is optional so a caller that does not yet
 *  know which resource it is on — the breadcrumb, above the page that does —
 *  can still hold the hook unconditionally; without one the query stays idle. */
export function useResourceItem(d: AnyResourceDescriptor | null | undefined, id?: string) {
  return useQuery({
    queryKey: crudKeys(d?.name ?? "").detail(id ?? ""),
    // Resolved inside the query rather than during render, so a null descriptor
    // is simply a query that never runs.
    queryFn: () => (d as AnyResourceDescriptor).repository().findById(id as string),
    enabled: !!d && !!id,
  });
}

export function useResourceCreate(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const repo = d.repository();
  return useMutation({
    mutationFn: online((body: unknown) => repo.create(body)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

export function useResourceUpdate(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const repo = d.repository();
  return useMutation({
    mutationFn: online(({ id, body }: { id: string; body: unknown }) => repo.update(id, body)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Partial single-record update (`PATCH {resource}/:id`) via the generated
 *  service — sends only the changed fields (unlike `update`'s PUT full-replace).
 *  Used by inline cell editing, where the body carries one field. */
export function useResourcePatch(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online(({ id, body }: { id: string; body: Record<string, unknown> }) =>
      // A service with no PATCH route that takes only the fields a PUT sends (`patchMethod`).
      d.patchMethod === "put"
        ? d.repository().update(id, body as never)
        : serviceOf(d).patch(id, body),
    ),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

export function useResourceDelete(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const repo = d.repository();
  return useMutation({
    mutationFn: online((id: string) => repo.delete(id)),
    // Everything about the resource is read again except the record just deleted: the page that shows it is about
    // to leave, and asking for it again only earns a 404 (the record page used to, before it moved to the list).
    onSuccess: (_data: unknown, id: string) => {
      const gone = crudKeys(d.name).detail(id);
      return qc.invalidateQueries({
        queryKey: crudKeys(d.name).all,
        predicate: (q) => !gone.every((part, i) => q.queryKey[i] === part),
      });
    },
  });
}

/** Batch soft-delete (selected rows) — one atomic `POST {resource}/delete/bulk`
 *  via the generated service (returns `{ soft_deleted }`). */
export function useResourceBatchDelete(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online((ids: string[]) => serviceOf(d).bulkDelete(ids)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Batch partial update (selected rows) — same patch applied to every id via the
 *  generated service's `PATCH {resource}/bulk` (shared-patch form). */
export function useResourceBatchPatch(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online(({ ids, patch }: { ids: string[]; patch: Record<string, unknown> }) =>
      serviceOf(d).bulkPatch({ ids, patch }),
    ),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

// ── Soft-delete lifecycle (trash) ────────────────────────────────────────────

/** Restore one soft-deleted record (`POST {resource}/:id/restore`). */
export function useResourceRestore(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online((id: string) => softServiceOf(d).restore(id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Permanently delete one record from trash (`DELETE {resource}/trash/:id`). */
export function useResourcePermanentDelete(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online((id: string) => softServiceOf(d).permanentDelete(id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Batch restore selected rows (`POST {resource}/restore/bulk`). */
export function useResourceBatchRestore(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online((ids: string[]) => softServiceOf(d).bulkRestore(ids)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Batch permanent-delete selected rows (`DELETE {resource}/trash/bulk`). */
export function useResourceBatchPermanentDelete(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online((ids: string[]) => softServiceOf(d).bulkPermanentDelete(ids)),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Restore every trashed record (`POST {resource}/restore/all`). */
export function useResourceRestoreAll(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online(() => softServiceOf(d).restoreAll()),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}

/** Permanently empty the trash (`DELETE {resource}/empty`). */
export function useResourceEmptyTrash(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: online(() => softServiceOf(d).emptyTrash()),
    onSuccess: () => qc.invalidateQueries({ queryKey: crudKeys(d.name).all }),
  });
}
