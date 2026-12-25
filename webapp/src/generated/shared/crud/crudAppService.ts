/**
 * Generic application-service factory: a thin, DTO-free orchestration surface
 * over a CRUD service. Entities get one: `makeCrudAppService(getXService)`.
 *
 * @module shared/crud/crudAppService
 */

import type { PaginatedResponse } from '../types/pagination';
import type { BulkResult, CrudService } from './CrudService';

export function makeCrudAppService<T, C, U, Q, F>(getService: () => CrudService<T, C, U, Q, F>) {
  return {
    get: (id: string): Promise<T> => getService().getById(id),
    list: (params?: Q, filters?: F): Promise<PaginatedResponse<T>> => getService().getAll(params, filters),
    create: (input: C): Promise<T> => getService().create(input),
    update: (id: string, input: U): Promise<T> => getService().update(id, input),
    patch: (id: string, input: Partial<U>): Promise<T> => getService().patch(id, input),
    remove: (id: string): Promise<void> => getService().delete(id),
    bulkCreate: (inputs: C[]): Promise<T[]> => getService().bulkCreate(inputs),
    upsert: (input: C): Promise<T> => getService().upsert(input),
    bulkDelete: (ids: string[]): Promise<{ soft_deleted: number }> => getService().bulkDelete(ids),
    bulkUpdate: (items: Array<{ id: string } & U>): Promise<BulkResult<T>> => getService().bulkUpdate(items),
    bulkPatch: (
      body: { ids: string[]; patch: Partial<U> } | { items: Array<{ id: string; patch: Partial<U> }> },
    ): Promise<BulkResult<T>> => getService().bulkPatch(body),
  };
}
