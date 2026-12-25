import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { Harness, setWindowWidth, thingColumns, thingGroups } from "@/test/bulkFixture";
import { SaveBar } from "../save/SaveBar";
import { SaveScope } from "../save/SaveScope";
import { BulkEditTable } from "./BulkEditTable";
import { applyChanges as applyChangesTo } from "./bulkEdit";
import { useBulkEditSection } from "./useBulkEditSection";

// A store in Indonesia: rupiah, no minor unit.
vi.mock("@/lib/config", async (original) => ({
  ...(await original<typeof import("@/lib/config")>()),
  LOCALE: "id-ID",
  CURRENCY: "IDR",
}));

afterEach(() => {
  cleanup();
  setWindowWidth(1280);
  vi.restoreAllMocks();
});

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const focus = (label: string) => {
  const el = field(label);
  act(() => el.focus());
  return el;
};
const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(el, { key: k, ...init });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const held = () =>
  JSON.parse(screen.getByTestId("values").textContent ?? "[]") as [
    string,
    number | null,
    number | null,
  ][];
const heldOf = (id: string) =>
  held().find((r) => r[0] === id) as [string, number | null, number | null];

describe("BulkEditTable on a wide screen", () => {
  it("draws a table with a header, a group row over its children, and a lone row on its own", () => {
    render(<Harness />);
    expect(document.querySelector("[data-bulk-layout=table]")).not.toBeNull();
    expect(screen.getByRole("table", { name: "Things" })).toBeTruthy();
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(
      expect.arrayContaining(["Item", "List amount", "Amount", "Off", "Count", "Note"]),
    );
    // The headed group has a row of its own, then its two children.
    const group = document.querySelector("[data-bulk-group=g2]") as HTMLElement;
    expect(group.querySelector("[data-bulk-group-row=g2]")?.textContent).toContain("Beta, 2 items");
    expect(group.querySelectorAll("[data-bulk-row]")).toHaveLength(2);
    expect(group.querySelectorAll("[data-child]")).toHaveLength(2);
    // A group with no header is only its row.
    const lone = document.querySelector("[data-bulk-group=g1]") as HTMLElement;
    expect(lone.querySelector("[data-bulk-group-row]")).toBeNull();
    expect(lone.querySelectorAll("[data-child]")).toHaveLength(0);
  });

  it("uses 32px controls here and never the stacked card form", () => {
    render(<Harness />);
    const root = document.querySelector("[data-bulk-table]") as HTMLElement;
    expect(root.dataset.controlHeight).toBe("32");
    expect(document.querySelector("[data-bulk-card]")).toBeNull();
  });

  it("shows a value as the field holds it, and reads a percent from the amount", () => {
    render(<Harness />);
    expect(field("Amount, Alpha").value.replace(/\s/g, " ")).toBe("Rp 399.000");
    expect(field("Off, Alpha").value).toBe("11%");
    expect(field("Count, Alpha").value).toBe("20");
  });

  it("draws a read-only cell with the column's own render, and a plain dash where a value has nothing", () => {
    render(<Harness />);
    expect(screen.getByText("base 450000")).toBeTruthy();
    // Gamma has no reference, so its percent cannot be typed into: it reads as a dash.
    expect(screen.queryByLabelText("Off, Gamma")).toBeNull();
  });

  describe("keyboard", () => {
    it("moves down the column on ArrowDown, skipping rows with no field there, and up on ArrowUp", () => {
      render(<Harness />);
      const first = focus("Count, Alpha");
      key(first, "ArrowDown");
      expect(document.activeElement).toBe(field("Count, Beta 1"));
      key(document.activeElement as HTMLElement, "ArrowDown");
      expect(document.activeElement).toBe(field("Count, Beta 2"));
      key(document.activeElement as HTMLElement, "ArrowUp");
      expect(document.activeElement).toBe(field("Count, Beta 1"));
    });

    it("moves to the next cell on Tab and the previous on Shift+Tab, within and across rows", () => {
      render(<Harness />);
      const amount = focus("Amount, Alpha");
      key(amount, "Tab");
      expect(document.activeElement).toBe(field("Off, Alpha"));
      key(document.activeElement as HTMLElement, "Tab");
      expect(document.activeElement).toBe(field("Count, Alpha"));
      key(document.activeElement as HTMLElement, "Tab");
      expect(document.activeElement).toBe(field("Note, Alpha"));
      key(document.activeElement as HTMLElement, "Tab");
      expect(document.activeElement).toBe(field("Amount, Beta 1"));
      key(document.activeElement as HTMLElement, "Tab", { shiftKey: true });
      expect(document.activeElement).toBe(field("Note, Alpha"));
    });

    it("lets Tab leave the table from its last cell instead of trapping it", () => {
      render(<Harness />);
      // Gamma has nothing to measure a percent against, so its fields are the amount, the count and the note.
      const before = focus("Note, Beta 2");
      key(before, "Tab");
      expect(document.activeElement).toBe(field("Amount, Gamma"));
      const last = focus("Note, Gamma");
      const notPrevented = fireEvent.keyDown(last, { key: "Tab" });
      expect(notPrevented).toBe(true);
    });

    it("moves down on Enter (and up on Shift+Enter)", () => {
      render(<Harness />);
      const first = focus("Count, Alpha");
      key(first, "Enter");
      expect(document.activeElement).toBe(field("Count, Beta 1"));
      key(document.activeElement as HTMLElement, "Enter", { shiftKey: true });
      expect(document.activeElement).toBe(field("Count, Alpha"));
    });

    it("moves sideways with the arrows only from the edge of the text", () => {
      render(<Harness />);
      const count = focus("Count, Alpha");
      count.setSelectionRange(0, 0);
      key(count, "ArrowLeft");
      expect(document.activeElement).toBe(field("Off, Alpha"));
      const off = field("Off, Alpha");
      off.setSelectionRange(1, 1); // inside "11%": the arrow moves the caret, not the focus
      key(off, "ArrowRight");
      expect(document.activeElement).toBe(off);
      off.setSelectionRange(off.value.length, off.value.length);
      key(off, "ArrowRight");
      expect(document.activeElement).toBe(field("Count, Alpha"));
    });

    it("keeps what was typed, at once, so a save from the keyboard never misses it", () => {
      render(<Harness />);
      const count = focus("Count, Alpha");
      type(count, "35");
      expect(heldOf("Alpha")[2]).toBe(35);
    });

    it("puts a cell back to what it held when it was entered on Escape", () => {
      render(<Harness />);
      const count = focus("Count, Alpha");
      type(count, "35");
      expect(heldOf("Alpha")[2]).toBe(35);
      key(count, "Escape");
      expect(heldOf("Alpha")[2]).toBe(20);
      expect(count.value).toBe("20");
    });

    it("puts the amount back when Escape is pressed in the percent that set it", () => {
      render(<Harness />);
      const off = focus("Off, Alpha");
      type(off, "20");
      expect(heldOf("Alpha")[1]).toBe(360000);
      key(off, "Escape");
      expect(heldOf("Alpha")[1]).toBe(399000);
    });

    it("keeps Escape from reaching a dialog or drawer around the table when it put a value back", () => {
      const close = vi.fn();
      render(
        // biome-ignore lint/a11y/noStaticElementInteractions: stands in for a dialog that closes on Escape.
        <div onKeyDown={close}>
          <Harness />
        </div>,
      );
      const count = focus("Count, Alpha");
      type(count, "35");
      close.mockClear();
      key(count, "Escape");
      expect(close).not.toHaveBeenCalled();
    });

    it("leaves Escape to the dialog around the table when the cell has nothing to put back", () => {
      const close = vi.fn();
      render(
        // biome-ignore lint/a11y/noStaticElementInteractions: stands in for a dialog that closes on Escape.
        <div onKeyDown={close}>
          <Harness />
        </div>,
      );
      key(focus("Count, Alpha"), "Escape");
      expect(close).toHaveBeenCalledTimes(1);
    });

    it("checks the row on Shift+Space, except in a text field where it is a space", () => {
      render(<Harness />);
      const count = focus("Count, Alpha");
      key(count, " ", { shiftKey: true });
      expect((screen.getByLabelText("Select Alpha") as HTMLInputElement).checked).toBe(true);
      const note = focus("Note, Beta 1");
      key(note, " ", { shiftKey: true });
      expect((screen.getByLabelText("Select Beta 1") as HTMLInputElement).checked).toBe(false);
    });
  });

  describe("typing", () => {
    it("calls back each typed value as a change of that cell", () => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} />);
      type(focus("Count, Alpha"), "12");
      expect(onChange).toHaveBeenLastCalledWith([{ rowId: "Alpha", column: "qty", value: 12 }]);
    });

    it("sets the amount from a typed percent through the caller's rule, rounded down to a hundred", () => {
      render(<Harness />);
      type(focus("Off, Beta 1"), "20");
      expect(heldOf("Beta 1")[1]).toBe(1039900);
    });

    it("shows the percent a typed amount works out to once the cell is left", () => {
      render(<Harness />);
      type(focus("Amount, Alpha"), "360000");
      expect(field("Off, Alpha").value).toBe("20%");
    });

    it("keeps a half-typed percent in the field while it has focus, however the amount rounds", () => {
      render(<Harness />);
      const off = focus("Off, Beta 1");
      type(off, "7");
      expect(off.value).toBe("7%");
    });

    it("clears a cell to nothing", () => {
      render(<Harness />);
      type(focus("Count, Alpha"), "");
      expect(heldOf("Alpha")[2]).toBeNull();
    });
  });

  describe("errors and warnings", () => {
    it("puts a per-cell error under that cell only, and rings the field", () => {
      render(<Harness errors={{ "Beta 1.target": "Must be lower than the list amount." }} />);
      const message = screen.getByText("Must be lower than the list amount.");
      const cell = message.closest("td") as HTMLElement;
      expect(within(cell).getByLabelText("Amount, Beta 1")).toBeTruthy();
      expect(screen.getAllByText("Must be lower than the list amount.")).toHaveLength(1);
      const input = field("Amount, Beta 1");
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")).toBe(message.id);
      expect(field("Amount, Alpha").getAttribute("aria-invalid")).toBeNull();
    });

    it("puts a warning under its cell without calling it invalid", () => {
      render(<Harness warnings={{ "Alpha.qty": "More than you have." }} />);
      const note = screen.getByText("More than you have.");
      expect(field("Count, Alpha").getAttribute("aria-invalid")).toBeNull();
      expect(field("Count, Alpha").getAttribute("aria-describedby")).toBe(note.id);
      expect((note.closest("td") as HTMLElement).contains(field("Count, Alpha"))).toBe(true);
    });

    it("shows an error in preference to a warning on the same cell", () => {
      render(<Harness errors={{ "Alpha.qty": "No." }} warnings={{ "Alpha.qty": "Careful." }} />);
      expect(screen.getByText("No.")).toBeTruthy();
      expect(screen.queryByText("Careful.")).toBeNull();
    });
  });

  describe("selection", () => {
    it("checks one row and says how many are checked, with the caller's bulk actions beside it", () => {
      render(<Harness />);
      expect(document.querySelector("[data-bulk-selection]")).toBeNull();
      fireEvent.click(screen.getByLabelText("Select Alpha"));
      const strip = document.querySelector("[data-bulk-selection]") as HTMLElement;
      expect(strip.textContent).toContain("1 selected");
    });

    it("checks every child of a group from its header, and shows a half-checked header", () => {
      render(<Harness />);
      const header = screen.getByLabelText("Select all in Beta") as HTMLInputElement;
      fireEvent.click(header);
      expect((screen.getByLabelText("Select Beta 1") as HTMLInputElement).checked).toBe(true);
      expect((screen.getByLabelText("Select Beta 2") as HTMLInputElement).checked).toBe(true);
      expect((screen.getByLabelText("Select Alpha") as HTMLInputElement).checked).toBe(false);
      fireEvent.click(screen.getByLabelText("Select Beta 2"));
      expect(header.indeterminate).toBe(true);
    });

    it("checks every row from the header and clears them again", () => {
      render(<Harness />);
      fireEvent.click(screen.getByLabelText("Select all rows"));
      expect(document.querySelector("[data-bulk-selection]")?.textContent).toContain("4 selected");
      fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
      expect(document.querySelector("[data-bulk-selection]")).toBeNull();
    });

    it("has no checkboxes when the screen holds no selection", () => {
      render(<Harness withSelection={false} />);
      expect(screen.queryByLabelText("Select Alpha")).toBeNull();
    });
  });

  describe("removing", () => {
    it("calls back the row, with its group, from the row's own remove button", () => {
      const onRemoveRow = vi.fn();
      render(<Harness onRemoveRow={onRemoveRow} onRemoveGroup={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Remove Beta 2" }));
      expect(onRemoveRow).toHaveBeenCalledWith("Beta 2", "g2");
    });

    it("calls back the group from its header's remove button", () => {
      const onRemoveGroup = vi.fn();
      render(<Harness onRemoveGroup={onRemoveGroup} />);
      fireEvent.click(screen.getByRole("button", { name: "Remove Beta" }));
      expect(onRemoveGroup).toHaveBeenCalledWith("g2");
    });

    it("lets a lone row's cross remove its group when the screen only handles groups", () => {
      const onRemoveGroup = vi.fn();
      render(<Harness onRemoveGroup={onRemoveGroup} />);
      fireEvent.click(screen.getByRole("button", { name: "Remove Alpha" }));
      expect(onRemoveGroup).toHaveBeenCalledWith("g1");
    });

    it("draws no remove buttons when the screen handles none", () => {
      render(<Harness />);
      expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    });
  });

  it("says so while there are no rows", () => {
    render(<Harness initial={[]} />);
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
  });

  it("speaks Indonesian, with kamu and never Anda", () => {
    setLocale("id");
    render(<Harness withQuickFill />);
    expect(screen.getByLabelText("Pilih Alpha")).toBeTruthy();
    expect(screen.getByText("Isi cepat")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bAnda\b/);
  });
});

describe("BulkEditTable on a phone", () => {
  it("stacks each group into a card of labelled fields, and draws no table", () => {
    setWindowWidth(375);
    render(<Harness />);
    expect(document.querySelector("[data-bulk-layout=stacked]")).not.toBeNull();
    expect(document.querySelector("[data-bulk-layout=table]")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
    // One card per group; the headed one holds both its rows.
    expect(document.querySelectorAll("[data-bulk-card]")).toHaveLength(3);
    const beta = document.querySelector("[data-bulk-card=g2]") as HTMLElement;
    expect(beta.querySelectorAll("[data-bulk-row]")).toHaveLength(2);
    expect(beta.textContent).toContain("Beta, 2 items");
  });

  it("labels every field, visibly, and keeps the lead and detail lines in the card", () => {
    setWindowWidth(375);
    render(<Harness />);
    const alpha = document.querySelector("[data-bulk-row=Alpha]") as HTMLElement;
    for (const label of ["Amount", "Off", "Count", "Note"]) {
      const labelled = within(alpha).getByText(label, { selector: "label" });
      expect(
        alpha.querySelector(`#${CSS.escape(labelled.getAttribute("for") as string)}`),
      ).not.toBeNull();
    }
    // The first read-only column leads the card; the next ones are detail lines.
    expect(within(alpha).getByText("Alpha")).toBeTruthy();
    expect(within(alpha).getByText("base 450000")).toBeTruthy();
  });

  it("makes every control 44px tall, where the table's are 32px", () => {
    setWindowWidth(375);
    render(<Harness />);
    const root = document.querySelector("[data-bulk-table]") as HTMLElement;
    expect(root.dataset.controlHeight).toBe("44");
    expect(root.style.getPropertyValue("--bulk-control")).toBe("44px");
  });

  it("types into the same fields and keeps the keyboard moves", () => {
    setWindowWidth(375);
    render(<Harness />);
    const count = focus("Count, Alpha");
    type(count, "8");
    expect(heldOf("Alpha")[2]).toBe(8);
    key(count, "ArrowDown");
    expect(document.activeElement).toBe(field("Count, Beta 1"));
  });

  it("puts an error under its field in the card", () => {
    setWindowWidth(375);
    render(<Harness errors={{ "Beta 2.qty": "Count must be a whole number." }} />);
    const message = screen.getByText("Count must be a whole number.");
    expect((message.closest("[data-bulk-row]") as HTMLElement).dataset.bulkRow).toBe("Beta 2");
  });

  it("checks rows and removes them from the card as on the table", () => {
    setWindowWidth(375);
    const onRemoveRow = vi.fn();
    render(<Harness onRemoveRow={onRemoveRow} />);
    fireEvent.click(screen.getByLabelText("Select Alpha"));
    expect(document.querySelector("[data-bulk-selection]")?.textContent).toContain("1 selected");
    fireEvent.click(screen.getByRole("button", { name: "Remove Alpha" }));
    expect(onRemoveRow).toHaveBeenCalledWith("Alpha", "g1");
  });

  it("lets only the lead of a card's first line grow, so a remove cross keeps the size of its icon", () => {
    setWindowWidth(375);
    // No checkboxes: the first line holds the lead and the cross, and the cross is the second child.
    render(<Harness withSelection={false} onRemoveRow={vi.fn()} />);
    const cross = screen.getByRole("button", { name: "Remove Alpha" });
    const head = cross.parentElement as HTMLElement;
    const [lead, last] = Array.from(head.children) as HTMLElement[];
    expect(last).toBe(cross);
    expect(lead.className).toMatch(/cardLead/);
    expect(cross.className).not.toMatch(/cardLead/);

    // A headed group's first line: its header is the lead, in the same place, with or without a checkbox.
    const headed = (document.querySelector("[data-bulk-card=g2]") as HTMLElement)
      .firstElementChild as HTMLElement;
    expect((Array.from(headed.children) as HTMLElement[])[0].className).toMatch(/cardLead/);
  });

  it("follows the table's own width once it is measured, not the window's", () => {
    setWindowWidth(1280);
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 420 } as DOMRect);
    render(<Harness />);
    expect(document.querySelector("[data-bulk-layout=stacked]")).not.toBeNull();
    rect.mockReturnValue({ width: 900 } as DOMRect);
    cleanup();
    render(<Harness />);
    expect(document.querySelector("[data-bulk-layout=table]")).not.toBeNull();
  });
});

describe("useBulkEditSection", () => {
  function Screen() {
    return (
      <MantineProvider>
        <ModalsProvider>
          <SaveScope>
            <Inner />
            <SaveBar />
          </SaveScope>
        </ModalsProvider>
      </MantineProvider>
    );
  }
  function Inner() {
    const [groups, setGroups] = useState(() => thingGroups());
    useBulkEditSection({
      id: "table",
      groups,
      columns: thingColumns,
      save: async () => {},
      reset: () => setGroups(thingGroups()),
    });
    return (
      <BulkEditTable
        columns={thingColumns}
        groups={groups}
        onChange={(changes) => setGroups((now) => applyChangesTo(now, changes))}
      />
    );
  }

  it("counts the changed rows into the save bar, and goes away when a value is put back", () => {
    render(<Screen />);
    expect(screen.queryByText(/unsaved change/)).toBeNull();
    type(focus("Count, Alpha"), "21");
    type(focus("Note, Alpha"), "x");
    type(focus("Count, Beta 1"), "11");
    expect(screen.getByText("2 unsaved changes")).toBeTruthy();
    type(focus("Count, Beta 1"), "10");
    expect(screen.getByText("1 unsaved change")).toBeTruthy();
  });
});
