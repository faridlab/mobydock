import { describe, expect, it } from "vitest";
import { z } from "zod";
import { shelf } from "@/test/fixtures";
import { buildResources } from "./buildResources";
import { sortOptions } from "./defaultSort";
import { editableFieldsOf } from "./editability";

const PATH = "/src/generated/fixture_store/domain/entity/Shelf.schema.ts";
const REPO = "/src/generated/fixture_store/infrastructure/ShelfRepositoryImpl.ts";

const build = (config?: Record<string, unknown>) =>
  buildResources({
    schemas: {
      [PATH]: {
        shelfSchema: z.object({ id: z.string(), name: z.string(), position: z.number() }),
      },
    },
    repositories: { [REPO]: { getShelfRepository: () => ({}) } },
    apiClients: {},
    allSchemaPaths: [PATH],
    configs: new Map(config ? [["shelf", config]] : []),
  }).resources[0];

describe("a resource put in order by dragging", () => {
  it("carries its reorder onto the descriptor and opens its list in that order", () => {
    const d = build({ reorder: { field: "position" } });
    expect(d?.reorder).toEqual({ field: "position" });
    expect(d?.defaultSort).toEqual({ field: "position", dir: "asc" });
  });

  it("keeps an order the resource names itself", () => {
    const d = build({ reorder: { field: "position" }, defaultSort: { field: "name", dir: "asc" } });
    expect(d?.defaultSort).toEqual({ field: "name", dir: "asc" });
  });

  it("never offers its place to be typed into a cell or the record", () => {
    const editable = editableFieldsOf(shelf);
    expect(editable.has("name")).toBe(true);
    expect(editable.has("position")).toBe(false);
    // Not even when the resource names it as editable.
    expect(
      editableFieldsOf({ ...shelf, editableFields: ["name", "position"] }).has("position"),
    ).toBe(false);
  });

  it("names its opening order as the set order in the sort control", () => {
    const options = sortOptions(
      { reorder: { field: "position" }, defaultSort: { field: "position", dir: "asc" } },
      ["name", "position", "created_at"],
      "name",
    );
    expect(options[0]).toMatchObject({
      id: "default",
      label: "list.sorts.ordered",
      field: "position",
    });
  });
});
