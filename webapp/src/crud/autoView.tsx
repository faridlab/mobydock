import { columnHeader } from "./fieldLabels";
import { columnFields, deriveFields } from "./introspect";
import type { RecordRef, RecordView } from "./RecordSurface";
import { resolveRelation } from "./relations";
import type { AnyResourceDescriptor } from "./types";

type Row = Record<string, unknown>;

const PERSON_FIELD = "employee_id";
const fullName = (r: Row) => [r.first_name, r.last_name].filter(Boolean).join(" ");

/**
 * A reading of any table that has no curated view of its own: the person a row
 * belongs to by name rather than by id, and every other reference by the label
 * of what it points at. States and other enums read through the engine's own
 * cells, as a dot and a word or a plain word.
 *
 * Its columns are the resource's list columns first, then the schema's other
 * default columns; `hidden` names the ones that start hidden — everything the
 * resource did not put in its list — so they stay one click away in "Manage
 * columns" instead of crowding the first reading.
 */
export function autoView(d: AnyResourceDescriptor): { view: RecordView; hidden: string[] } {
  const metas = deriveFields(d.schema.entity ?? d.schema.update);
  const byName = new Map(metas.map((m) => [m.name, m]));
  const listed = (d.listFields ?? []).filter((n) => byName.has(n));
  const rest = columnFields(metas)
    .map((m) => m.name)
    .filter((n) => !listed.includes(n));
  const names = [...listed, ...rest];
  const person = byName.has(PERSON_FIELD) ? PERSON_FIELD : undefined;

  const refs: RecordRef[] = [];
  const fields: string[] = [];
  for (const name of names) {
    if (name === person) continue;
    const meta = byName.get(name);
    if (!meta) continue;
    if (meta.kind === "relation" || meta.kind === "uuid") {
      const rel = resolveRelation(d, meta);
      if (!rel) continue; // an id nothing resolves reads as noise, not as a column
      const isPerson = rel.resource === "employee";
      refs.push({
        field: name,
        resource: rel.resource,
        reads: isPerson ? ["first_name", "last_name", "employee_number"] : [rel.labelField],
        header: columnHeader(d, name),
        label: (r) => (isPerson ? fullName(r) : String(r[rel.labelField] ?? "")) || "—",
        sub: isPerson ? (r) => String(r.employee_number ?? "") : undefined,
      });
      fields.push(name);
      continue;
    }
    fields.push(name);
  }

  const shown = new Set(listed.length ? listed : names.slice(0, 6));
  const hidden = fields
    .filter((f) => !shown.has(f))
    .map((f) => (refs.some((r) => r.field === f) ? `__ref_${f}` : f));
  return {
    view: { ...(person ? { person: { field: person } } : {}), refs, fields },
    hidden,
  };
}
