import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import { planFields, toSeedRecord } from "@/data/live";

/**
 * A foreign key is filtered out of a list plan twice over: `columnFields` drops it for being a uuid, and
 * the housekeeping pattern drops anything ending in `_id`. Both are right about a bare FK and wrong about
 * one the resource asks to expand: that column does not show a uuid, it shows the record the uuid points
 * at. Without the exception a province list could not say which country a province is in, which is the one
 * thing the list is for.
 *
 * The entities are fixtures shaped like generated output: a three-level address whose levels the service
 * expands (`?include=`), and a document that points at a record in another module, which the service does
 * not expand and the webapp resolves by id.
 */
const base = { id: z.string(), name: z.string() };
const schemas: Record<
  "country" | "province" | "city" | "attendance",
  z.ZodObject<z.ZodRawShape>
> = {
  country: z.object(base),
  province: z.object({ ...base, country_id: z.string().uuid() }),
  city: z.object({
    ...base,
    province_id: z.string().uuid(),
    country_id: z.string().uuid(),
  }),
  attendance: z.object({
    id: z.string(),
    note: z.string(),
    employee_id: z.string().uuid(),
  }),
};

const include = (name: string, resource = name, label = "name") => ({
  name,
  fk: `${name}_id`,
  resource,
  label,
});

const schemaModule = (key: keyof typeof schemas, extra: Record<string, unknown> = {}) => {
  const Name = key[0].toUpperCase() + key.slice(1);
  return {
    [`${key}Schema`]: schemas[key],
    [`create${Name}Schema`]: schemas[key].omit({ id: true }),
    [`update${Name}Schema`]: schemas[key].partial(),
    ...extra,
  };
};

beforeAll(() => {
  const entries = [
    ["geo", "Country", schemaModule("country")],
    [
      "geo",
      "Province",
      schemaModule("province", {
        provinceIncludes: [include("country")],
        provinceIncludableRelations: ["country"],
      }),
    ],
    [
      "geo",
      "City",
      schemaModule("city", {
        cityIncludes: [include("province"), include("country")],
        cityIncludableRelations: ["province", "country"],
      }),
    ],
    [
      // The attendance module declares no employee relation, so `?include=` cannot expand it.
      "hr",
      "Attendance",
      schemaModule("attendance", {
        attendanceIncludes: [include("employee", "employee", "firstName")],
      }),
    ],
  ] as const;
  const schemaPath = (m: string, e: string) => `/src/generated/${m}/domain/entity/${e}.schema.ts`;
  const repoPath = (m: string, e: string) =>
    `/src/generated/${m}/infrastructure/repository/${e}RepositoryImpl.ts`;
  const repository = () => ({ findAll: async () => ({}), findById: async () => undefined });
  const built = buildResources({
    schemas: Object.fromEntries(entries.map(([m, e, mod]) => [schemaPath(m, e), mod])),
    repositories: Object.fromEntries(
      entries.map(([m, e]) => [repoPath(m, e), { [`get${e}Repository`]: repository }]),
    ),
    apiClients: {},
    allSchemaPaths: entries.map(([m, e]) => schemaPath(m, e)),
    configs: new Map(),
  });
  registerResources(built.resources);
});

describe("a reference column names the record it points at", () => {
  const COUNTRY = { name: "Indonesia" };
  const PROVINCE = { name: "Jawa Tengah" };

  const CASES: { resource: string; row: Record<string, unknown>; reads: string[] }[] = [
    {
      resource: "province",
      row: { id: "p1", name: "Aceh", country_id: "c1", country: COUNTRY },
      reads: ["Indonesia"],
    },
    {
      resource: "city",
      row: {
        id: "ct1",
        name: "Semarang",
        province_id: "pr1",
        country_id: "c1",
        province: PROVINCE,
        country: COUNTRY,
      },
      reads: ["Jawa Tengah", "Indonesia"],
    },
  ];

  for (const { resource, row, reads } of CASES) {
    it(`${resource} reads out to the records it points at`, () => {
      const d = getResource(resource);
      if (!d) throw new Error(`${resource} is not registered`);
      const plan = planFields(d);

      // Every expansion the resource declares reaches the list.
      for (const inc of d.includes ?? []) expect(plan.cells).toContain(inc.fk);

      expect(toSeedRecord(row, plan).cells).toEqual(reads);
    });
  }

  it("shows a dash, not a uuid, when the expansion is missing", () => {
    const d = getResource("province");
    if (!d) throw new Error("province is not registered");
    // A null FK, or an include the server did not resolve: the raw uuid is no more use to a reader than a
    // dash, and looks like data.
    const row = toSeedRecord({ id: "p1", name: "Aceh", country_id: "c1" }, planFields(d));
    expect(row.cells).toEqual(["—"]);
  });

  it("heads the column with the relation, not the key", () => {
    const d = getResource("province");
    if (!d) throw new Error("province is not registered");
    // "Country", because the cell under it holds a country, not "Country Id". The module declares the
    // relation, so the service expands it.
    expect(planFields(d).refs.country_id).toEqual({
      relation: "country",
      label: "name",
      resource: "country",
      client: false,
    });
  });

  it("marks a cross-module reference as the webapp's to resolve", () => {
    const d = getResource("attendance");
    if (!d) throw new Error("attendance is not registered");
    // The module declares no employee relation: `?include=` cannot expand it (the service refuses), so the
    // plan reads the record by id and keeps the mark that says an unresolved read falls back to the raw id.
    const plan = planFields(d);
    expect(plan.refs.employee_id).toEqual({
      relation: "employee",
      label: "firstName",
      resource: "employee",
      client: true,
    });
    expect(plan.cells).toContain("employee_id");
  });
});
