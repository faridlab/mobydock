/**
 * Generic repository port + result envelopes.
 *
 * @module shared/crud/CrudRepository
 */

import type { AggregateResult, AggregateSpec } from './CrudService';
import type { PaginatedResponse } from '../types/pagination';

export interface DeleteResult {
  success: boolean;
  id: string;
}

export interface BatchResult {
  success: boolean;
  count: number;
  ids: string[];
  errors?: Array<{ id: string; error: string }>;
}

export interface CrudRepository<T, C, U, Q = unknown, F = unknown> {
  findById(id: string): Promise<T | null>;
  findByIdOrThrow(id: string): Promise<T>;
  findAll(params?: Q, filters?: F): Promise<PaginatedResponse<T>>;
  create(input: C): Promise<T>;
  update(id: string, input: U): Promise<T>;
  delete(id: string): Promise<DeleteResult>;
  exists(id: string): Promise<boolean>;
  count(filters?: F): Promise<number>;
  aggregate(spec?: AggregateSpec, filters?: F): Promise<AggregateResult>;
  bulkCreate(inputs: C[]): Promise<T[]>;
  upsert(input: C): Promise<T>;
  createMany(inputs: C[]): Promise<BatchResult>;
  deleteMany(ids: string[]): Promise<BatchResult>;
}
