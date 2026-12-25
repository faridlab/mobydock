import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { registerResources } from "@/crud/registry";
import { ALIAS_BY_FIELD } from "@/crud/relationAliases.data";
import {
  clientIncludes,
  clientRefSpecs,
  isOpaqueReference,
  relationTargetOf,
  resolveRelation,
  serviceIncludes,
} from "@/crud/relations";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";

/**
 * Which record a reference points at.
 *
 * A `*_id` names its target only by convention, and hundreds of fields break the
 * convention: aliases (`reverses_id`), references into another module, and
 * reference fields not named `*_id` at all (`approved_by`). The schema states
 * those targets, the generator emits them as `relationTargets`, and this is where
 * the two sources — what the schema says and what the name implies — are ordered.
 */
const res = (d: Partial<AnyResourceDescriptor> & { name: string }): AnyResourceDescriptor =>
  ({ labelField: "name", ...d }) as AnyResourceDescriptor;

const rel = (name: string): FieldMeta => ({ name, kind: "relation", required: false });
const uuid = (name: string): FieldMeta => ({ name, kind: "uuid", required: false });

const journal = res({
  name: "journal",
  entity: "Journal",
  module: "backbone_accounting",
  relationTargets: { reverses_id: "Journal", company_id: "Company" },
});

const exitInterview = res({
  name: "exit-interview",
  entity: "ExitInterview",
  module: "backbone_lifecycle",
  relationTargets: { conducted_by: "Employee", employee_id: "Employee" },
});

beforeAll(() => {
  registerResources([
    journal,
    exitInterview,
    res({ name: "company", entity: "Company", module: "backbone_organization" }),
    res({
      name: "employee",
      entity: "Employee",
      module: "backbone_employee",
      labelField: "full_name",
    }),
    res({ name: "country", entity: "Country", module: "backbone_geo" }),
    res({ name: "cost-center", entity: "CostCenter", module: "backbone_accounting" }),
    // Two modules define Notification, so the entity name alone is ambiguous.
    res({
      name: "backbone_notification-notification",
      entity: "Notification",
      module: "backbone_notification",
    }),
    res({
      name: "backbone_sapiens-notification",
      entity: "Notification",
      module: "backbone_sapiens",
    }),
  ]);
});

describe("resolveRelation", () => {
  it("resolves an alias the field name cannot explain", () => {
    // `reverses_id` would guess a resource called "reverses". The schema says Journal.
    expect(resolveRelation(journal, rel("reverses_id"))).toEqual({
      resource: "journal",
      labelField: "name",
    });
  });

  it("resolves a reference that is not named like one", () => {
    // `conducted_by` is a uuid by kind — nothing in the name marks it a reference.
    expect(resolveRelation(exitInterview, uuid("conducted_by"))).toEqual({
      resource: "employee",
      labelField: "full_name",
    });
  });

  it("still reads the field name when the schema states nothing", () => {
    expect(
      resolveRelation(res({ name: "province", entity: "Province" }), rel("country_id")),
    ).toEqual({
      resource: "country",
      labelField: "name",
    });
  });

  it("points a parent at the record's own kind", () => {
    // A self-reference never names itself: `parent_id` on a cost center is a cost
    // center, and guessing a resource called "parent" resolves to nothing.
    const costCenter = res({ name: "cost-center", entity: "CostCenter" });
    expect(resolveRelation(costCenter, rel("parent_id"))?.resource).toBe("cost-center");
  });

  it("prefers the referring module when two modules define the entity", () => {
    const sapiens = res({
      name: "session-limit",
      entity: "SessionLimit",
      module: "backbone_sapiens",
      relationTargets: { notification_id: "Notification" },
    });
    expect(resolveRelation(sapiens, rel("notification_id"))?.resource).toBe(
      "backbone_sapiens-notification",
    );
  });

  it("gives up rather than guessing when the stated target is not generated here", () => {
    // Several schemas reference modules this app does not generate (projects,
    // catalog.Product). A raw identifier beats a link to a screen that isn't there.
    const timesheet = res({
      name: "timesheet",
      entity: "Timesheet",
      module: "backbone_timesheet",
      relationTargets: { project_id: "Project" },
    });
    expect(resolveRelation(timesheet, rel("project_id"))).toBeUndefined();
  });

  // The alias table is a product's own data (`relationAliases.data.ts`, empty here); a test fills it and clears it.
  const added: string[] = [];
  const alias = (key: string, value: (typeof ALIAS_BY_FIELD)[string]) => {
    ALIAS_BY_FIELD[key] = value;
    added.push(key);
  };
  afterEach(() => {
    for (const key of added.splice(0)) delete ALIAS_BY_FIELD[key];
  });

  it("resolves an alias the schema does not declare in either form", () => {
    // A reminder run reads a balance snapshot; nothing in the schema says so, and
    // no resource is called "snapshot": the product's alias table does.
    alias("reminder-run.snapshot_id", { kind: "entity", entity: "BalanceSnapshot" });
    const run = res({ name: "reminder-run", entity: "ReminderRun", module: "fixture_billing" });
    registerResources([
      res({ name: "balance-snapshot", entity: "BalanceSnapshot", module: "fixture_billing" }),
    ]);
    expect(resolveRelation(run, rel("snapshot_id"))?.resource).toBe("balance-snapshot");
  });

  it("offers no picker for an identifier another system owns", () => {
    // An external system's own id ends in `_id` and is not a record here. The engine used to
    // give every such field an async select with nothing in it to choose; the product marks it opaque.
    alias("login-provider.entity_id", { kind: "opaque" });
    const provider = res({
      name: "login-provider",
      entity: "LoginProvider",
      module: "fixture_auth",
    });
    expect(resolveRelation(provider, rel("entity_id"))).toBeUndefined();
    expect(isOpaqueReference(provider, "entity_id")).toBe(true);
    expect(isOpaqueReference(provider, "name")).toBe(false);
  });

  it("lets an authored include win over the schema", () => {
    const withInclude = res({
      ...journal,
      includes: [{ name: "reversal", fk: "reverses_id", resource: "country", label: "isocode" }],
    });
    expect(resolveRelation(withInclude, rel("reverses_id"))).toEqual({
      resource: "country",
      labelField: "isocode",
    });
  });
});

describe("relationTargetOf", () => {
  it("answers from the schema when the name says nothing", () => {
    expect(relationTargetOf(journal, "reverses_id")).toBe("journal");
    expect(relationTargetOf(exitInterview, "conducted_by")).toBe("employee");
    expect(relationTargetOf(journal, "source_id")).toBeUndefined();
  });
});

describe("who resolves an include: the service or the webapp", () => {
  // An include naming a relation the resource's schema declares is hydrated by
  // the service (`?include=`); any other would be refused with a 400, so the
  // webapp reads those target records by id instead.
  const attendance = res({
    name: "attendance",
    entity: "Attendance",
    module: "backbone_attendance",
    includableRelations: [],
    includes: [{ name: "employee", fk: "employee_id", resource: "employee", label: "firstName" }],
  });

  const skill = res({
    name: "employee-skill",
    entity: "EmployeeSkill",
    module: "backbone_learning",
    includableRelations: ["skill"],
    includes: [
      { name: "employee", fk: "employee_id", resource: "employee", label: "firstName" },
      { name: "skill", fk: "skill_id", resource: "skill", label: "name" },
    ],
  });

  it("splits by what the schema says the service expands", () => {
    expect(serviceIncludes(skill).map((i) => i.name)).toEqual(["skill"]);
    expect(clientIncludes(skill).map((i) => i.name)).toEqual(["employee"]);
    // No declared relations → everything resolves in the webapp.
    expect(serviceIncludes(attendance)).toEqual([]);
    expect(clientIncludes(attendance).map((i) => i.name)).toEqual(["employee"]);
    // No includes at all → both sides are empty, whatever the schema declares.
    expect(serviceIncludes(journal)).toEqual([]);
    expect(clientIncludes(journal)).toEqual([]);
  });

  it("specs only the client-resolved includes, reading the label in snake_case", () => {
    // The records come back through the casing bridge, so the read asks for the
    // snake_case field; a service-expanded include produces NO spec, so the
    // webapp never fetches what the service already hydrated.
    expect(clientRefSpecs(skill)).toEqual([
      { field: "employee_id", resource: "employee", reads: ["first_name"] },
    ]);
    expect(clientRefSpecs(attendance)).toEqual([
      { field: "employee_id", resource: "employee", reads: ["first_name"] },
    ]);
  });
});
