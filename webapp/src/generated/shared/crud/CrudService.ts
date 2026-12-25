/**
 * Generic service ports (the contract an API client implements) + an injectable
 * singleton accessor factory.
 *
 * @module shared/crud/CrudService
 */

import type { PaginatedResponse } from '../types/pagination';

/**
 * What to group by and what to reduce, mirroring the endpoint's own grammar.
 *
 * Omit `groupBy` for a single total over the whole filtered set.
 */
export interface AggregateSpec {
  groupBy?: string;
  sum?: string[];
  avg?: string[];
  min?: string[];
  max?: string[];
  /** Cap on the number of groups. The reply says whether it bit. */
  groupLimit?: number;
}

/** One group, or the overall total, which has the same shape with a null key. */
export interface AggregateGroup {
  /**
   * The grouped value. Null is a real answer — rows whose column is null are
   * not the same as no rows — and is also what the overall total carries.
   */
  key: string | null;
  count: number;
  /**
   * Keyed by column name, valued as STRINGS.
   *
   * Postgres `numeric` carries more precision than a JSON double, and money
   * columns are exactly where that rounding would show, so the server declines
   * to narrow them on the way out. Convert at the point of display, where the
   * rounding is visible.
   */
  sum?: Record<string, string | null>;
  avg?: Record<string, string | null>;
  min?: Record<string, string | null>;
  max?: Record<string, string | null>;
}

export interface AggregateResult {
  groups: AggregateGroup[];
  total: AggregateGroup;
  /** True when `groupLimit` dropped groups, so a partial chart is never
   *  mistaken for a complete one. */
  truncated: boolean;
}

export interface CrudService<T, C, U, Q = unknown, F = unknown> {
  getById(id: string): Promise<T>;
  getAll(params?: Q, filters?: F): Promise<PaginatedResponse<T>>;
  create(input: C): Promise<T>;
  update(id: string, input: U): Promise<T>;
  patch(id: string, input: Partial<U>): Promise<T>;
  delete(id: string): Promise<void>;
  /** Create multiple entities in one request (POST /bulk). */
  bulkCreate(inputs: C[]): Promise<T[]>;
  /** Update if exists, else insert (POST /upsert). */
  upsert(input: C): Promise<T>;
  exists(id: string): Promise<boolean>;
  count(filters?: F): Promise<number>;
  /** Group and reduce server-side over the same rows `getAll` would return
   *  (GET /aggregate). One request answers a whole chart. */
  aggregate(spec?: AggregateSpec, filters?: F): Promise<AggregateResult>;
  /** Soft-delete many entities by id, atomically (POST /delete/bulk). */
  bulkDelete(ids: string[]): Promise<{ soft_deleted: number }>;
  /** Full-update many entities, atomically (PUT /bulk). */
  bulkUpdate(items: Array<{ id: string } & U>): Promise<BulkResult<T>>;
  /** Partial-update many entities, atomically (PATCH /bulk). Shared patch or per-id. */
  bulkPatch(
    body: { ids: string[]; patch: Partial<U> } | { items: Array<{ id: string; patch: Partial<U> }> },
  ): Promise<BulkResult<T>>;
}

/** Result envelope for batch operations that return affected entities. */
export interface BulkResult<T> {
  items: T[];
  total: number;
  failed: number;
  errors: string[];
}

export interface SoftDeleteCrudService<T, C, U, Q = unknown, F = unknown>
  extends CrudService<T, C, U, Q, F> {
  getDeleted(params?: Q, filters?: F): Promise<PaginatedResponse<T>>;
  getDeletedById(id: string): Promise<T>;
  restore(id: string): Promise<T>;
  permanentDelete(id: string): Promise<void>;
  emptyTrash(): Promise<{ deleted: number }>;
  countDeleted(): Promise<number>;
  /** Restore many soft-deleted entities by id, atomically (POST /restore/bulk). */
  bulkRestore(ids: string[]): Promise<BulkResult<T>>;
  /** Restore every soft-deleted entity (POST /restore/all). */
  restoreAll(): Promise<{ restored: number }>;
  /** Permanently delete many soft-deleted entities by id, atomically (DELETE /trash/bulk). */
  bulkPermanentDelete(ids: string[]): Promise<{ permanently_deleted: number }>;
}

/** Build a typed, injectable singleton accessor for a service implementation. */
export function makeServiceAccessor<S>(name: string): { get: () => S; set: (impl: S) => void } {
  let instance: S | null = null;
  return {
    set: (impl: S) => {
      instance = impl;
    },
    get: () => {
      if (!instance) {
        throw new Error(`${name}Service not initialized. Call set${name}Service() first.`);
      }
      return instance;
    },
  };
}
