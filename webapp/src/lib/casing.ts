// Single source of truth for snake_case ↔ camelCase KEY conversion. The wire
// speaks camelCase; the schema/UI speaks snake_case. Both the transport bridge
// (src/lib/api/client.ts) and the crud layer (wire.ts, useRelationOptions.ts)
// convert individual keys — they MUST agree, so the rules live here once.
//
// These convert a single key string only (not whole objects); the transport
// bridge wraps `camelToSnake` in its shallow object walker.

/** camelCase → snake_case. Handles the acronym boundary (`fooID` → `foo_id`,
 *  `aBCDef` → `a_bc_def`) so an all-caps segment doesn't collapse. */
export const camelToSnake = (k: string): string =>
  k
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();

/** snake_case → camelCase. */
export const snakeToCamel = (k: string): string =>
  k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
