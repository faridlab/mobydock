import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { shelf } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";
import { formLayout, setFormLayout } from "./formLayout";
import s from "./labelLeftForm.module.css";
import type { AnyResourceDescriptor } from "./types";

/** The shared shelf, its fields in two titled sections, with a hint on its name. */
const grouped = {
  ...shelf,
  groups: [
    { title: "Basics", description: "What the shelf is called.", fields: ["name", "parent_id"] },
    { title: "Display", fields: ["is_visible"] },
  ],
  fields: [{ field: "name", hint: "The name people see." }],
} as unknown as AnyResourceDescriptor;

const draw = (descriptor: AnyResourceDescriptor, mode: "create" | "edit" = "create") =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <CrudForm descriptor={descriptor} mode={mode} onSubmit={vi.fn()} formId="f" />
      </QueryClientProvider>
    </MantineProvider>,
  );

beforeEach(() => setFormLayout("label-left"));

afterEach(() => {
  cleanup();
  setFormLayout("stacked");
  setLocale("en");
});

describe("the form layout extension point", () => {
  it("lays forms out stacked unless the product picks another layout", () => {
    setFormLayout("stacked");
    expect(formLayout()).toBe("stacked");
    setFormLayout("label-left");
    expect(formLayout()).toBe("label-left");
    setFormLayout("nonsense" as never);
    expect(formLayout()).toBe("stacked");
  });
});

describe("a label-left form", () => {
  it("draws each section as a card headed by its title and description", () => {
    draw(grouped);
    const basics = screen.getByRole("region", { name: "Basics" });
    expect(within(basics).getByRole("heading", { name: "Basics" })).toBeTruthy();
    expect(within(basics).getByText("What the shelf is called.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Display" })).toBeTruthy();
  });

  it("tags each field required or optional, from the schema", () => {
    draw(grouped);
    const basics = screen.getByRole("region", { name: "Basics" });
    // the name is required by the schema; the parent and the visibility are not
    expect(within(basics).getAllByText("Required")).toHaveLength(1);
    expect(within(basics).getAllByText("Optional")).toHaveLength(1);
    const display = screen.getByRole("region", { name: "Display" });
    expect(within(display).getByText("Optional")).toBeTruthy();
  });

  it("puts the field's hint beside it, under the label, and keeps the input named for a screen reader", () => {
    draw(grouped);
    expect(screen.getByText("The name people see.")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /Name/ })).toBeTruthy();
  });

  it("speaks the tags in the screen's language", () => {
    setLocale("id");
    draw(grouped);
    expect(screen.getAllByText("Wajib")).toHaveLength(1);
    expect(screen.getAllByText("Opsional")).toHaveLength(2);
  });

  it("puts a form with no sections in one untitled card", () => {
    const { container } = draw(shelf as unknown as AnyResourceDescriptor);
    expect(container.querySelectorAll("section")).toHaveLength(1);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getAllByText("Required").length).toBeGreaterThan(0);
  });

  it("puts a stacked field's name above it and its input across the card, the others beside", () => {
    draw({
      ...grouped,
      fields: [{ field: "name", hint: "The name people see.", stacked: true }],
    } as unknown as AnyResourceDescriptor);
    const rowOf = (input: HTMLElement) => input.closest(`.${s.row}`) as HTMLElement;
    const name = rowOf(screen.getByRole("textbox", { name: /Name/ }));
    expect(name.classList.contains(s.stacked)).toBe(true);
    // Its name and tag still read beside the input's own hidden label.
    expect(within(name).getByText("Required")).toBeTruthy();
    const others = [...document.querySelectorAll(`.${s.row}`)].filter((r) => r !== name);
    expect(others.length).toBeGreaterThan(0);
    for (const r of others) expect(r.classList.contains(s.stacked)).toBe(false);
  });

  it("leaves the stacked form as it was", () => {
    setFormLayout("stacked");
    const { container } = draw(grouped);
    expect(container.querySelector("section")).toBeNull();
    expect(screen.queryByText("Required")).toBeNull();
  });
});
