import { afterEach, describe, expect, it } from "vitest";
import { callerHolds, setCallerGrants } from "@/auth/callerGrants";
import { buildColumns } from "@/crud/columns";
import { editableFieldsOf } from "@/crud/editability";
import { deriveFields } from "@/crud/introspect";
import { buildSections } from "@/crud/sections";
import type { AnyResourceDescriptor } from "@/crud/types";
import { planFields } from "@/data/live";
import { worker } from "@/test/fixtures";

/**
 * GUARD for field permissions (the generated `<entity>FieldPermissions` map the schema emits for fields a
 * permission gates: a worker's salary and birth date → `worker:read_confidential`). The service redacts each
 * gated field to null for a caller without the permission and refuses a write naming one, so the webapp
 * must never OFFER it: no list column (not even behind "Manage columns"), no form input (create, edit or
 * record sheet), no inline or bulk edit, no list-plan slot. A holder sees the field everywhere they
 * otherwise would.
 *
 * For every gated resource this asserts both sides, absent for a caller without the permission and present
 * for one holding it, plus the wildcard spellings `callerHolds` must honor (mirroring the framework's
 * grants::check_held).
 */

const WITHOUT = { roles: [] as string[], permissions: new Set<string>([]) };
const HOLDER = { roles: [], permissions: new Set(["worker:read_confidential"]) };

/** Column ids a table would render: TanStack's `id`, or the accessorKey's. */
function columnIds(d: AnyResourceDescriptor): Set<string> {
  const cols = buildColumns(d, {}) as unknown as { id?: string; accessorKey?: string }[];
  return new Set(
    cols.map((c) => c.id ?? c.accessorKey).filter((v): v is string => v !== undefined),
  );
}

/** Every field the form draws for a grouped resource: the grid's rows, what a molecule may claim
 *  (`metas`), and the slots `bind` hands it. Null for a resource with no field groups. */
function sectionFields(d: AnyResourceDescriptor): Set<string> | null {
  const all = deriveFields(d.schema.entity ?? d.schema.update);
  const sections = buildSections(d, all, all);
  if (!sections) return null;
  const out = new Set<string>();
  for (const g of sections.groups) {
    for (const m of g.metas) out.add(m.name);
    for (const row of g.rows) for (const m of row.metas) out.add(m.name);
    for (const field of Object.values(g.bind)) out.add(field);
  }
  return out;
}

/** The gated resources, with their gated field names (snake_case, as built). */
const gated = [worker].map((d) => ({ d, fields: Object.keys(d.fieldPermissions ?? {}) }));

afterEach(() => {
  setCallerGrants(null);
});

describe("callerHolds wildcard semantics", () => {
  it("honors the spellings the framework's grants reader accepts", () => {
    setCallerGrants({ roles: [], permissions: new Set(["worker:read_confidential"]) });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    setCallerGrants({ roles: [], permissions: new Set(["worker:*"]) });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    expect(callerHolds("payroll:read_confidential")).toBe(false);
    setCallerGrants({ roles: [], permissions: new Set(["*:*"]) });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    setCallerGrants({ roles: [], permissions: new Set(["*"]) });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    setCallerGrants({ roles: [], permissions: new Set(["*:read_confidential"]) });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    // No session, or a grant for something else entirely: nothing is held.
    setCallerGrants(null);
    expect(callerHolds("worker:read_confidential")).toBe(false);
    setCallerGrants({ roles: [], permissions: new Set(["worker:read"]) });
    expect(callerHolds("worker:read_confidential")).toBe(false);
  });

  it("mirrors can()'s legacy rule: a session with roles but NO permission list stays permissive", () => {
    setCallerGrants({ roles: ["admin"] });
    expect(callerHolds("worker:read_confidential")).toBe(true);
    // No role either: nothing is held.
    setCallerGrants({ roles: [] });
    expect(callerHolds("worker:read_confidential")).toBe(false);
  });

  it("denies a role-holder whose permission list is present but empty", () => {
    setCallerGrants({ roles: ["admin"], permissions: new Set<string>([]) });
    expect(callerHolds("worker:read_confidential")).toBe(false);
  });

  it("holds exactly the listed permissions, a raw backend spelling among them", () => {
    setCallerGrants({
      roles: ["staff"],
      permissions: new Set(["worker:read", "commerce.orders.ship"]),
    });
    expect(callerHolds("worker:read")).toBe(true);
    expect(callerHolds("commerce.orders.ship")).toBe(true);
    expect(callerHolds("worker:update")).toBe(false);
  });
});

describe("field permissions on generic surfaces", () => {
  it.each(gated.map((g) => [g.d.name, g.d, g.fields] as const))(
    "%s: gated fields are real, and hidden from a caller without the permission",
    (_name, d, fields) => {
      // The map's keys are normalized from the generated camelCase response keys; a key that names no field
      // means the normalization drifted.
      const real = new Set(deriveFields(d.schema.entity ?? d.schema.update).map((f) => f.name));
      const phantom = fields.filter((f) => !real.has(f));
      expect(phantom, `fieldPermissions names no such field(s): ${phantom.join(", ")}`).toEqual([]);

      setCallerGrants(WITHOUT);
      const cols = columnIds(d);
      for (const f of fields) {
        expect(cols.has(f), `list column "${f}" offered without the permission`).toBe(false);
      }
      // The ungated fields are still there: the guard must not pass by hiding everything.
      expect(cols.has("name")).toBe(true);
      const sections = sectionFields(d);
      if (sections) {
        for (const f of fields) {
          expect(sections.has(f), `form field "${f}" offered without the permission`).toBe(false);
        }
      }
      const editable = editableFieldsOf(d);
      for (const f of fields) {
        expect(editable.has(f), `"${f}" inline/bulk-editable without the permission`).toBe(false);
      }
      const plan = planFields(d);
      for (const f of fields) {
        expect(
          plan.cells.includes(f) || plan.titles.includes(f) || plan.sub === f || plan.status === f,
          `list plan shows "${f}" without the permission`,
        ).toBe(false);
      }
    },
  );

  it.each(gated.map((g) => [g.d.name, g.d, g.fields] as const))(
    "%s: a holder sees exactly what an ungated resource shows",
    (_name, d, fields) => {
      setCallerGrants(HOLDER);
      const ungated = { ...d, fieldPermissions: undefined };
      expect(columnIds(d)).toEqual(columnIds(ungated));
      // And what the holder is shown includes the gated fields: the other side of the guard.
      for (const f of fields) expect(columnIds(d).has(f), `holder lacks column "${f}"`).toBe(true);
      expect(editableFieldsOf(d)).toEqual(editableFieldsOf(ungated));
      expect(sectionFields(d)).toEqual(sectionFields(ungated));
      const plan = planFields(d);
      const plain = planFields(ungated);
      expect(plan.cells).toEqual(plain.cells);
      expect(plan.titles).toEqual(plain.titles);
      expect(plan.sub).toEqual(plain.sub);
      expect(plan.status).toEqual(plain.status);
    },
  );
});
