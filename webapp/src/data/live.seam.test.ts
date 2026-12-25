import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import { generatedSources } from "@/test/fixtures";
import { fieldsTheBandSays, namingFields, planFields, toSeedRecord } from "./live";

/**
 * A record of any width is reduced to a name, a line under it, a few cells and a status. The failures here are
 * shaped like data rather than types: a title that is a uuid, an object drawn in a cell, a status said twice.
 */
const vendor = z.object({
  id: z.string().uuid(),
  trade_name: z.string().nullable().optional(),
  legal_name: z.string(),
  code: z.string(),
  status: z.enum(["active", "on_hold"]),
  city: z.string().nullable().optional(),
  settings: z.record(z.unknown()).nullable().optional(),
  country: z.string(),
});
// Nothing but optional words: the title has to fall back without ever going blank.
const note = z.object({
  id: z.string(),
  title: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
});
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

beforeAll(() => {
  registerResources(
    buildResources(
      generatedSources(
        [
          { module: "fixture_buy", entity: "Vendor", schema: vendor, repository: repo },
          { module: "fixture_buy", entity: "Note", schema: note, repository: repo },
        ],
        new Map<string, Record<string, unknown>>([
          // The declared title field is the nullable one.
          [
            "vendor",
            {
              labelField: "trade_name",
              listFields: ["city", "settings", "code", "status", "country"],
            },
          ],
          ["note", { labelField: "title" }],
        ]),
      ),
    ).resources,
  );
});

const planOf = (name: string) => {
  const d = getResource(name);
  if (!d) throw new Error(`${name} is not registered`);
  return planFields(d);
};

const VENDOR = {
  id: "dd6a5b56-aefa-4267-9615-7c75fa752928",
  trade_name: null,
  legal_name: "Payroll Matrix A",
  code: "P5MATA",
  status: "on_hold",
  city: null,
  settings: { theme: "dark" },
  country: "ID",
};

describe("the API-to-row seam", () => {
  it("titles a record by a required name over a declared field that may be empty", () => {
    const row = toSeedRecord(VENDOR, planOf("vendor"));
    expect(row.name).toBe("Payroll Matrix A");
    expect(row.sub).toBe("P5MATA");
  });

  it("takes the next title candidate when the first is empty on this row", () => {
    const row = toSeedRecord({ id: VENDOR.id, title: null, summary: "Call back" }, planOf("note"));
    expect(row.name).toBe("Call back");
  });

  it("asks a projected list for the fields that name a row", () => {
    expect(namingFields(planOf("vendor"))).toEqual(["legal_name", "code", "status"]);
  });

  it("keeps the title, the line under it and the status out of the cells", () => {
    const plan = planOf("vendor");
    for (const taken of [plan.label, plan.sub, plan.status])
      expect(plan.cells).not.toContain(taken);
  });

  it("never draws an object, a null or an undefined in a cell, one cell per column", () => {
    const plan = planOf("vendor");
    // An expansion nobody asked for can arrive where a word was expected.
    const row = toSeedRecord({ ...VENDOR, city: { code: "ID" } }, plan);
    expect(row.cells).toHaveLength(plan.cells.length);
    for (const cell of row.cells) expect(cell).not.toMatch(/\[object|null|undefined/);
  });

  it("reads the status column in words", () => {
    expect(toSeedRecord(VENDOR, planOf("vendor")).status).toBe("On hold");
  });

  it("leaves what the record band already says out of its facts", () => {
    const said = fieldsTheBandSays(planOf("vendor"), VENDOR);
    expect([...said].sort()).toEqual(["code", "legal_name", "status"]);
  });

  it("never renders a blank title, whatever the row is missing", () => {
    const row = toSeedRecord({ id: VENDOR.id, title: null, summary: "" }, planOf("note"));
    expect(row.name).toBe("Note");
  });
});
