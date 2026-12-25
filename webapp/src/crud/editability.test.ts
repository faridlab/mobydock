import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  cellEditableFieldsOf,
  editableFieldsOf,
  editModeOf,
  editorOf,
  normalizeEditor,
  setListEditing,
} from "./editability";
import type { AnyResourceDescriptor } from "./types";

const entity = z.object({
  id: z.string().uuid(),
  name: z.string(),
  qty: z.number(),
  is_active: z.boolean(),
  status: z.enum(["draft", "posted"]),
  due_date: z.coerce.date(),
  payload: z.record(z.unknown()),
  external_ref: z.string().uuid(),
  provider_id: z.string().uuid(),
  metadata: z.record(z.unknown()),
  created_at: z.coerce.date(),
});

function descriptor(over: Partial<AnyResourceDescriptor> = {}): AnyResourceDescriptor {
  return {
    name: "thing",
    idField: "id",
    schema: { create: entity, update: entity, entity },
    ...over,
  } as AnyResourceDescriptor;
}

describe("editableFieldsOf", () => {
  it("makes every patchable field editable with no config at all", () => {
    const editable = editableFieldsOf(descriptor());
    for (const f of ["name", "qty", "is_active", "status", "due_date", "payload"]) {
      expect(editable.has(f), f).toBe(true);
    }
  });

  it("never offers to edit audit plumbing or the surrogate key", () => {
    const editable = editableFieldsOf(descriptor());
    for (const f of ["id", "metadata", "created_at"]) {
      expect(editable.has(f), f).toBe(false);
    }
  });

  it("leaves a uuid that points at nothing read-only", () => {
    // No relation target and no resource to pick from: the value is another
    // system's identifier, so a cell must not offer to retype it.
    expect(editableFieldsOf(descriptor()).has("external_ref")).toBe(false);
  });

  it("takes readOnlyFields back out of the default set", () => {
    const editable = editableFieldsOf(descriptor({ readOnlyFields: ["status", "qty"] }));
    expect(editable.has("status")).toBe(false);
    expect(editable.has("qty")).toBe(false);
    expect(editable.has("name")).toBe(true);
  });

  it("honours an explicit editableFields whitelist over the default policy", () => {
    const editable = editableFieldsOf(descriptor({ editableFields: ["name"] }));
    expect([...editable]).toEqual(["name"]);
  });

  it("refuses a field the update schema does not accept", () => {
    const patch = z.object({ id: z.string().uuid(), name: z.string() });
    const editable = editableFieldsOf(
      descriptor({ schema: { create: entity, update: patch, entity } }),
    );
    expect(editable.has("name")).toBe(true);
    expect(editable.has("qty")).toBe(false);
  });

  it("makes a field editable that only a declared editor can handle", () => {
    const d = descriptor({ editors: { external_ref: { input: "text" } } });
    expect(editableFieldsOf(d).has("external_ref")).toBe(true);
    expect(editModeOf("uuid", editorOf(d, "external_ref"))).toBe("dialog");
  });
});

describe("editModeOf", () => {
  it("edits compact scalars and relations in the row", () => {
    for (const kind of [
      "string",
      "text",
      "number",
      "boolean",
      "enum",
      "date",
      "relation",
    ] as const) {
      expect(editModeOf(kind), kind).toBe("inline");
    }
  });

  it("sends json to a dialog, because no cell is that big", () => {
    expect(editModeOf("json")).toBe("dialog");
  });

  it("leaves a kind with no editor read-only", () => {
    expect(editModeOf("uuid")).toBeUndefined();
  });

  it("lets a declared mode override the kind's default", () => {
    expect(editModeOf("string", { mode: "dialog" })).toBe("dialog");
    expect(editModeOf("json", { mode: "inline" })).toBe("inline");
  });
});

describe("normalizeEditor", () => {
  it("reads a bare token as a pinned input", () => {
    expect(normalizeEditor("imageUpload")).toEqual({ input: "imageUpload" });
  });

  it("passes a full editor through untouched", () => {
    const spec = { mode: "dialog", input: "json" } as const;
    expect(normalizeEditor(spec)).toEqual(spec);
  });
});

describe("cellEditableFieldsOf (which list cells edit in place)", () => {
  afterEach(() => setListEditing("all"));

  it("edits every editable field in its cell by default", () => {
    const d = descriptor();
    expect([...cellEditableFieldsOf(d)].sort()).toEqual([...editableFieldsOf(d)].sort());
  });

  it("edits only the fields a resource names when the webapp asks for named cells", () => {
    setListEditing("named");
    const d = descriptor({ cellFields: ["qty", "is_active"] });
    expect([...cellEditableFieldsOf(d)].sort()).toEqual(["is_active", "qty"]);
    // A field the resource did not name is not editable in its cell, though the record still edits it.
    expect(cellEditableFieldsOf(d).has("name")).toBe(false);
    expect(editableFieldsOf(d).has("name")).toBe(true);
  });

  it("edits nothing in a resource that names no cells, under named cells", () => {
    setListEditing("named");
    expect(cellEditableFieldsOf(descriptor()).size).toBe(0);
  });

  it("never lets a named cell edit what the record could not (a verb's status, a refused field)", () => {
    setListEditing("named");
    const d = descriptor({
      cellFields: ["status", "created_at", "qty"],
      lifecycle: { field: "status" },
    });
    expect([...cellEditableFieldsOf(d)]).toEqual(["qty"]);
  });

  it("sends a picture to the upload dialog rather than a text box", () => {
    expect(editModeOf("string", undefined, "photo_url")).toBe("dialog");
    expect(editModeOf("string", undefined, "name")).toBe("inline");
  });
});
