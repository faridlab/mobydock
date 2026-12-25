import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  appliesTo,
  batchCall,
  bulkActionsOf,
  bulkCheck,
  bulkDefaults,
  bulkHint,
  eachBody,
  outcomeSaid,
  splitRows,
} from "./bulkActions";
import type { AnyResourceDescriptor, BulkAction, RecordAction } from "./types";

type Row = Record<string, unknown>;

const d = (extra: Partial<AnyResourceDescriptor> = {}) =>
  ({
    name: "parcel",
    label: { singular: "Parcel", plural: "Parcels" },
    lifecycle: { field: "status", states: ["new", "packed", "sent"] },
    ...extra,
  }) as unknown as AnyResourceDescriptor;

describe("which selected rows a bulk move reaches", () => {
  const pack: BulkAction<Row> = {
    id: "pack",
    label: "Pack",
    from: ["new"],
    each: { path: () => "x" },
  };

  it("applies by the row's state, and skips the rest", () => {
    const rows = [{ id: "1", status: "new" }, { id: "2", status: "sent" }, { id: "3" }];
    expect(splitRows(d(), pack, rows)).toEqual({ apply: [rows[0]], skipped: 2 });
  });

  it("applies by the rule the move states, and reaches nothing for a rule that cannot be read", () => {
    const heavy: BulkAction<Row> = { id: "h", label: "H", when: (r) => Number(r.kg) > 10 };
    expect(appliesTo(d(), heavy, { kg: 12 })).toBe(true);
    expect(appliesTo(d(), heavy, { kg: 2 })).toBe(false);
    const broken: BulkAction<Row> = {
      id: "b",
      label: "B",
      when: () => {
        throw new Error("unreadable");
      },
    };
    expect(appliesTo(d(), broken, {})).toBe(false);
  });
});

describe("the moves the selection bar offers", () => {
  it("lists the resource's bulkActions, then the actions that opted in with bulk", () => {
    const own: BulkAction<Row> = { id: "own", label: "Own", batch: { path: "api/v1/parcels/own" } };
    const actions: RecordAction[] = [
      { id: "pack", label: "Pack", bulk: true, from: ["new"], verb: { path: (r) => `p/${r.id}` } },
      { id: "plain", label: "Plain", verb: { path: () => "p" } },
      { id: "show", label: "Show", bulk: true, to: () => "/x" },
    ];
    const moves = bulkActionsOf(d({ bulkActions: [own], actions }));
    // Only an action with a verb or a run can be repeated for each row; one that opens a screen cannot.
    expect(moves.map((m) => m.id)).toEqual(["own", "pack"]);
    expect(moves[1].from).toEqual(["new"]);
    expect(moves[1].each?.path({ id: "7" })).toBe("p/7");
  });

  it("leaves out an action whose form is read off the record: a selection has no one record to read", () => {
    const actions: RecordAction[] = [
      { id: "fixed", label: "Fixed", bulk: true, verb: { path: () => "p" }, fields: [] },
      {
        id: "per-record",
        label: "Per record",
        bulk: true,
        verb: { path: () => "p" },
        fields: (r) => [{ key: String(r.id), label: "X", kind: "text" }],
      },
    ];
    expect(bulkActionsOf(d({ actions })).map((m) => m.id)).toEqual(["fixed"]);
  });

  it("offers none for a resource that names none", () => {
    expect(bulkActionsOf(d())).toEqual([]);
  });

  it("does not list an action twice when bulkActions already names it", () => {
    const moves = bulkActionsOf(
      d({
        bulkActions: [{ id: "pack", label: "Pack all", batch: { path: "b" } }],
        actions: [{ id: "pack", label: "Pack", bulk: true, verb: { path: () => "p" } }],
      }),
    );
    expect(moves).toHaveLength(1);
    expect(moves[0].label).toBe("Pack all");
  });
});

describe("the calls a bulk move makes", () => {
  it("builds one call for the whole selection, with ids and the reason by default", () => {
    const move: BulkAction<Row> = {
      id: "m",
      label: "M",
      batch: { path: "api/v1/parcels/hold", method: "PUT" },
    };
    const call = batchCall(move, [{ id: "a" }, { id: "b" }], "id", { reason: "late" });
    expect(call).toEqual({
      path: "api/v1/parcels/hold",
      method: "put",
      body: { ids: ["a", "b"], reason: "late" },
    });
  });

  it("lets the move word its own batch path and body", () => {
    const move: BulkAction<Row> = {
      id: "m",
      label: "M",
      batch: {
        path: (rows) => `api/v1/parcels/${rows.length}`,
        body: (rows, input) => ({ n: rows.length, note: input.values?.note }),
      },
    };
    expect(batchCall(move, [{ id: "a" }], "id", { values: { note: "hi" } })).toMatchObject({
      path: "api/v1/parcels/1",
      body: { n: 1, note: "hi" },
    });
  });

  it("builds each row's body from the verb, else from the fields' values with blanks dropped", () => {
    const row = { id: "a" };
    expect(
      eachBody({ path: () => "p", body: (r, i) => ({ id: r.id, why: i.reason }) }, undefined, row, {
        reason: "x",
      }),
    ).toEqual({ id: "a", why: "x" });
    expect(
      eachBody(
        { path: () => "p" },
        [
          { key: "note", label: "Note", kind: "text" },
          { key: "box", label: "Box", kind: "text" },
        ],
        row,
        { values: { note: " hi ", box: "" } },
      ),
    ).toEqual({ note: "hi" });
    expect(eachBody({ path: () => "p" }, undefined, row, {})).toBeUndefined();
  });
});

describe("what a bulk move says before and after", () => {
  const move: BulkAction<Row> = {
    id: "m",
    label: "M",
    fields: [{ key: "qty", label: "Qty", kind: "number", defaultValue: 1 }],
    defaults: (rows) => ({ note: `${rows.length} parcels` }),
    hint: (v, rows) => (v.qty ? `${Number(v.qty) * rows.length} in all` : undefined),
    check: (v, rows) => (Number(v.qty) > rows.length ? "More than the parcels" : undefined),
    schema: z.object({ qty: z.number().max(5, "At most five") }),
  };
  const rows = [{ id: "a" }, { id: "b" }];

  it("opens the form with the field defaults, then what the rows give", () => {
    expect(bulkDefaults(move, rows)).toEqual({ qty: 1, note: "2 parcels" });
  });

  it("says a hint from the typed values, and nothing when it cannot", () => {
    expect(bulkHint(move, { qty: 2 }, rows)).toBe("4 in all");
    expect(bulkHint(move, {}, rows)).toBeUndefined();
    expect(
      bulkHint(
        {
          ...move,
          hint: () => {
            throw new Error("x");
          },
        },
        { qty: 1 },
        rows,
      ),
    ).toBeUndefined();
  });

  it("checks with the move's own rule first, then its schema", () => {
    expect(bulkCheck(move, { qty: 3 }, rows)).toBe("More than the parcels");
    expect(bulkCheck(move, { qty: 1 }, rows)).toBeUndefined();
    expect(bulkCheck({ ...move, check: undefined }, { qty: 9 }, rows)).toBe("At most five");
  });

  it("words the outcome from the counts, or by the move's own line", () => {
    expect(outcomeSaid(move, { done: 3, skipped: 0, failed: [] })).toBe("3 done.");
    expect(outcomeSaid(move, { done: 2, skipped: 1, failed: [{ id: "x", said: "no" }] })).toBe(
      "2 done. 1 refused. 1 skipped.",
    );
    expect(outcomeSaid({ ...move, done: "All packed." }, { done: 1, skipped: 0, failed: [] })).toBe(
      "All packed.",
    );
    expect(
      outcomeSaid({ ...move, done: (o) => `${o.done} sent` }, { done: 4, skipped: 0, failed: [] }),
    ).toBe("4 sent");
  });
});
