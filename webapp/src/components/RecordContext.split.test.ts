import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { AnyResourceDescriptor } from "@/crud/types";
import { res } from "@/test/fixtures";
import { splitFields } from "./RecordContext";

const shape = z.object({
  id: z.string(),
  name: z.string(),
  total: z.number(),
  gross: z.number(),
});

const invoice = (fields?: AnyResourceDescriptor["fields"]) =>
  res({
    name: "invoice",
    fields,
    schema: {
      entity: shape,
      update: shape.partial(),
    } as unknown as AnyResourceDescriptor["schema"],
  });

describe("splitFields", () => {
  it("lists every value of the record's own", () => {
    expect(splitFields(invoice()).own.map((m) => m.name)).toEqual(
      expect.arrayContaining(["name", "total", "gross"]),
    );
  });

  it("leaves out a field the resource hides, so the panel does not read a value twice", () => {
    const names = splitFields(invoice([{ field: "gross", hidden: true }])).own.map((m) => m.name);
    expect(names).toContain("total");
    expect(names).not.toContain("gross");
  });
});
