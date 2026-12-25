import { describe, expect, it } from "vitest";
import { z } from "zod";
import { res } from "@/test/fixtures";
import { BLANK_CHOICE, chipValue, filterSpecs, resolveFilters } from "./listFilters";

const parcel = res({
  name: "parcel",
  includes: [{ name: "ticket", fk: "ticket_id", resource: "ticket", label: "name" }],
  schema: {
    entity: z.object({
      id: z.string(),
      code: z.string(),
      status: z.enum(["waiting", "sent"]),
      carrier: z.enum(["post", "courier"]),
      sent_on: z.string().date().nullable().optional(),
      ticket_id: z.string().uuid().nullable().optional(),
      weight: z.number(),
      fragile: z.boolean(),
    }),
    update: z.object({}),
    create: z.object({}),
  } as never,
});

const words = {
  value: (_f: string, v: string) => v.toUpperCase(),
  yes: "Yes",
  no: "No",
  date: (d: string) => `D${d}`,
};

describe("resolveFilters", () => {
  it("offers the list's enum and date fields when the resource names no filters", () => {
    const out = resolveFilters(
      parcel,
      ["code", "status", "carrier", "sent_on", "weight"],
      ["status"],
    );
    expect(out.map((f) => [f.field, f.control])).toEqual([
      ["carrier", "enum"],
      ["sent_on", "date"],
    ]);
  });

  it("offers every field the backend filters on when its list-filter schema is known, each with its control", () => {
    const filterable = {
      ...parcel,
      schema: {
        ...parcel.schema,
        filter: z.object({
          id: z.any(),
          code: z.any(),
          status: z.any(),
          carrier: z.any(),
          sent_on: z.any(),
          ticket_id: z.any(),
          weight: z.any(),
          fragile: z.any(),
          meta: z.any(),
        }),
      },
    } as typeof parcel;
    const out = resolveFilters(filterable, ["code"], ["status"]);
    // The id, the status the tabs already choose, and a field the record does not have are left out.
    expect(out.map((f) => [f.field, f.control])).toEqual([
      ["code", "text"],
      ["carrier", "enum"],
      ["sent_on", "date"],
      ["ticket_id", "reference"],
      ["weight", "number"],
      ["fragile", "boolean"],
    ]);
    // A resource that names its own filters still gets exactly those.
    const own = { ...filterable, filters: [{ field: "weight" }] } as typeof parcel;
    expect(resolveFilters(own, []).map((f) => f.field)).toEqual(["weight"]);
  });

  it("composes extras onto the default: the extras lead in their order, then the rest, omitted ones gone", () => {
    const composed = {
      ...parcel,
      schema: {
        ...parcel.schema,
        filter: z.object({ code: z.any(), carrier: z.any(), weight: z.any(), fragile: z.any() }),
      },
      filterExtras: [
        {
          field: "ticket.name",
          label: "Tiket",
          control: "enum" as const,
          choices: async () => ["A"],
        },
        { field: "weight", label: "Berat" },
      ],
      filterOmit: ["fragile"],
    } as typeof parcel;
    const out = resolveFilters(composed, []);
    expect(out.map((f) => [f.field, f.label ?? null])).toEqual([
      ["ticket.name", "Tiket"],
      ["weight", "Berat"],
      ["code", null],
      ["carrier", null],
    ]);
  });

  it("offers no filters at all when the resource names an empty list", () => {
    const none = { ...parcel, filters: [] } as typeof parcel;
    expect(resolveFilters(none, ["code", "status", "carrier", "sent_on"], ["status"])).toEqual([]);
  });

  it("keeps the resource's own filters, each with the control its kind calls for", () => {
    const d = {
      ...parcel,
      filters: [
        { field: "ticket_id" },
        { field: "fragile" },
        { field: "weight", label: "Berat" },
        { field: "carrier", control: "enum" as const },
      ],
    };
    const out = resolveFilters(d, []);
    expect(out.map((f) => [f.field, f.control, f.label])).toEqual([
      ["ticket_id", "reference", undefined],
      ["fragile", "boolean", undefined],
      ["weight", "number", "Berat"],
      ["carrier", "enum", undefined],
    ]);
    expect(out[0].relation).toEqual({ resource: "ticket", labelField: "name" });
  });
});

describe("a filter on a related record's column", () => {
  it("is offered as a reference over the resource it names, one choice at a time when it says so", () => {
    const [def] = resolveFilters({ ...parcel, filters: [] } as never, []).concat(
      resolveFilters(
        {
          ...parcel,
          filters: [
            {
              field: "labels.label_id",
              label: "Label",
              relation: { resource: "label", labelField: "name" },
              single: true,
            },
          ],
        } as never,
        [],
      ),
    );
    expect(def).toMatchObject({
      field: "labels.label_id",
      control: "reference",
      relation: { resource: "label", labelField: "name" },
      single: true,
    });
    expect(filterSpecs(def, { values: ["l1"], labels: ["Fragile"] })).toEqual([
      { field: "labels.label_id", op: "eq", value: "l1" },
    ]);
  });

  it("is left out when it names neither a control nor where its choices come from", () => {
    expect(
      resolveFilters({ ...parcel, filters: [{ field: "labels.label_id" }] } as never, []),
    ).toEqual([]);
  });
});

describe("a filter whose choices the service keeps", () => {
  const read = async () => ["east", { value: "west", label: "West wing" }];

  it("is an enum over a text field, a picker of one when it says so", () => {
    const [def] = resolveFilters(
      { ...parcel, filters: [{ field: "code", choices: read, single: true }] } as never,
      [],
    );
    expect(def).toMatchObject({ field: "code", control: "enum", single: true });
    expect(def.choices).toBe(read);
    expect(filterSpecs(def, { values: ["east"], labels: ["east"] })).toEqual([
      { field: "code", op: "eq", value: "east" },
    ]);
  });

  it("is offered for a field that is not the resource's own, since it says where its choices come from", () => {
    const [def] = resolveFilters(
      { ...parcel, filters: [{ field: "zone", choices: read }] } as never,
      [],
    );
    expect(def).toMatchObject({ field: "zone", control: "enum" });
  });

  it("asks for the records without a value when the blank choice is picked", () => {
    const [def] = resolveFilters(
      { ...parcel, filters: [{ field: "code", choices: read, single: true }] } as never,
      [],
    );
    expect(filterSpecs(def, { values: [BLANK_CHOICE], labels: ["No code"] })).toEqual([
      { field: "code", op: "isnull", value: "1" },
    ]);
    expect(chipValue(def, { values: [BLANK_CHOICE], labels: ["No code"] }, words)).toBe("No code");
  });

  it("is chipped with the choices' own words", () => {
    const [def] = resolveFilters(
      { ...parcel, filters: [{ field: "code", choices: read }] } as never,
      [],
    );
    expect(chipValue(def, { values: ["west"], labels: ["West wing"] }, words)).toBe("West wing");
    // Without words carried along, the value is said as an enum's would be.
    expect(chipValue(def, { values: ["west"] }, words)).toBe("WEST");
  });
});

describe("filterSpecs and chipValue", () => {
  const [carrier, sentOn] = resolveFilters(parcel, ["carrier", "sent_on"]);
  const d = {
    ...parcel,
    filters: [{ field: "fragile" }, { field: "weight" }, { field: "ticket_id" }],
  };
  const [fragile, weight, ticket] = resolveFilters(d, []);

  it("sends one value as eq and several as in", () => {
    expect(filterSpecs(carrier, { values: ["post"] })).toEqual([
      { field: "carrier", op: "eq", value: "post" },
    ]);
    expect(filterSpecs(carrier, { values: ["post", "courier"] })).toEqual([
      { field: "carrier", op: "in", value: "post,courier" },
    ]);
    expect(chipValue(carrier, { values: ["post", "courier"] }, words)).toBe("POST, COURIER");
  });

  it("sends a date range as its first and last day, and a number range as its bounds", () => {
    expect(filterSpecs(sentOn, { from: "2026-03-01", to: "2026-03-05" })).toEqual([
      { field: "sent_on", op: "gte", value: "2026-03-01" },
      { field: "sent_on", op: "lte", value: "2026-03-05" },
    ]);
    expect(chipValue(sentOn, { from: "2026-03-01", to: "2026-03-05" }, words)).toBe(
      "D2026-03-01 – D2026-03-05",
    );
    expect(filterSpecs(weight, { from: "10" })).toEqual([
      { field: "weight", op: "gte", value: "10" },
    ]);
    expect(chipValue(weight, { to: "20" }, words)).toBe("≤ 20");
  });

  it("reads a flag as yes or no, and a reference by the names it was picked by", () => {
    expect(filterSpecs(fragile, { values: ["false"] })).toEqual([
      { field: "fragile", op: "eq", value: "false" },
    ]);
    expect(chipValue(fragile, { values: ["false"] }, words)).toBe("No");
    expect(chipValue(ticket, { values: ["t-1"], labels: ["Printer jam"] }, words)).toBe(
      "Printer jam",
    );
  });

  it("adds nothing for a filter left empty", () => {
    expect(filterSpecs(carrier, undefined)).toEqual([]);
    expect(filterSpecs(carrier, { values: [] })).toEqual([]);
  });
});
