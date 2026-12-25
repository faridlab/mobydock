/**
 * Generic entity helpers used by generated entity files.
 *
 * @module shared/entity/helpers
 */

/** Shallow clone with optional field overrides. */
export function cloneEntity<T>(entity: T, overrides: Partial<T> = {}): T {
  return { ...entity, ...overrides };
}

/** Compare two entities by a key (usually the primary key). */
export function equalsBy<T>(a: T, b: T, key: keyof T): boolean {
  return a[key] === b[key];
}

/** Structural guard: a non-null object with a string-typed `key`. */
export function hasStringKey(value: unknown, key: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)[key] === 'string'
  );
}
