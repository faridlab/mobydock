import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  actionCheck,
  actionDefaults,
  actionFields,
  valueProblems,
  verbFieldsOf,
} from "./actionSchema";
import type { RecordAction } from "./types";

type Row = { id: string };
const action = (extra: Partial<RecordAction<Row>> = {}): RecordAction<Row> => ({
  id: "confirm-transfer",
  label: "Confirm transfer",
  ...extra,
});

const schema = z.object({
  reference: z.string().min(3, "The reference needs at least three characters"),
  note: z.string().optional(),
  paid_on: z.string().date(),
  amount: z.number(),
  channel: z.enum(["bank", "cash"]),
  notify: z.boolean().optional(),
});

describe("fields derived from a schema", () => {
  it("makes one field per schema field, in order, with words for labels (a field named note is long text)", () => {
    expect(verbFieldsOf(schema).map((f) => [f.key, f.label, f.kind, f.required])).toEqual([
      ["reference", "Reference", "text", true],
      ["note", "Note", "textarea", false],
      ["paid_on", "Paid on", "date", true],
      ["amount", "Amount", "number", true],
      ["channel", "Channel", "select", true],
      ["notify", "Notify", "check", false],
    ]);
  });

  it("offers an enum's values as the choices, in words", () => {
    const channel = verbFieldsOf(schema).find((f) => f.key === "channel");
    expect(channel?.options).toEqual([
      { value: "bank", label: "Bank" },
      { value: "cash", label: "Cash" },
    ]);
  });

  it("reads a date-time as an instant, and a long text as a text area", () => {
    const fields = verbFieldsOf(
      z.object({ at: z.string().datetime(), body: z.string().max(2000) }),
    );
    expect(fields.map((f) => f.kind)).toEqual(["datetime", "textarea"]);
  });

  it("carries the schema's own explanation as the hint", () => {
    const [f] = verbFieldsOf(z.object({ reference: z.string().describe("The bank's own number") }));
    expect(f.hint).toBe("The bank's own number");
  });
});

describe("an action's fields", () => {
  it("uses its own list when it has one, even beside a schema", () => {
    const own = [{ key: "x", label: "X", kind: "text" as const }];
    expect(actionFields(action({ fields: own, schema }))).toBe(own);
  });

  it("derives them from the schema when it lists none, and has none without either", () => {
    expect(actionFields(action({ schema }))?.length).toBe(6);
    expect(actionFields(action())).toBeUndefined();
  });

  it("reads them off the record when they are a function of it, and has none without a record", () => {
    const perLine = action({
      fields: (row) => [
        { key: `qty_${row.id}`, label: `Quantity of ${row.id}`, kind: "number", defaultValue: 1 },
      ],
    });
    expect(actionFields(perLine, { id: "l1" })?.map((f) => f.key)).toEqual(["qty_l1"]);
    expect(actionFields(perLine)).toBeUndefined();
    expect(actionDefaults(perLine, { id: "l1" })).toEqual({ qty_l1: 1 });
  });

  it("asks nothing when the record cannot be read for them", () => {
    const broken = action({
      fields: () => {
        throw new Error("no lines");
      },
    });
    expect(actionFields(broken, { id: "l1" })).toBeUndefined();
  });
});

describe("what an action says is wrong before it runs", () => {
  it("says nothing without a schema or a check", () => {
    expect(actionCheck(action(), {})).toBeUndefined();
  });

  it("says the first thing the schema refuses, in the schema's own words", () => {
    expect(
      actionCheck(action({ schema }), {
        reference: "ab",
        paid_on: "2026-11-01",
        amount: 5,
        channel: "bank",
      }),
    ).toBe("The reference needs at least three characters");
  });

  it("treats a blank optional field as absent, not as an empty value", () => {
    expect(
      actionCheck(action({ schema }), {
        reference: "abc",
        note: "",
        paid_on: "2026-11-01",
        amount: 5,
        channel: "bank",
        notify: undefined,
      }),
    ).toBeUndefined();
  });

  it("puts the action's own check ahead of the schema's", () => {
    const own = action({ schema, check: () => "Not before the order date" });
    expect(actionCheck(own, {})).toBe("Not before the order date");
  });
});

describe("where a schema's problems are said", () => {
  const note = z.object({ note: z.string().min(1).max(5), other: z.string().min(1) });

  it("puts each shown field's first problem under that field, and holds the submit", () => {
    const p = valueProblems(undefined, note, { note: "" }, ["note"]);
    expect(p.blocked).toBe(true);
    expect(p.fields.note).toBe("Required");
    expect(p.line).toBe("Other is required");
  });

  it("words a problem with a field the form does not show by that field's label", () => {
    expect(valueProblems(undefined, note, { note: "ok" }, ["note"], () => "Alasan").line).toBe(
      "Alasan is required",
    );
  });

  it("words Zod's stock refusals by the shared table, and leaves a schema's own words alone", () => {
    expect(valueProblems(undefined, note, { note: "too long" }, ["note"]).fields.note).toBe(
      "This field must be at most 5 characters",
    );
    const own = z.object({ note: z.string().min(3, "Say more") });
    expect(valueProblems(undefined, own, { note: "a" }, ["note"]).fields.note).toBe("Say more");
  });

  it("is clear and not blocked when nothing is wrong", () => {
    expect(valueProblems(undefined, note, { note: "ok", other: "x" }, ["note"])).toEqual({
      blocked: false,
      line: undefined,
      fields: {},
    });
  });
});
