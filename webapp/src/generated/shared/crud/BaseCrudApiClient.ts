/**
 * Generic REST CRUD API client. Concrete clients only declare `module` +
 * `collection`; all transport goes through the injectable `httpRequest`.
 *
 * @module shared/crud/BaseCrudApiClient
 */

import { httpRequest } from '../http';
import type { PaginatedResponse } from '../types/pagination';
import type {
  AggregateResult,
  AggregateSpec,
  BulkResult,
  CrudService,
  SoftDeleteCrudService,
} from './CrudService';

// An unset base means same origin, and so does an empty one: the deployed image
// sets VITE_API_BASE_URL to "" so every call stays relative (`/api/v1/...`).
// `??` keeps that empty string; `||` would replace it and double the prefix.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
const API_VERSION = 'v1';

export interface ApiResponseMeta {
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  // Keyset mode (after=/before=): the cursor envelope. Absent in offset
  // mode. count_mode 'none' means "not counted" — total 0 then does NOT
  // mean "no rows". has_more is authoritative over next_cursor's presence.
  next_cursor?: string;
  prev_cursor?: string;
  has_more?: boolean;
  count_mode?: 'exact' | 'estimate' | 'none';
}

/** Flat paginated API response: { success, data, meta }. */
export interface PaginatedApiResponse<T> {
  success: boolean;
  data: T[];
  meta: ApiResponseMeta;
  error?: string;
}

export class CrudApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CrudApiError';
  }
}

/**
 * Wire-format aliases. The TS API stays idiomatic camelCase (`sortBy`,
 * `sortOrder`), but the backend list endpoints parse snake_case query params
 * and treat any unrecognized key as a column filter. Sending `sortOrder` raw
 * would land in that filter map and produce `column "sortorder" does not exist`.
 */
const QUERY_KEY_ALIASES: Record<string, string> = {
  sortBy: 'sort_by',
  sortOrder: 'sort_order',
};

function buildQuery(params?: Record<string, unknown>): string {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) sp.append(QUERY_KEY_ALIASES[k] ?? k, String(v));
  }
  const q = sp.toString();
  return q ? `?${q}` : '';
}

async function handle<R>(res: Response): Promise<R> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      message?: string;
      code?: string;
      details?: Record<string, unknown>;
    };
    throw new CrudApiError(body.message || `HTTP error ${res.status}`, res.status, body.code, body.details);
  }
  return res.json() as Promise<R>;
}

/**
 * Single-entity endpoints wrap the row in a `{ success, data }` envelope — the
 * same shape as the list `{ success, data, meta }` minus pagination. Unwrap to
 * the bare entity so callers (detail/edit forms) bind real fields, not envelope
 * keys. Tolerates a already-bare entity for forward-compat.
 */
async function handleEntity<T>(res: Response): Promise<T> {
  const body = await handle<T | { success: boolean; data: T; error?: string }>(res);
  if (body && typeof body === 'object' && 'data' in body && 'success' in body) {
    const env = body as { success: boolean; data: T; error?: string };
    if (!env.success) throw new CrudApiError(env.error || 'Request failed', 500, 'REQUEST_FAILED');
    return env.data;
  }
  return body as T;
}

function toPaginated<T>(res: PaginatedApiResponse<T>): PaginatedResponse<T> {
  if (!res.success) throw new CrudApiError(res.error || 'Failed to fetch', 500, 'FETCH_FAILED');
  const { data, meta } = res;
  return {
    data,
    total: meta.total,
    page: meta.page,
    limit: meta.limit,
    totalPages: meta.total_pages,
    hasNext: meta.page < meta.total_pages,
    hasPrev: meta.page > 1,
    nextCursor: meta.next_cursor,
    prevCursor: meta.prev_cursor,
    hasMore: meta.has_more,
    countMode: meta.count_mode,
  };
}

export abstract class BaseCrudApiClient<T, C, U, Q = unknown, F = unknown>
  implements CrudService<T, C, U, Q, F>
{
  protected abstract readonly module: string;
  protected abstract readonly collection: string;

  protected basePath(): string {
    // The product module mounts at /api/v1 directly (empty `module`); backbone
    // modules mount under /api/v1/{module}, where {module} is the module's
    // schema name (sapiens, bucket, catalog, ...) — not its crate name.
    const seg = this.module ? `/${this.module}` : '';
    return `${API_BASE_URL}/api/${API_VERSION}${seg}/${this.collection}`;
  }
  protected url(path = ''): string {
    return `${this.basePath()}${path}`;
  }
  protected headers(): HeadersInit {
    return { 'Content-Type': 'application/json' };
  }

  async getById(id: string): Promise<T> {
    return handleEntity<T>(await httpRequest(this.url(`/${id}`), { method: 'GET', headers: this.headers() }));
  }

  async getAll(params?: Q, filters?: F): Promise<PaginatedResponse<T>> {
    const qs = buildQuery({ ...(params as Record<string, unknown>), ...(filters as Record<string, unknown>) });
    return toPaginated(
      await handle<PaginatedApiResponse<T>>(
        await httpRequest(this.url(qs), { method: 'GET', headers: this.headers() }),
      ),
    );
  }

  async create(input: C): Promise<T> {
    return handleEntity<T>(
      await httpRequest(this.url(''), { method: 'POST', headers: this.headers(), body: JSON.stringify(input) }),
    );
  }

  async update(id: string, input: U): Promise<T> {
    return handleEntity<T>(
      await httpRequest(this.url(`/${id}`), { method: 'PUT', headers: this.headers(), body: JSON.stringify(input) }),
    );
  }

  async patch(id: string, input: Partial<U>): Promise<T> {
    return handleEntity<T>(
      await httpRequest(this.url(`/${id}`), { method: 'PATCH', headers: this.headers(), body: JSON.stringify(input) }),
    );
  }

  async delete(id: string): Promise<void> {
    const res = await httpRequest(this.url(`/${id}`), { method: 'DELETE', headers: this.headers() });
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      throw new CrudApiError(b.message || `HTTP error ${res.status}`, res.status, b.code);
    }
  }

  async exists(id: string): Promise<boolean> {
    try {
      const res = await httpRequest(this.url(`/${id}`), { method: 'HEAD', headers: this.headers() });
      return res.ok;
    } catch {
      return false;
    }
  }

  async count(filters?: F): Promise<number> {
    // `handleEntity`, not `handle`: the endpoint answers `{ success, data }`
    // and only `handleEntity` unwraps it. Read raw, `res.count` is undefined —
    // which is not an error anywhere, just a number that silently is not one.
    const res = await handleEntity<{ count: number }>(
      await httpRequest(this.url('/count' + buildQuery(filters as Record<string, unknown>)), {
        method: 'GET',
        headers: this.headers(),
      }),
    );
    return res.count;
  }

  async aggregate(spec: AggregateSpec = {}, filters?: F): Promise<AggregateResult> {
    // The aggregate's own grammar rides alongside the ordinary filters. They
    // cannot collide: the endpoint strips these six keys before the remainder
    // is read as column predicates.
    const query: Record<string, unknown> = { ...(filters as Record<string, unknown>) };
    if (spec.groupBy) query.group_by = spec.groupBy;
    if (spec.sum?.length) query.sum = spec.sum.join(',');
    if (spec.avg?.length) query.avg = spec.avg.join(',');
    if (spec.min?.length) query.min = spec.min.join(',');
    if (spec.max?.length) query.max = spec.max.join(',');
    if (spec.groupLimit) query.group_limit = String(spec.groupLimit);

    // `handleEntity`, not `handle`: the endpoint answers in the standard
    // `{ success, data }` envelope, and only `handleEntity` unwraps it. Reading
    // the raw body would leave every field undefined and render an empty chart
    // with no error anywhere.
    const res = await handleEntity<AggregateResult>(
      await httpRequest(this.url('/aggregate' + buildQuery(query)), {
        method: 'GET',
        headers: this.headers(),
      }),
    );
    // Defaulted rather than trusted: a caller drawing a chart should get an
    // empty one, not a crash, if the envelope ever arrives short.
    return {
      groups: res.groups ?? [],
      total: res.total ?? { key: null, count: 0 },
      truncated: res.truncated ?? false,
    };
  }

  async bulkCreate(inputs: C[]): Promise<T[]> {
    return handle<T[]>(
      await httpRequest(this.url('/bulk'), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(inputs),
      }),
    );
  }

  async upsert(input: C): Promise<T> {
    return handleEntity<T>(
      await httpRequest(this.url('/upsert'), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(input),
      }),
    );
  }

  async bulkDelete(ids: string[]): Promise<{ soft_deleted: number }> {
    return handle<{ soft_deleted: number }>(
      await httpRequest(this.url('/delete/bulk'), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ ids }),
      }),
    );
  }

  async bulkUpdate(items: Array<{ id: string } & U>): Promise<BulkResult<T>> {
    return handle<BulkResult<T>>(
      await httpRequest(this.url('/bulk'), {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify(items),
      }),
    );
  }

  async bulkPatch(
    body: { ids: string[]; patch: Partial<U> } | { items: Array<{ id: string; patch: Partial<U> }> },
  ): Promise<BulkResult<T>> {
    return handle<BulkResult<T>>(
      await httpRequest(this.url('/bulk'), {
        method: 'PATCH',
        headers: this.headers(),
        body: JSON.stringify(body),
      }),
    );
  }
}

export abstract class SoftDeleteCrudApiClient<T, C, U, Q = unknown, F = unknown>
  extends BaseCrudApiClient<T, C, U, Q, F>
  implements SoftDeleteCrudService<T, C, U, Q, F>
{
  async getDeleted(params?: Q, filters?: F): Promise<PaginatedResponse<T>> {
    const qs = buildQuery({ ...(params as Record<string, unknown>), ...(filters as Record<string, unknown>) });
    return toPaginated(
      await handle<PaginatedApiResponse<T>>(
        await httpRequest(this.url('/trash' + qs), { method: 'GET', headers: this.headers() }),
      ),
    );
  }

  async getDeletedById(id: string): Promise<T> {
    return handleEntity<T>(await httpRequest(this.url(`/trash/${id}`), { method: 'GET', headers: this.headers() }));
  }

  async restore(id: string): Promise<T> {
    return handleEntity<T>(await httpRequest(this.url(`/${id}/restore`), { method: 'POST', headers: this.headers() }));
  }

  async permanentDelete(id: string): Promise<void> {
    const res = await httpRequest(this.url(`/trash/${id}`), { method: 'DELETE', headers: this.headers() });
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      throw new CrudApiError(b.message || `HTTP error ${res.status}`, res.status, b.code);
    }
  }

  async emptyTrash(): Promise<{ deleted: number }> {
    return handle<{ deleted: number }>(
      await httpRequest(this.url('/empty'), { method: 'DELETE', headers: this.headers() }),
    );
  }

  async countDeleted(): Promise<number> {
    const res = await handleEntity<{ count: number }>(
      await httpRequest(this.url('/trash/count'), { method: 'GET', headers: this.headers() }),
    );
    return res.count;
  }

  async bulkRestore(ids: string[]): Promise<BulkResult<T>> {
    return handle<BulkResult<T>>(
      await httpRequest(this.url('/restore/bulk'), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ ids }),
      }),
    );
  }

  async restoreAll(): Promise<{ restored: number }> {
    return handle<{ restored: number }>(
      await httpRequest(this.url('/restore/all'), { method: 'POST', headers: this.headers() }),
    );
  }

  async bulkPermanentDelete(ids: string[]): Promise<{ permanently_deleted: number }> {
    return handle<{ permanently_deleted: number }>(
      await httpRequest(this.url('/trash/bulk'), {
        method: 'DELETE',
        headers: this.headers(),
        body: JSON.stringify({ ids }),
      }),
    );
  }
}
