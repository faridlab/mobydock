import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/toastStore";
import type { AnyResourceDescriptor } from "@/crud/types";
import { ApiError } from "@/lib/api/client";
import { resetTimezone, setTimezone } from "@/lib/format";
import { setLocale } from "@/lib/i18n";
import { listing } from "@/test/fixtures";

beforeAll(() => {
  // Mantine reads matchMedia during render; jsdom doesn't provide it.
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  // The long-text editor resizes itself when fonts load; jsdom has no font set.
  if (!document.fonts) {
    Object.defineProperty(document, "fonts", {
      value: { addEventListener() {}, removeEventListener() {} },
      configurable: true,
    });
  }
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

// The PATCH itself is mocked; everything around it (the cache, the journal, the toast) is real.
const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/crud/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/hooks")>()),
  useResourcePatch: () => ({ mutateAsync, isPending: false }),
}));

import { EditableCell, type EditableCellProps } from "./EditableCell";

const ROW = { id: "row-1", name: "old", note: "first line", stock: 4, visible: false };
const LIST_KEY = ["listing", "list", {}];

/** The listing fixture, able to read a record back (what Undo checks before it writes). */
const descriptor = {
  ...listing,
  repository: () => ({ findById: async () => current }),
} as unknown as AnyResourceDescriptor;
let current: Record<string, unknown> = ROW;

function setup(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(LIST_KEY, { data: [{ ...ROW }] });
  const view = render(
    <QueryClientProvider client={qc}>
      <MantineProvider>{ui}</MantineProvider>
    </QueryClientProvider>,
  );
  return { qc, ...view };
}

const cell = (over: Partial<EditableCellProps> = {}) => (
  <EditableCell
    descriptor={descriptor}
    field="name"
    kind="string"
    rowId="row-1"
    value="old"
    presenter={<span>{String(over.value ?? "old")}</span>}
    row={ROW}
    {...over}
  />
);

const cachedName = (qc: QueryClient) =>
  (qc.getQueryData(LIST_KEY) as { data: { name: string }[] }).data[0].name;

afterEach(() => {
  cleanup();
  useToasts.setState({ toasts: [] });
});

describe("EditableCell", () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    mutateAsync.mockResolvedValue({});
    current = ROW;
  });

  it("is a focusable button that Enter or F2 opens", () => {
    setup(cell());
    const opener = screen.getByRole("button", { name: "Edit Name" });
    expect(opener.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(opener, { key: "F2" });
    expect(screen.getByRole("textbox")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Edit Name" }), { key: "Enter" });
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("Enter saves the one field, and the cell shows the new value before the server answers", async () => {
    let answer: (v: unknown) => void = () => {};
    mutateAsync.mockReturnValue(new Promise((r) => (answer = r)));
    const { qc } = setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "new" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(mutateAsync).toHaveBeenCalledWith({ id: "row-1", body: { name: "new" } });
    expect(cachedName(qc), "the cache was not patched before the request").toBe("new");
    expect(screen.queryByRole("textbox")).toBeNull();
    await act(async () => answer({}));
  });

  it("keeps the cell's footprint while editing, so the column cannot reflow", () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    const held = screen.getByText("old").closest("[aria-hidden]") as HTMLElement | null;
    expect(held, "the presenter was removed instead of held").toBeTruthy();
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("Escape puts the value back without saving", () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("old")).toBeTruthy();
  });

  it("does not save a value left as it was", () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  describe("Tab", () => {
    const grid = () => (
      <div data-cell-grid>
        {cell({ field: "name", value: "a", presenter: <span>cell a</span> })}
        {cell({ field: "note", value: "b", presenter: <span>cell b</span> })}
        {cell({ field: "code", value: "c", presenter: <span>cell c</span> })}
      </div>
    );

    it("saves and opens the next editable cell", () => {
      setup(grid());
      fireEvent.click(screen.getByText("cell a"));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "a2" } });
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Tab" });
      expect(mutateAsync).toHaveBeenCalledWith({ id: "row-1", body: { name: "a2" } });
      const open = screen.getByRole("textbox") as HTMLInputElement;
      expect(open.value, "Tab did not open the next cell").toBe("b");
    });

    it("Shift+Tab opens the previous one", () => {
      setup(grid());
      fireEvent.click(screen.getByText("cell c"));
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Tab", shiftKey: true });
      expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("b");
    });
  });

  it.each([
    ["string", "name", "old", "new"],
    ["text", "note", "first line", "second"],
    ["number", "stock", 4, "9"],
  ] as const)("leaving a %s editor saves it", async (kind, field, value, typed) => {
    setup(cell({ kind, field, value, presenter: <span>shown</span> }));
    fireEvent.click(screen.getByText("shown"));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: typed } });
    fireEvent.blur(box);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("leaving a select closes it the same way, saving nothing when nothing was chosen", () => {
    setup(
      cell({
        kind: "enum",
        field: "kind",
        value: "simple",
        enumValues: ["simple", "bundle"],
        presenter: <span>Simple</span>,
      }),
    );
    fireEvent.click(screen.getByText("Simple"));
    const input = document.querySelector("[data-cell-editor] input") as HTMLInputElement;
    fireEvent.blur(input);
    expect(document.querySelector("[data-cell-editor] input")).toBeNull();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("a required select offers no clear button", () => {
    setup(
      cell({
        kind: "enum",
        field: "kind",
        value: "simple",
        enumValues: ["simple", "bundle"],
        meta: { name: "kind", kind: "enum", required: true, enumValues: ["simple", "bundle"] },
        presenter: <span>Simple</span>,
      }),
    );
    fireEvent.click(screen.getByText("Simple"));
    expect(document.querySelector("[data-cell-editor] button[aria-label]")).toBeNull();
  });

  it("long text: Enter writes a new line, Ctrl/Cmd+Enter saves", () => {
    setup(cell({ kind: "text", field: "note", value: "first line", presenter: <span>note</span> }));
    fireEvent.click(screen.getByText("note"));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "first line\nsecond" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(mutateAsync).toHaveBeenCalledWith({
      id: "row-1",
      body: { note: "first line\nsecond" },
    });
  });

  it("a refused save puts the value back and shows the reason on the field", async () => {
    mutateAsync.mockRejectedValue(
      new ApiError(422, "Invalid data", { name: "That name is taken" }),
    );
    const { qc } = setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "taken" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(cachedName(qc)).toBe("taken");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("That name is taken");
    expect(cachedName(qc), "the cache was not rolled back").toBe("old");
    const box = screen.getByRole("textbox") as HTMLInputElement;
    expect(box.value, "the editor did not reopen on what was typed").toBe("taken");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    // Nothing about it in a toast: the field says it.
    expect(useToasts.getState().toasts).toHaveLength(0);
  });

  it("a value the schema refuses keeps the editor open with the reason, and sends nothing", () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x".repeat(41) } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("words that refusal in the language of the screen", () => {
    for (const [locale, words] of [
      ["id", "Kolom ini maksimal 40 karakter"],
      ["en", "This field must be at most 40 characters"],
    ] as const) {
      setLocale(locale);
      const { unmount } = setup(cell());
      fireEvent.click(screen.getByText("old"));
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "x".repeat(41) } });
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
      expect(screen.getByRole("alert").textContent).toBe(words);
      unmount();
      cleanup();
    }
    setLocale("en");
  });

  it("the toast's Undo puts the value back", async () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "new" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    const toast = useToasts.getState().toasts[0];
    expect(toast.text).toBe("Name updated");
    expect(toast.action?.label).toBe("Undo");

    current = { ...ROW, name: "new" };
    await act(async () => toast.action?.run());
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2));
    expect(mutateAsync.mock.calls[1][0]).toEqual({ id: "row-1", body: { name: "old" } });
  });

  describe("a yes/no field", () => {
    const flag = () =>
      cell({ kind: "boolean", field: "visible", value: false, presenter: <span>No</span> });

    it("is a switch that saves when flipped, with Undo in the toast", async () => {
      const { qc } = setup(flag());
      const toggle = screen.getByRole("switch", { name: "Visible" });
      fireEvent.click(toggle);
      expect(mutateAsync).toHaveBeenCalledWith({ id: "row-1", body: { visible: true } });
      expect((qc.getQueryData(LIST_KEY) as { data: { visible: boolean }[] }).data[0].visible).toBe(
        true,
      );
      await waitFor(() => expect(useToasts.getState().toasts[0]?.action?.label).toBe("Undo"));
    });

    it("flips back when the save is refused", async () => {
      mutateAsync.mockRejectedValue(new ApiError(403, "Not allowed"));
      const { qc } = setup(flag());
      fireEvent.click(screen.getByRole("switch", { name: "Visible" }));
      await screen.findByText("Not allowed");
      expect((qc.getQueryData(LIST_KEY) as { data: { visible: boolean }[] }).data[0].visible).toBe(
        false,
      );
    });
  });

  it("edits a basis-points rate as the percent it is, and saves basis points", () => {
    setup(cell({ kind: "number", field: "rate_bps", value: 1250, presenter: <span>rate</span> }));
    fireEvent.click(screen.getByText("rate"));
    const box = screen.getByRole("textbox") as HTMLInputElement;
    expect(box.value).toBe("12.5%");
    fireEvent.change(box, { target: { value: "7.25%" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(mutateAsync).toHaveBeenCalledWith({ id: "row-1", body: { rate_bps: 725 } });
  });

  it("edits a time in the store's zone, labelled with it", () => {
    setTimezone("Asia/Jakarta");
    try {
      setup(
        cell({
          kind: "date",
          field: "starts_at",
          value: "2026-09-30T08:15:00.000Z",
          meta: { name: "starts_at", kind: "date", required: false, dateOnly: false },
          presenter: <span>stamp</span>,
        }),
      );
      fireEvent.click(screen.getByText("stamp"));
      expect(document.querySelector("[data-cell-editor] [data-zone]")?.textContent).toBe("WIB");
      // 08:15 UTC is 15:15 in Jakarta.
      expect(document.querySelector("[data-cell-editor]")?.textContent).toContain("15:15");
    } finally {
      resetTimezone();
    }
  });

  it("opens a dialog for a picture field, with its words translated", () => {
    setup(
      cell({
        kind: "string",
        field: "photo_url",
        mode: "dialog",
        value: "a.jpg",
        meta: { name: "photo_url", kind: "string", required: false },
        presenter: <span>pic</span>,
      }),
    );
    fireEvent.click(screen.getByText("pic"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/^Edit Photo/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("hands a custom editor the frame: its draft, its keys and its errors", async () => {
    mutateAsync.mockRejectedValue(new ApiError(422, "Invalid", { name: "Too short" }));
    const Custom = ({ draft, setDraft }: { draft: unknown; setDraft: (v: unknown) => void }) => (
      <input
        aria-label="custom"
        value={String(draft ?? "")}
        onChange={(e) => setDraft(e.target.value)}
      />
    );
    setup(cell({ editor: { component: Custom } }));
    fireEvent.click(screen.getByText("old"));
    const box = screen.getByRole("textbox", { name: "custom" });
    fireEvent.change(box, { target: { value: "ab" } });
    // Enter is the frame's, not the custom editor's: it saves.
    fireEvent.keyDown(box, { key: "Enter" });
    expect(mutateAsync).toHaveBeenCalledWith({ id: "row-1", body: { name: "ab" } });
    expect((await screen.findByRole("alert")).textContent).toBe("Too short");
  });

  it("marks every kind of editor so the row can tell it from its own cells", () => {
    setup(cell());
    fireEvent.click(screen.getByText("old"));
    expect(screen.getByRole("textbox").closest("[data-cell-editor]")).toBeTruthy();
  });

  it.each([
    ["string", "textbox"],
    ["text", "textbox"],
  ] as const)("gives a %s editor an empty string, not null, for a missing value", (kind, role) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    setup(cell({ kind, value: null, presenter: <span>none</span> }));
    fireEvent.click(screen.getByText("none"));
    expect((screen.getByRole(role) as HTMLInputElement).value).toBe("");
    const warned = error.mock.calls.some((c) => String(c[0]).includes("should not be null"));
    error.mockRestore();
    expect(warned, "React warned about a null value").toBe(false);
  });
});
