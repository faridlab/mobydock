import { describe, expect, it } from "vitest";
import { changesByField, parseHistory } from "./history";

describe("parseHistory", () => {
  it("keeps a table that records nothing apart from a record nobody touched", () => {
    expect(parseHistory({ success: true, data: { audited: false, entries: null } })).toEqual({
      kind: "not_audited",
    });
    expect(parseHistory({ success: true, data: { audited: true, entries: [] } })).toEqual({
      kind: "entries",
      entries: [],
    });
  });

  it("reads each change as a field with its old and new value", () => {
    const h = parseHistory({
      success: true,
      data: {
        audited: true,
        entries: [
          {
            occurred_at: "2026-09-20T08:00:00Z",
            action: "update",
            actor: "u-1",
            changed: { email: { from: "a@x", to: "b@x" }, status: { from: "draft", to: "active" } },
            reason: null,
          },
          {
            occurredAt: "2026-09-01T08:00:00Z",
            action: "insert",
            actor: "system",
            changed: { email: { to: "a@x" } },
          },
        ],
      },
    });
    expect(h.kind).toBe("entries");
    if (h.kind !== "entries") return;
    expect(h.entries[0]).toMatchObject({
      at: "2026-09-20T08:00:00Z",
      action: "update",
      changes: [
        { field: "email", from: "a@x", to: "b@x" },
        { field: "status", from: "draft", to: "active" },
      ],
    });
    // camelCase from the casing bridge reads the same as snake_case.
    expect(h.entries[1]).toMatchObject({ at: "2026-09-01T08:00:00Z", action: "insert" });
    expect(h.entries[1].changes).toEqual([{ field: "email", from: undefined, to: "a@x" }]);
  });
});

describe("changesByField", () => {
  const entry = (at: string, action: string, actor: string, changed: Record<string, unknown>) => ({
    at,
    action,
    actor,
    reason: null,
    changes: Object.entries(changed).map(([field, v]) => ({
      field,
      ...(v as { from: unknown; to: unknown }),
    })),
  });

  it("groups a record's changes by field, newest first", () => {
    const by = changesByField([
      entry("2026-01-14T09:00:00Z", "update", "u-rizky", {
        job_title: { from: "Junior analyst", to: "Analyst" },
      }),
      entry("2026-10-03T09:00:00Z", "update", "u-kirana", {
        job_title: { from: "Analyst", to: "Senior analyst" },
        department_id: { from: "ops", to: "fin" },
      }),
    ]);
    expect(by.job_title.map((c) => [c.to, c.actor])).toEqual([
      ["Senior analyst", "u-kirana"],
      ["Analyst", "u-rizky"],
    ]);
    expect(by.department_id).toHaveLength(1);
  });

  it("leaves out the bookkeeping on every change, and the record's creation", () => {
    const by = changesByField([
      entry("2026-10-03T09:00:00Z", "insert", "u-kirana", {
        job_title: { from: null, to: "Analyst" },
      }),
      entry("2026-10-04T09:00:00Z", "update", "system", {
        metadata: { from: {}, to: {} },
        status: { from: "active", to: "inactive" },
      }),
    ]);
    expect(Object.keys(by)).toEqual(["status"]);
  });
});
