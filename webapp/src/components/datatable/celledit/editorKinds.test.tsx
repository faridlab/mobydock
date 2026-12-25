import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";
import { listing } from "@/test/fixtures";

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/crud/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/hooks")>()),
  useResourcePatch: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("@/crud/useRelationOptions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/useRelationOptions")>()),
  useRelationSearch: () => ({
    options: [{ value: "t1", label: "North" }],
    isLoading: false,
    isFetching: false,
    searchProps: {},
  }),
}));

import { EditableCell, type EditableCellProps } from "../EditableCell";

beforeAll(() => {
  // The long-text editor resizes itself when fonts load; jsdom has no font set.
  if (!document.fonts) {
    Object.defineProperty(document, "fonts", {
      value: { addEventListener() {}, removeEventListener() {} },
      configurable: true,
    });
  }
});

afterEach(() => {
  cleanup();
  mutateAsync.mockReset();
});

/** Every built-in editor a kind can open, with a value it holds, and what to type where the kind is typed. */
const EDITORS: [string, Partial<EditableCellProps>, string?][] = [
  ["string", { field: "name", kind: "string", value: "old" }, "new"],
  ["long text", { field: "note", kind: "text", value: "first line" }, "second"],
  ["number", { field: "stock", kind: "number", value: 4 }, "9"],
  ["money", { field: "price_amount", kind: "number", value: 5000 }, "7000"],
  ["percent", { field: "rate_bps", kind: "number", value: 1250 }, "20"],
  ["choice", { field: "state", kind: "enum", value: "a", enumValues: ["a", "b"] }],
  [
    "relation",
    {
      field: "team_id",
      kind: "relation",
      value: "t1",
      relation: { resource: "team", labelField: "name" },
    },
  ],
  ["date", { field: "starts_on", kind: "date", value: "2026-09-30" }],
  [
    "date and time",
    {
      field: "starts_at",
      kind: "date",
      value: "2026-09-30T08:15:00.000Z",
      meta: { name: "starts_at", kind: "date", required: false, dateOnly: false } as FieldMeta,
    },
  ],
];

function open(props: Partial<EditableCellProps>) {
  const rowClick = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider env="test">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: stands for the table row */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: stands for the table row */}
        <div onClick={rowClick}>
          <EditableCell
            descriptor={listing as unknown as AnyResourceDescriptor}
            field="name"
            kind="string"
            rowId="row-1"
            value="old"
            presenter={<span>shown value</span>}
            {...props}
          />
        </div>
      </MantineProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("shown value"));
  const editor = document.querySelector<HTMLElement>("[data-cell-editor]") as HTMLElement;
  const control = document.activeElement as HTMLElement;
  return { editor, control, rowClick };
}

describe.each(EDITORS)("the %s cell editor behaves as the others do", (_, props, typed) => {
  it("takes focus on opening, under the field's name", () => {
    const { editor, control } = open(props);
    expect(editor.contains(control)).toBe(true);
    const opener = `Edit ${control.getAttribute("aria-label") ?? "(no name)"}`;
    fireEvent.keyDown(control, { key: "Escape" });
    expect(screen.getByRole("button", { name: opener })).toBeTruthy();
  });

  it("is closed by Escape without saving, and the cell has focus again", () => {
    const { control } = open(props);
    if (typed) fireEvent.change(control, { target: { value: typed } });
    fireEvent.keyDown(control, { key: "Escape" });
    expect(document.querySelector("[data-cell-editor]")).toBeNull();
    expect(document.activeElement?.getAttribute("role")).toBe("button");
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("keeps a click inside it from reaching the row", () => {
    const { control, rowClick } = open(props);
    fireEvent.click(control);
    expect(rowClick).not.toHaveBeenCalled();
  });
});
