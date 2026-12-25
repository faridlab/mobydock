import { describe, expect, it } from "vitest";
import { auditEntries, shortActor } from "./AuditPanel";

const full = {
  created_at: "2026-01-02T10:00:00Z",
  created_by: "3f7a1c9e-1111-2222-3333-444455556666",
  updated_at: "2026-03-04T12:30:00Z",
  updated_by: "aabbccdd-1111-2222-3333-444455556666",
};

describe("auditEntries", () => {
  it("returns nothing for a record with no audit blob", () => {
    // A create form seeds `metadata` to {} — the panel must stay silent rather
    // than render an empty section.
    for (const v of [undefined, null, {}, "", 0, [], "not-an-object"]) {
      expect(auditEntries(v), String(v)).toEqual([]);
    }
  });

  it("keeps only the rows whose timestamp is present", () => {
    const rows = auditEntries(full);
    expect(rows.map((r) => r.label)).toEqual(["Created", "Updated"]);
    expect(rows[0]).toEqual({
      label: "Created",
      at: full.created_at,
      by: full.created_by,
    });
  });

  it("keeps a timestamp with no actor, and drops an actor with no timestamp", () => {
    // The server can record a change without attributing it; the reverse is
    // meaningless and must not produce a row.
    const rows = auditEntries({ updated_at: "2026-03-04T12:30:00Z", deleted_by: "someone" });
    expect(rows).toEqual([{ label: "Updated", at: "2026-03-04T12:30:00Z", by: undefined }]);
  });

  it("reports a soft delete", () => {
    const rows = auditEntries({ ...full, deleted_at: "2026-05-06T08:00:00Z" });
    expect(rows.map((r) => r.label)).toEqual(["Created", "Updated", "Deleted"]);
  });

  it("ignores non-string timestamps rather than rendering them", () => {
    expect(auditEntries({ created_at: 1735819200000 })).toEqual([]);
  });

  it("orders rows created → updated → deleted regardless of key order", () => {
    const rows = auditEntries({
      deleted_at: "2026-05-06T08:00:00Z",
      updated_at: "2026-03-04T12:30:00Z",
      created_at: "2026-01-02T10:00:00Z",
    });
    expect(rows.map((r) => r.label)).toEqual(["Created", "Updated", "Deleted"]);
  });
});

describe("auditEntries with the record's own stamps", () => {
  // A flat-column entity keeps created_at / updated_at as top-level columns and its `metadata` is a free-form
  // object of the store's own, so the history has to be readable from the record itself.
  const flat = {
    created_at: "2026-01-02T10:00:00Z",
    updated_at: "2026-03-04T12:30:00Z",
    created_by: "3f7a1c9e-1111-2222-3333-444455556666",
  };

  it("reads the stamps from the record when the metadata has none", () => {
    const rows = auditEntries({ shop: { example: true } }, flat);
    expect(rows).toEqual([
      { label: "Created", at: flat.created_at, by: flat.created_by },
      { label: "Updated", at: flat.updated_at, by: undefined },
    ]);
  });

  it("works with no metadata at all", () => {
    expect(auditEntries(undefined, flat).map((r) => r.label)).toEqual(["Created", "Updated"]);
  });

  it("prefers the metadata's stamp over the record's, one stamp at a time", () => {
    const rows = auditEntries({ updated_at: "2026-06-01T00:00:00Z" }, flat);
    expect(rows.find((r) => r.label === "Updated")?.at).toBe("2026-06-01T00:00:00Z");
    // The stamp the metadata lacks still comes from the record.
    expect(rows.find((r) => r.label === "Created")?.at).toBe(flat.created_at);
  });

  it("still ignores a non-string stamp on the record", () => {
    expect(auditEntries(undefined, { created_at: 1735819200000 })).toEqual([]);
  });
});

describe("shortActor", () => {
  it("truncates a uuid to its first segment", () => {
    expect(shortActor("3f7a1c9e-1111-2222-3333-444455556666")).toBe("3f7a1c9e");
  });

  it("leaves a short id untouched", () => {
    expect(shortActor("system")).toBe("system");
  });
});
