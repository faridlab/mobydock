/**
 * Generic repository implementation that delegates to a CRUD service (the API
 * client). Concrete repos only pass the service + primary-key field.
 *
 * @module shared/crud/BaseRepositoryImpl
 */

import { CrudApiError } from './BaseCrudApiClient';
import type { BatchResult, CrudRepository, DeleteResult } from './CrudRepository';
import type { AggregateSpec, CrudService } from './CrudService';

export abstract class BaseRepositoryImpl<T, C, U, Q = unknown, F = unknown>
  implements CrudRepository<T, C, U, Q, F>
{
  protected readonly service: CrudService<T, C, U, Q, F>;
  protected readonly pk: keyof T;

  constructor(service: CrudService<T, C, U, Q, F>, pk: keyof T) {
    this.service = service;
    this.pk = pk;
  }

  async findById(id: string): Promise<T | null> {
    try {
      return await this.service.getById(id);
    } catch (e) {
      if (e instanceof CrudApiError && e.status === 404) return null;
      throw e;
    }
  }

  async findByIdOrThrow(id: string): Promise<T> {
    const result = await this.findById(id);
    if (!result) throw new CrudApiError(`Not found: ${id}`, 404, 'NOT_FOUND');
    return result;
  }

  findAll(params?: Q, filters?: F) {
    return this.service.getAll(params, filters);
  }
  create(input: C) {
    return this.service.create(input);
  }
  update(id: string, input: U) {
    return this.service.update(id, input);
  }
  exists(id: string) {
    return this.service.exists(id);
  }
  count(filters?: F) {
    return this.service.count(filters);
  }
  aggregate(spec?: AggregateSpec, filters?: F) {
    return this.service.aggregate(spec, filters);
  }

  async delete(id: string): Promise<DeleteResult> {
    await this.service.delete(id);
    return { success: true, id };
  }

  bulkCreate(inputs: C[]): Promise<T[]> {
    return this.service.bulkCreate(inputs);
  }

  upsert(input: C): Promise<T> {
    return this.service.upsert(input);
  }

  async createMany(inputs: C[]): Promise<BatchResult> {
    const created = await this.service.bulkCreate(inputs);
    return { success: true, count: created.length, ids: created.map((e) => String(e[this.pk])) };
  }

  async deleteMany(ids: string[]): Promise<BatchResult> {
    await Promise.all(ids.map((id) => this.service.delete(id)));
    return { success: true, count: ids.length, ids };
  }
}
