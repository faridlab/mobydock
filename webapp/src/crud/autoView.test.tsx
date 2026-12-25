import { describe, expect, it } from "vitest";
import { z } from "zod";
import { autoView } from "./autoView";
import { registerResources } from "./registry";
import type { AnyResourceDescriptor } from "./types";

const entity = z.object({
  id: z.string().uuid(),
  employee_id: z.string().uuid(),
  project_id: z.string().uuid().nullable().optional(),
  ghost_id: z.string().uuid().nullable().optional(),
  date: z.string().date(),
  entry_type: z.enum(["ordinary", "overtime"]),
  row_status: z.enum(["draft", "approved"]),
  remark: z.string().max(80).nullable().optional(),
  unit_amount: z.number().nullable().optional(),
});

const resource = (name: string, extra: Partial<AnyResourceDescriptor> = {}) =>
  ({
    name,
    label: { singular: name, plural: `${name}s` },
    labelField: "name",
    schema: { create: z.object({}), update: z.object({}), entity },
    ...extra,
  }) as unknown as AnyResourceDescriptor;

registerResources([
  resource("employee"),
  { ...resource("project"), labelField: "project_name" } as AnyResourceDescriptor,
]);

describe("autoView", () => {
  const d = resource("timesheet", {
    listFields: ["employee_id", "date", "entry_type", "project_id"],
  } as Partial<AnyResourceDescriptor>);
  const { view, hidden } = autoView(d);

  it("names the person a row belongs to instead of showing the id", () => {
    expect(view.person).toEqual({ field: "employee_id" });
    expect(view.fields).not.toContain("employee_id");
  });

  it("reads another reference by the label of what it points at", () => {
    const ref = view.refs?.find((r) => r.field === "project_id");
    expect(ref?.resource).toBe("project");
    expect(ref?.label({ project_name: "Aurora" })).toBe("Aurora");
  });

  it("leaves out an id nothing resolves", () => {
    expect(view.fields).not.toContain("ghost_id");
  });

  it("leads with the resource's list columns and starts the rest hidden", () => {
    expect(view.fields?.slice(0, 3)).toEqual(["date", "entry_type", "project_id"]);
    expect(hidden).toContain("row_status");
    expect(hidden).not.toContain("date");
    expect(hidden).not.toContain("__ref_project_id");
  });
});
