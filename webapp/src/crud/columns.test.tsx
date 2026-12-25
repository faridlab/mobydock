import { MantineProvider } from "@mantine/core";
import { render as rtl } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { type BuildColumnsOptions, buildColumns, defaultCell, virtualFormats } from "./columns";
import type { AnyResourceDescriptor, FieldMeta } from "./types";

const render = (ui: ReactNode) => rtl(<MantineProvider>{ui}</MantineProvider>);

// A FK (`*_id` uuid) only renders as a column when curated into listFields, so
// these fixtures exercise both the adjacent-placement and trailing-fallback paths.
const entity = z.object({
  id: z.string().uuid(),
  name: z.string(),
  provider_id: z.string().uuid(),
  outlet_id: z.string().uuid(),
  status: z.string(),
});

function descriptor(over: Partial<AnyResourceDescriptor> = {}): AnyResourceDescriptor {
  return {
    name: "thing",
    idField: "id",
    schema: { create: entity, update: entity, entity },
    ...over,
  } as AnyResourceDescriptor;
}

const ids = (d: AnyResourceDescriptor) =>
  buildColumns(d, {})
    .map((c) => c.id ?? (c as { accessorKey?: string }).accessorKey)
    .filter((id) => id !== "__actions");

// Render a column's cell to its output. `field` matches the column id/accessorKey;
// `getValue` returns that field's value from the row (mirrors TanStack's context).
//
// An editable cell renders an `EditableCell` whose `presenter` prop holds the
// read-only view — which is what formatting produces — so unwrap that and these
// assertions stay about the FORMAT, not about whether the field happens to be
// editable (it is, by default, for every patchable field).
// biome-ignore lint/suspicious/noExplicitAny: test stub for TanStack's cell context
const renderCell = (d: AnyResourceDescriptor, field: string, row: Record<string, unknown>): any => {
  const col = buildColumns(d, {}).find(
    (c) => (c.id ?? (c as { accessorKey?: string }).accessorKey) === field,
  );
  // biome-ignore lint/suspicious/noExplicitAny: stubbed cell context
  const out = (col as any)?.cell({ row: { original: row }, getValue: () => row[field] });
  return out?.props?.presenter !== undefined ? out.props.presenter : out;
};

describe("a column override on a computed column", () => {
  const fullName = (_v: unknown, row: Record<string, unknown>) =>
    `${String(row.first_name)} ${String(row.last_name)}`;

  it("tunes the column without taking its place when it draws no cell of its own", () => {
    const d = descriptor({
      listFields: ["name"],
      formats: { full_name: fullName },
      columns: [{ field: "full_name", phone: true }],
    });
    expect(ids(d)).toEqual(["name", "status", "full_name"]);
    expect(renderCell(d, "full_name", { first_name: "Jane", last_name: "Doe" })).toBe("Jane Doe");
    const col = buildColumns(d, {}).find((c) => c.id === "full_name");
    expect(col?.meta?.phone).toBe(true);
    expect(virtualFormats(d).map(([key]) => key)).toEqual(["full_name"]);
  });

  it("gives way to an override that draws the cell itself, and is left out by one marked hidden", () => {
    const drawn = descriptor({
      listFields: ["name"],
      formats: { full_name: fullName },
      columns: [{ field: "full_name", cell: () => "drawn" }],
    });
    expect(ids(drawn)).toEqual(["name", "status", "full_name"]);
    expect(renderCell(drawn, "full_name", {})).toBe("drawn");
    expect(virtualFormats(drawn)).toEqual([]);
    const hidden = descriptor({
      listFields: ["name"],
      formats: { full_name: fullName },
      columns: [{ field: "full_name", hidden: true }],
    });
    expect(ids(hidden)).toEqual(["name", "status"]);
    expect(virtualFormats(hidden)).toEqual([]);
  });

  it("marks a field column a phone row keeps", () => {
    const d = descriptor({ listFields: ["name"], columns: [{ field: "status", phone: true }] });
    expect(
      buildColumns(d, {}).find(
        (c) => c.id === "status" || (c as { accessorKey?: string }).accessorKey === "status",
      )?.meta?.phone,
    ).toBe(true);
  });
});

describe("buildColumns — include column placement", () => {
  it("replaces a curated FK column with its resolved label, keeping list order", () => {
    const d = descriptor({
      listFields: ["name", "provider_id"],
      includes: [{ name: "provider", fk: "provider_id", resource: "provider", label: "name" }],
    });
    // provider_id's slot shows the label, not the raw uuid; order is preserved.
    expect(ids(d)).toEqual(["name", "provider", "status"]);
  });

  it("follows the FK position wherever listFields places it", () => {
    const d = descriptor({
      listFields: ["provider_id", "name"],
      includes: [{ name: "provider", fk: "provider_id", resource: "provider", label: "name" }],
    });
    expect(ids(d)).toEqual(["provider", "name", "status"]);
  });

  it("trails includes whose FK isn't a rendered column (kept in declared order)", () => {
    const d = descriptor({
      listFields: ["name"],
      includes: [
        { name: "provider", fk: "provider_id", resource: "provider", label: "name" },
        { name: "outlet", fk: "outlet_id", resource: "outlet", label: "name" },
      ],
    });
    // FK columns are uncurated uuids → both labels append after the schema cols.
    expect(ids(d)).toEqual(["name", "status", "provider", "outlet"]);
  });

  it("mixes adjacent and trailing placement", () => {
    const d = descriptor({
      listFields: ["provider_id", "name"],
      includes: [
        { name: "provider", fk: "provider_id", resource: "provider", label: "name" },
        { name: "outlet", fk: "outlet_id", resource: "outlet", label: "name" },
      ],
    });
    // provider replaces its curated FK; outlet (uncurated FK) trails.
    expect(ids(d)).toEqual(["provider", "name", "status", "outlet"]);
  });
});

describe("buildColumns — cell formatting", () => {
  it("applies a token format to a field cell, overriding the name/kind heuristic", () => {
    const fmtEntity = z.object({ id: z.string().uuid(), rate: z.number() });
    const d = descriptor({
      schema: { create: fmtEntity, update: fmtEntity, entity: fmtEntity },
      listFields: ["rate"],
      formats: { rate: "percent" },
    });
    // 0.15 ratio → "15%" (heuristic alone would render the bare number).
    expect(renderCell(d, "rate", { rate: 0.15 })).toBe("15%");
  });

  it("applies a function formatter with row access on a real field", () => {
    const d = descriptor({
      listFields: ["name"],
      formats: { name: (value, row) => `${String(value)} (${String(row.status)})` },
    });
    expect(renderCell(d, "name", { name: "Widget", status: "active" })).toBe("Widget (active)");
  });

  it("adds a virtual computed column (non-field key) trailing the real columns", () => {
    const d = descriptor({
      listFields: ["name"],
      formats: { full_name: (_v, row) => `${String(row.first_name)} ${String(row.last_name)}` },
    });
    // full_name isn't a schema field → display-only column at the end.
    expect(ids(d)).toEqual(["name", "status", "full_name"]);
    expect(renderCell(d, "full_name", { first_name: "Jane", last_name: "Doe" })).toBe("Jane Doe");
  });
});

describe("buildColumns — include label resolution", () => {
  // The service expands only the relations a resource's schema declares; the
  // rest are resolved in the webapp, the list handing in the records it read by
  // id (`opts.lookups`). Those records went through the casing bridge and carry
  // snake_case keys, unlike a hydrated include's camelCase.
  const employeeInc = {
    name: "employee",
    fk: "employee_id",
    resource: "employee",
    label: "firstName",
  };

  const lookupsOf = (field: string, byId: Record<string, Record<string, unknown>>) =>
    new Map([[field, new Map(Object.entries(byId))]]);

  const cellOf = (
    d: AnyResourceDescriptor,
    opts: BuildColumnsOptions,
    field: string,
    row: Record<string, unknown>,
    // biome-ignore lint/suspicious/noExplicitAny: stubbed cell context, as renderCell above
  ): any => {
    const col = buildColumns(d, {}, opts).find(
      (c) => (c.id ?? (c as { accessorKey?: string }).accessorKey) === field,
    );
    // biome-ignore lint/suspicious/noExplicitAny: stubbed cell context, as renderCell above
    const out = (col as any)?.cell({ row: { original: row }, getValue: () => row[field] });
    return out?.props?.presenter !== undefined ? out.props.presenter : out;
  };

  it("reads a client-resolved record's label, in snake_case or camelCase", () => {
    const d = descriptor({
      listFields: ["name", "employee_id"],
      includes: [employeeInc],
    });
    const opts = {
      lookups: lookupsOf("employee_id", {
        e1: { id: "e1", first_name: "Rania" },
        e2: { id: "e2", firstName: "Camel" },
      }),
    };
    expect(cellOf(d, opts, "employee", { employee_id: "e1" })).toBe("Rania");
    expect(cellOf(d, opts, "employee", { employee_id: "e2" })).toBe("Camel");
  });

  it("reads a dash, never a fragment of the id, when the client resolution has nothing", () => {
    // A refused or unanswered read (403/404 — a reader without the target's
    // permission): a piece of a uuid tells a reader nothing a dash does not.
    const d = descriptor({ listFields: ["name", "employee_id"], includes: [employeeInc] });
    const dash = cellOf(d, { lookups: lookupsOf("employee_id", {}) }, "employee", {
      employee_id: "c9d8e7f6-1111",
    }) as ReactNode;
    const text = render(dash).container.textContent ?? "";
    expect(text).toContain("—");
    expect(text).not.toContain("c9d8e7f6");
  });

  it("still reads a service-expanded relation, and never falls back to its id", () => {
    const d = descriptor({
      listFields: ["name", "employee_id"],
      includableRelations: ["employee"],
      includes: [employeeInc],
    });
    // Hydrated by the service: camelCase label from the relation object.
    expect(
      cellOf(d, {}, "employee", { employee_id: "e1", employee: { firstName: "Hydrated" } }),
    ).toBe("Hydrated");
    // Unresolved and NOT client-resolved → a dash, not an id.
    const dash = cellOf(d, {}, "employee", { employee_id: "e1" }) as ReactNode;
    const text = render(dash).container.textContent ?? "";
    expect(text).toContain("—");
    expect(text).not.toContain("e1");
  });

  it("shows a dash, not an id, when the FK itself is null", () => {
    const d = descriptor({ listFields: ["name", "employee_id"], includes: [employeeInc] });
    const dash = cellOf(d, { lookups: lookupsOf("employee_id", {}) }, "employee", {
      employee_id: null,
    }) as ReactNode;
    // Mantine injects its stylesheet into the container; only the em dash matters.
    expect((render(dash).container.textContent ?? "").trim()).toContain("—");
  });
});

describe("defaultCell — a list reads values, not badges", () => {
  const meta = (name: string, kind: FieldMeta["kind"], extra: Partial<FieldMeta> = {}) =>
    ({ name, kind, required: false, ...extra }) as FieldMeta;

  it("reads a yes or a no, not 'Active' on every flag", () => {
    const yes = render(defaultCell(meta("can_everyone_view", "boolean"), true) as ReactNode);
    expect(yes.getByText("Yes")).toBeTruthy();
    const no = render(defaultCell(meta("can_everyone_view", "boolean"), false) as ReactNode);
    expect(no.getByText("No")).toBeTruthy();
  });

  it("reads a state as a dot and a word, and any other enum as the word alone", () => {
    const state = render(defaultCell(meta("row_status", "enum"), "approved") as ReactNode);
    expect(state.container.querySelector(".mantine-Badge-root")).toBeNull();
    expect(state.container.textContent).toMatch(/approved/i);
    expect(typeof defaultCell(meta("entry_type", "enum"), "overtime")).toBe("string");
  });

  it("keeps the time of a timestamp and only the day of a date", () => {
    const at = defaultCell(meta("time_start", "date", { dateOnly: false }), "2026-09-30T08:15:00");
    const day = defaultCell(meta("date", "date", { dateOnly: true }), "2026-09-30");
    expect(String(at)).toMatch(/08:15/);
    expect(String(day)).not.toMatch(/:/);
  });
});
