import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useController } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { shelf } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";
import type { AnyResourceDescriptor, CrudFieldInputProps } from "./types";

afterEach(cleanup);

/** A shelf whose labels are a list of words, kept as json, and a size only some kinds of shelf have. */
const fields = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  kind: z.enum(["plain", "sized"]),
  size: z.string().nullable().optional(),
  labels: z.record(z.unknown()),
});

/** The list's own input: one button adds a word. */
function LabelsInput({ control, name, label }: CrudFieldInputProps) {
  const { field } = useController({ control, name });
  const list = Array.isArray(field.value) ? (field.value as string[]) : [];
  return (
    <div data-labels>
      <span>{label}</span>
      {list.map((w) => (
        <span key={w}>{w}</span>
      ))}
      <button type="button" onClick={() => field.onChange([...list, "new"])}>
        Add label
      </button>
    </div>
  );
}

const described = (extra: Partial<AnyResourceDescriptor> = {}) =>
  ({
    ...shelf,
    schema: { entity: fields, update: fields.partial(), create: fields.omit({ id: true }) },
    fields: [
      { field: "labels", input: LabelsInput },
      { field: "size", when: (v: Record<string, unknown>) => v.kind === "sized" },
    ],
    ...extra,
  }) as unknown as AnyResourceDescriptor;

const draw = (d: AnyResourceDescriptor, onSubmit = vi.fn()) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <CrudForm descriptor={d} mode="create" onSubmit={onSubmit} formId="f" />
        <button type="submit" form="f">
          Save
        </button>
      </QueryClientProvider>
    </MantineProvider>,
  );

describe("a form with fields of the resource's own", () => {
  it("draws a json field that has its own input, and sends the list it holds", async () => {
    const onSubmit = vi.fn();
    draw(described(), onSubmit);
    expect(document.querySelector("[data-labels]")).not.toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Rak Depan" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add label" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].labels).toEqual(["new"]);
  });

  it("leaves a json field with no input of its own out, as before", () => {
    draw(described({ fields: [] }));
    expect(document.querySelector("[data-labels]")).toBeNull();
  });

  it("draws a field only for the answers it belongs to, and does not send it otherwise", async () => {
    const onSubmit = vi.fn();
    draw(described(), onSubmit);
    expect(screen.queryByRole("textbox", { name: "Size" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Rak" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("size");
  });

  it("does not hold the form back on a required field it does not draw", async () => {
    const onSubmit = vi.fn();
    const strict = fields.extend({ size: z.string().min(1) });
    draw(
      described({
        schema: { entity: strict, update: strict.partial(), create: strict.omit({ id: true }) },
      } as Partial<AnyResourceDescriptor>),
      onSubmit,
    );
    expect(screen.queryByRole("textbox", { name: "Size" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Rak" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("size");
  });

  it("fills the address name in from the name until the person types one", async () => {
    draw(described());
    const name = screen.getByRole("textbox", { name: "Name" });
    const slug = screen.getByRole("textbox", { name: "Slug" }) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Rak Depan Toko" } });
    await act(async () => {});
    expect(slug.value).toBe("rak-depan-toko");
    fireEvent.change(slug, { target: { value: "depan" } });
    fireEvent.change(name, { target: { value: "Rak Belakang" } });
    await act(async () => {});
    expect(slug.value).toBe("depan");
  });
});

describe("a text field with a fixed set of answers", () => {
  it("is a choice of them", () => {
    draw(
      described({
        fields: [{ field: "size", options: [{ value: "s", label: "Small" }], when: () => true }],
      }),
    );
    expect(screen.queryByRole("textbox", { name: "Size" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Size" })).toBeTruthy();
  });
});
