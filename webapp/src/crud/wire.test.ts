import { describe, expect, it } from "vitest";
import type { AnyResourceDescriptor, FilterSpec } from "./types";
import { buildListWire, type ResourceListParams } from "./wire";

// Minimal descriptor — buildListWire only reads name/includes/listFields/
// editableFields/idField.
function descriptor(over: Partial<AnyResourceDescriptor> = {}): AnyResourceDescriptor {
  return { name: "order", idField: "id", ...over } as AnyResourceDescriptor;
}

const PARAMS: ResourceListParams = { page: 2, pageSize: 25 };

describe("buildListWire — pagination/search passthrough", () => {
  it("maps page/pageSize/search to the query object", () => {
    const { query } = buildListWire(descriptor(), { page: 3, pageSize: 10, search: "abc" });
    expect(query).toEqual({ page: 3, limit: 10, search: "abc" });
  });
});

describe("buildListWire — sort & user filters (bracket syntax)", () => {
  it("encodes sort as field[orderby] and filters as field[op]", () => {
    const { wire } = buildListWire(descriptor(), {
      ...PARAMS,
      sort: [{ field: "created_at", dir: "desc" }],
      filters: [{ field: "status", op: "eq", value: "open" }],
    });
    expect(wire["created_at[orderby]"]).toBe("desc");
    expect(wire["status[eq]"]).toBe("open");
  });

  it("keeps the order of several sort keys as one comma list", () => {
    const { wire } = buildListWire(descriptor(), {
      ...PARAMS,
      sort: [
        { field: "period_year", dir: "desc" },
        { field: "period_month", dir: "desc" },
      ],
    });
    // Separate bracket keys would reach the server alphabetically — month first.
    expect(wire.sort).toBe("-period_year,-period_month");
    expect(wire["period_year[orderby]"]).toBeUndefined();
  });

  it("drops empty-valued user filters", () => {
    const { wire } = buildListWire(descriptor(), {
      ...PARAMS,
      filters: [{ field: "status", op: "eq", value: "" }],
    });
    expect(wire["status[eq]"]).toBeUndefined();
  });
});

describe("buildListWire — scope filter injection (the security-critical bit)", () => {
  const scope: FilterSpec[] = [{ field: "provider_id", op: "eq", value: "PA" }];

  it("appends the scope filter", () => {
    const { wire } = buildListWire(descriptor(), PARAMS, scope);
    expect(wire["provider_id[eq]"]).toBe("PA");
  });

  it("scope filter OVERRIDES a user filter on the same field (cannot be spoofed)", () => {
    const { wire } = buildListWire(
      descriptor(),
      { ...PARAMS, filters: [{ field: "provider_id", op: "eq", value: "EVIL" }] },
      scope,
    );
    expect(wire["provider_id[eq]"]).toBe("PA");
  });

  it("self/user shapes inject their own field", () => {
    expect(
      buildListWire(descriptor({ name: "provider" }), PARAMS, [
        { field: "id", op: "eq", value: "PA" },
      ]).wire["id[eq]"],
    ).toBe("PA");
    expect(
      buildListWire(descriptor({ name: "notification" }), PARAMS, [
        { field: "user_id", op: "eq", value: "U1" },
      ]).wire["user_id[eq]"],
    ).toBe("U1");
  });

  it("no scope filters → no injected keys (parent/global)", () => {
    const { wire } = buildListWire(descriptor(), PARAMS, []);
    expect(Object.keys(wire)).toEqual([]);
  });
});

describe("buildListWire — include & fields projection (unchanged from pre-refactor)", () => {
  it("camelCases include relation names", () => {
    const d = descriptor({
      includableRelations: ["provider"],
      includes: [{ name: "provider", fk: "provider_id", resource: "provider", label: "name" }],
    });
    expect(buildListWire(d, PARAMS).wire.include).toBe("provider");
  });

  it("projects id + listFields + includes + editableFields, all camelCased", () => {
    const d = descriptor({
      idField: "id",
      listFields: ["business_name", "base_price"],
      editableFields: ["is_active"],
      includableRelations: ["provider"],
      includes: [{ name: "provider", fk: "provider_id", resource: "provider", label: "name" }],
    });
    const fields = buildListWire(d, PARAMS).wire.fields.split(",");
    expect(new Set(fields)).toEqual(
      // `metadata` carries the audit stamps the Updated column reads.
      new Set(["id", "businessName", "basePrice", "isActive", "provider", "metadata"]),
    );
  });

  it("widens the projection with a screen's extra fields, never narrowing it", () => {
    const d = descriptor({ listFields: ["first_name"] });
    const fields = buildListWire(d, { ...PARAMS, fields: ["marital_status"] }).wire.fields.split(
      ",",
    );
    expect(new Set(fields)).toEqual(new Set(["id", "firstName", "maritalStatus", "metadata"]));
  });

  it("reads whole rows when asked, whatever the list columns are", () => {
    const d = descriptor({ listFields: ["first_name"] });
    expect(buildListWire(d, { ...PARAMS, allFields: true }).wire.fields).toBeUndefined();
  });

  it("omits fields when listFields is absent", () => {
    expect(buildListWire(descriptor(), PARAMS).wire.fields).toBeUndefined();
  });
});

describe("buildListWire — includes the service cannot expand stay off the wire", () => {
  // The service refuses an `?include=` naming a relation the resource's schema
  // does not declare (a 400 naming the parameter). Such an include is resolved
  // in the webapp instead: its FK — not the relation name — is what the rows
  // must carry for that, and the label is read from the target's own route.
  const d = descriptor({
    listFields: ["name"],
    includableRelations: ["provider"],
    includes: [
      { name: "provider", fk: "provider_id", resource: "provider", label: "name" },
      { name: "employee", fk: "employee_id", resource: "employee", label: "firstName" },
    ],
  });

  it("sends only the relations the schema says the service expands", () => {
    expect(buildListWire(d, PARAMS).wire.include).toBe("provider");
  });

  it("projects the FK of a client-resolved include in place of its relation name", () => {
    const fields = buildListWire(d, PARAMS).wire.fields.split(",");
    expect(new Set(fields)).toEqual(new Set(["id", "name", "provider", "employeeId", "metadata"]));
  });

  it("sends no include at all when the service expands none of them", () => {
    const none = descriptor({
      includableRelations: [],
      includes: [{ name: "employee", fk: "employee_id", resource: "employee", label: "firstName" }],
    });
    expect(buildListWire(none, PARAMS).wire.include).toBeUndefined();
  });
});

describe("buildListWire — rows that carry their children", () => {
  it("asks for the children with the rows and keeps them in the projection", () => {
    const d = descriptor({
      listFields: ["name"],
      nested: { include: "variants.optionValues.option" } as AnyResourceDescriptor["nested"],
    });
    const { wire } = buildListWire(d, PARAMS);
    expect(wire.include).toBe("variants.optionValues.option");
    expect(wire.fields.split(",")).toContain("variants");
  });

  it("asks for nothing more when the rows bring their children another way (no include)", () => {
    const d = descriptor({
      listFields: ["name"],
      nested: { of: () => [] } as unknown as AnyResourceDescriptor["nested"],
    });
    const { wire } = buildListWire(d, PARAMS);
    expect(wire.include).toBeUndefined();
    expect(wire.fields.split(",")).not.toContain("undefined");
  });
});
