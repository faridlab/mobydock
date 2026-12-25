/**
 * The aggregate endpoint, as the overview blocks use it.
 *
 * `GET /{collection}/aggregate` groups and reduces the same rows the list
 * endpoint would return, applying the same filter grammar (`docs/search.md` §1).
 * One request answers what used to take one request per bar.
 *
 * This file was a hand-written shim while the client generator emitted no
 * `aggregate()`. It does now — `BaseCrudApiClient.aggregate(spec, filters)`,
 * beside `count()` — so what is left here is only the part that was always the
 * webapp's own: reaching the method through a resource descriptor, and turning a
 * `FilterSpec[]` into the filter shape the client expects.
 *
 * THE RESPONSE IS NOT WHAT A JS CALLER WOULD EXPECT, ON PURPOSE
 *
 * Reductions come back as STRINGS. Postgres `numeric` carries more precision
 * than a JSON double, and money columns are exactly where that rounding would
 * show, so the server refuses to narrow them on the way out. They are kept as
 * strings the whole way; `toDisplayNumber` does the rounding once, at the point
 * something is drawn, where it is visible.
 */

import type {
  AggregateGroup,
  AggregateResult,
  AggregateSpec,
} from "@/generated/shared/crud/CrudService";
import type { AnyResourceDescriptor, FilterSpec } from "./types";
import { filtersToWire } from "./wire";

export type { AggregateGroup, AggregateResult, AggregateSpec };

/**
 * Read one aggregate for a resource.
 *
 * Filters go through `filtersToWire`, the same serializer the list query uses,
 * so a block counts exactly the rows its drill-through link opens — which is the
 * whole reason the endpoint reuses the list's filter grammar.
 */
export async function fetchAggregate(
  d: AnyResourceDescriptor,
  filters: readonly FilterSpec[],
  spec: AggregateSpec,
): Promise<AggregateResult> {
  const service = d.service?.();
  if (!service) throw new Error(`${d.name} has no API client to aggregate through`);
  return service.aggregate(spec, filtersToWire([...filters]));
}

/**
 * A reduction as a number, for display only.
 *
 * The string is the truth; this is the rounding, done once and visibly, at the
 * point something is drawn. Null and unparseable both come back as null so a
 * caller renders a dash rather than `NaN`.
 */
export function toDisplayNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
