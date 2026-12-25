import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CompletenessRail, sectionProgress } from "./CompletenessRail";

const schema = z.object({
  name: z.string().min(1),
  sku: z.string().min(1),
  brand: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  weight: z.number(),
  hidden_thing: z.string(),
});
const descriptor = {
  schema: { create: schema, update: schema.partial(), entity: schema },
  fields: [{ field: "hidden_thing", hidden: true }],
  groups: [
    { title: "Basics", fields: ["name", "sku", "brand"] },
    { title: "Extras", fields: ["note"] },
    { title: "Shipping", fields: ["weight", "hidden_thing"] },
  ],
} as never;

describe("where each section of a form stands", () => {
  it("follows the required fields, and counts a section with none once something is filled", () => {
    expect(sectionProgress(descriptor, {})).toEqual([
      { title: "Basics", state: "required", required: true },
      { title: "Extras", state: "optional", required: false },
      { title: "Shipping", state: "required", required: true },
    ]);
    expect(sectionProgress(descriptor, { name: "Bor", note: "x", weight: 1200 })).toEqual([
      { title: "Basics", state: "partial", required: true },
      { title: "Extras", state: "done", required: false },
      // A field left out of the form is not waited for.
      { title: "Shipping", state: "done", required: true },
    ]);
  });

  it("does not count a new form's defaults or an empty list as filled in", () => {
    const initial = { note: "default", brand: null };
    expect(
      sectionProgress(descriptor, { note: "default", brand: [] as never }, undefined, initial),
    ).toEqual([
      { title: "Basics", state: "required", required: true },
      { title: "Extras", state: "optional", required: false },
      { title: "Shipping", state: "required", required: true },
    ]);
  });

  it("lets a section decide for itself", () => {
    const own = sectionProgress(
      descriptor,
      {},
      {
        Extras: () => ({ state: "done", required: true }),
      },
    );
    expect(own[1]).toEqual({ title: "Extras", state: "done", required: true });
  });

  it("says how many required sections are complete, and each section's state", () => {
    render(
      <MantineProvider>
        <CompletenessRail
          sections={sectionProgress(descriptor, { name: "Bor", sku: "B-1", weight: 900 })}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("2 of 2 required sections complete")).toBeTruthy();
    expect(screen.getAllByText("Complete")).toHaveLength(2);
    expect(screen.getByText("Optional")).toBeTruthy();
  });
});
