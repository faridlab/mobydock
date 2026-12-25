/**
 * Generic use-case factories. An entity's use cases are a single call:
 *   const x = makeCrudUseCases('ACCOUNT', getAccountService);
 *
 * @module shared/crud/crudUseCases
 */

import type { PaginatedResponse } from '../types/pagination';
import type { BulkResult, CrudService, SoftDeleteCrudService } from './CrudService';

export interface UseCaseContext {
  userId?: string;
  permissions?: string[];
  correlationId?: string;
}

export interface UseCaseResult<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Unknown error');
const ok = <T>(data: T): UseCaseResult<T> => ({ success: true, data });
const fail = (code: string, message: string): UseCaseResult<never> => ({
  success: false,
  error: { code, message },
});

export function makeCrudUseCases<T, C, U, Q, F>(
  label: string,
  getService: () => CrudService<T, C, U, Q, F>,
) {
  return {
    create: async (input: C, _ctx?: UseCaseContext): Promise<UseCaseResult<T>> => {
      try {
        return ok(await getService().create(input));
      } catch (e) {
        return fail(`CREATE_${label}_FAILED`, msg(e));
      }
    },
    update: async (id: string, input: U, _ctx?: UseCaseContext): Promise<UseCaseResult<T>> => {
      try {
        const existing = await getService()
          .getById(id)
          .catch(() => null);
        if (!existing) return fail(`${label}_NOT_FOUND`, `${label} ${id} not found`);
        return ok(await getService().update(id, input));
      } catch (e) {
        return fail(`UPDATE_${label}_FAILED`, msg(e));
      }
    },
    patch: async (id: string, input: Partial<U>, _ctx?: UseCaseContext): Promise<UseCaseResult<T>> => {
      try {
        return ok(await getService().patch(id, input));
      } catch (e) {
        return fail(`PATCH_${label}_FAILED`, msg(e));
      }
    },
    remove: async (id: string, _ctx?: UseCaseContext): Promise<UseCaseResult<void>> => {
      try {
        await getService().delete(id);
        return { success: true };
      } catch (e) {
        return fail(`DELETE_${label}_FAILED`, msg(e));
      }
    },
    getById: async (id: string, _ctx?: UseCaseContext): Promise<UseCaseResult<T>> => {
      try {
        return ok(await getService().getById(id));
      } catch (e) {
        return fail(`GET_${label}_FAILED`, msg(e));
      }
    },
    list: async (params?: Q, filters?: F, _ctx?: UseCaseContext): Promise<UseCaseResult<PaginatedResponse<T>>> => {
      try {
        return ok(await getService().getAll(params, filters));
      } catch (e) {
        return fail(`LIST_${label}_FAILED`, msg(e));
      }
    },
    bulkCreate: async (inputs: C[], _ctx?: UseCaseContext): Promise<UseCaseResult<T[]>> => {
      try {
        return ok(await getService().bulkCreate(inputs));
      } catch (e) {
        return fail(`BULK_CREATE_${label}_FAILED`, msg(e));
      }
    },
    upsert: async (input: C, _ctx?: UseCaseContext): Promise<UseCaseResult<T>> => {
      try {
        return ok(await getService().upsert(input));
      } catch (e) {
        return fail(`UPSERT_${label}_FAILED`, msg(e));
      }
    },
    bulkDelete: async (ids: string[], _ctx?: UseCaseContext): Promise<UseCaseResult<{ soft_deleted: number }>> => {
      try {
        return ok(await getService().bulkDelete(ids));
      } catch (e) {
        return fail(`BULK_DELETE_${label}_FAILED`, msg(e));
      }
    },
    bulkUpdate: async (
      items: Array<{ id: string } & U>,
      _ctx?: UseCaseContext,
    ): Promise<UseCaseResult<BulkResult<T>>> => {
      try {
        return ok(await getService().bulkUpdate(items));
      } catch (e) {
        return fail(`BULK_UPDATE_${label}_FAILED`, msg(e));
      }
    },
    bulkPatch: async (
      body: { ids: string[]; patch: Partial<U> } | { items: Array<{ id: string; patch: Partial<U> }> },
      _ctx?: UseCaseContext,
    ): Promise<UseCaseResult<BulkResult<T>>> => {
      try {
        return ok(await getService().bulkPatch(body));
      } catch (e) {
        return fail(`BULK_PATCH_${label}_FAILED`, msg(e));
      }
    },
  };
}

export function makeSoftDeleteUseCases<T, C, U, Q, F>(
  label: string,
  getService: () => SoftDeleteCrudService<T, C, U, Q, F>,
) {
  return {
    listDeleted: async (params?: Q, filters?: F): Promise<UseCaseResult<PaginatedResponse<T>>> => {
      try {
        return ok(await getService().getDeleted(params, filters));
      } catch (e) {
        return fail(`LIST_DELETED_${label}_FAILED`, msg(e));
      }
    },
    restore: async (id: string): Promise<UseCaseResult<T>> => {
      try {
        return ok(await getService().restore(id));
      } catch (e) {
        return fail(`RESTORE_${label}_FAILED`, msg(e));
      }
    },
    emptyTrash: async (): Promise<UseCaseResult<{ deleted: number }>> => {
      try {
        return ok(await getService().emptyTrash());
      } catch (e) {
        return fail(`EMPTY_TRASH_${label}_FAILED`, msg(e));
      }
    },
    permanentDelete: async (id: string): Promise<UseCaseResult<void>> => {
      try {
        await getService().permanentDelete(id);
        return { success: true };
      } catch (e) {
        return fail(`PERMANENT_DELETE_${label}_FAILED`, msg(e));
      }
    },
    bulkRestore: async (ids: string[]): Promise<UseCaseResult<BulkResult<T>>> => {
      try {
        return ok(await getService().bulkRestore(ids));
      } catch (e) {
        return fail(`BULK_RESTORE_${label}_FAILED`, msg(e));
      }
    },
    restoreAll: async (): Promise<UseCaseResult<{ restored: number }>> => {
      try {
        return ok(await getService().restoreAll());
      } catch (e) {
        return fail(`RESTORE_ALL_${label}_FAILED`, msg(e));
      }
    },
    bulkPermanentDelete: async (ids: string[]): Promise<UseCaseResult<{ permanently_deleted: number }>> => {
      try {
        return ok(await getService().bulkPermanentDelete(ids));
      } catch (e) {
        return fail(`BULK_PERMANENT_DELETE_${label}_FAILED`, msg(e));
      }
    },
  };
}
