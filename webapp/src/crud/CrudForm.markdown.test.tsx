import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { shelf } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";
import type { AnyResourceDescriptor } from "./types";

beforeAll(() => {
  // The growing text box listens for fonts loading; jsdom has no font set.
  if (!("fonts" in document)) {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    });
  }
});
afterEach(cleanup);

/** A shelf with a Markdown body, written in the source editor. */
const fields = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int().min(0),
  body: z.string().optional(),
});
const page = {
  ...shelf,
  schema: { entity: fields, update: fields.partial(), create: fields },
  groups: [{ title: "Content", fields: ["name", { name: "body", input: "markdownSource" }] }],
} as unknown as AnyResourceDescriptor;

const ROW = { id: "s1", name: "Front", position: 3, body: "## Hello\n\n<script>alert(1)</script>" };

describe("a record's Markdown and its place", () => {
  it("reads a Markdown field formatted, with HTML as text, and edits it in a dialog", async () => {
    const onCommit = vi.fn();
    render(
      <MantineProvider>
        <CrudForm descriptor={page} mode="edit" inline initial={ROW} onCommit={onCommit} />
      </MantineProvider>,
    );
    const read = document.querySelector("[data-markdown-field] [data-markdown]") as HTMLElement;
    expect(read.querySelector("h4")?.textContent).toBe("Hello");
    expect(read.querySelector("script")).toBeNull();
    expect(read.textContent).toContain("<script>alert(1)</script>");

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = (await screen.findByRole("textbox", { name: "Body" })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "## Hello again" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(onCommit).toHaveBeenCalledWith("body", { body: "## Hello again" });
  });

  it("reads a field formatted as Markdown the same way, locked where it cannot be written", () => {
    const described = {
      ...shelf,
      schema: { entity: fields, update: fields.partial(), create: fields },
      formats: { body: "markdown" },
      writes: "verbs-only",
    } as unknown as AnyResourceDescriptor;
    render(
      <MantineProvider>
        <CrudForm descriptor={described} mode="edit" inline initial={ROW} />
      </MantineProvider>,
    );
    const read = document.querySelector("[data-markdown-field] [data-markdown]") as HTMLElement;
    expect(read.querySelector("h4")?.textContent).toBe("Hello");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("leaves a place set by dragging out of the form", () => {
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <CrudForm descriptor={shelf} mode="create" />
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(screen.getByRole("textbox", { name: /Name/ })).toBeTruthy();
    expect(screen.queryByLabelText(/Position/)).toBeNull();
  });
});

describe("knowing a Markdown field", () => {
  it("by its pinned input, alone or in a row, or by its format", async () => {
    const { isMarkdownField } = await import("./inputTokens");
    expect(isMarkdownField(page, "body")).toBe(true);
    expect(isMarkdownField(page, "name")).toBe(false);
    const inRow = {
      ...shelf,
      groups: [{ title: "x", fields: [[{ name: "note", input: "markdown" }, "name"]] }],
    };
    expect(isMarkdownField(inRow as unknown as AnyResourceDescriptor, "note")).toBe(true);
    expect(
      isMarkdownField({ ...shelf, formats: { note: "markdown" } } as AnyResourceDescriptor, "note"),
    ).toBe(true);
  });
});
