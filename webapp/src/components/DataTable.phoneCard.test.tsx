import { readFileSync } from "node:fs";
import path from "node:path";
import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "./DataTable";
import { RowActionsMenu } from "./datatable/RowActionsMenu";

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ can: () => true }) }));

/**
 * A phone card gives the record's name the head's width: every row action sits behind one ⋮ whatever the list's
 * look, the row's edit button moves under the values, and a card offers one way to edit, not a sheet button and a
 * pencil. A resource can keep a value on every card beside the two that matter most (`meta.phone`).
 */

type Row = { id: string; name: string; a: string; b: string; c: string; status: string };
const ROW: Row = { id: "r-1", name: "Drill", a: "alpha", b: "bravo", c: "—", status: "Active" };

const handlers = { onView: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };

function columns(
  opts: { values?: boolean; phoneC?: boolean; all?: boolean } = {},
): ColumnDef<Row, unknown>[] {
  const value = (id: "a" | "b" | "c", phone = false): ColumnDef<Row, unknown> => ({
    id,
    header: id.toUpperCase(),
    accessorFn: (r) => r[id],
    meta: { priority: 1, ...(phone ? { phone: true } : {}) },
    cell: ({ row }) => <span>{id === "c" ? "charlie" : row.original[id]}</span>,
  });
  return [
    { id: "name", header: "Name", meta: { role: "title" }, cell: ({ row }) => row.original.name },
    ...(opts.values === false ? [] : [value("a"), value("b"), value("c", opts.phoneC)]),
    {
      id: "status",
      header: "Status",
      meta: { role: "status" },
      cell: ({ row }) => <span>{row.original.status}</span>,
    },
    {
      id: "__actions",
      header: "",
      cell: ({ row }) => <RowActionsMenu row={row.original} handlers={handlers} look="icons" />,
    },
  ];
}

function table(
  opts: {
    values?: boolean;
    phoneC?: boolean;
    all?: boolean;
    edit?: () => void;
    aside?: string[];
    asked?: string[];
    fourth?: boolean;
  } = {},
) {
  render(
    <MantineProvider>
      <DataTable<Row>
        data={[ROW]}
        columns={opts.fourth ? withFourth(columns(opts)) : columns(opts)}
        totalRows={1}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPaginationChange={() => {}}
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        onRowClick={vi.fn()}
        withOptionsMenu={false}
        phoneValues={opts.all ? "all" : undefined}
        phoneAside={new Set(opts.aside)}
        phoneAsked={new Set(opts.asked)}
        rowEdit={opts.edit ? { label: "Sheet", can: () => true, open: opts.edit } : undefined}
      />
    </MantineProvider>,
  );
}

/** A third value with something in it, which the card's two leave off. */
function withFourth(all: ColumnDef<Row, unknown>[]): ColumnDef<Row, unknown>[] {
  const fourth: ColumnDef<Row, unknown> = {
    id: "d",
    header: "D",
    accessorFn: () => "delta",
    meta: { priority: 2 },
    cell: () => <span>delta</span>,
  };
  return [...all.slice(0, -2), fourth, ...all.slice(-2)];
}

const head = () => document.querySelector(".bb-phone-head") as HTMLElement;
const menuItems = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Row actions" }));
  await screen.findByText("View");
  return Array.from(document.querySelectorAll('[role="menuitem"]')).map((i) => i.textContent);
};

beforeEach(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("max-width"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe("a phone card's actions", () => {
  it("are all behind one ⋮ in the head, even where the list draws them as icons", async () => {
    table();
    expect(document.querySelector("[data-phone-row]"), "not drawn as phone rows").toBeTruthy();
    expect(head().querySelectorAll("button")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(await menuItems()).toEqual(["View", "Edit", "Delete"]);
  });

  it("offer one way to edit: the row's edit button under the values, and no Edit in the menu", async () => {
    const edit = vi.fn();
    table({ edit });
    const button = document.querySelector("[data-phone-edit]") as HTMLElement;
    expect(button).toBeTruthy();
    expect(head().contains(button), "the edit button squeezes the name in the head").toBe(false);
    expect(button.closest("[data-phone-actions]")).toBeTruthy();
    fireEvent.click(button);
    expect(edit).toHaveBeenCalledWith(ROW);
    expect(await menuItems()).toEqual(["View", "Delete"]);
  });

  it("keep the edit button on the status's line when the card has no values to show", () => {
    table({ values: false, edit: vi.fn() });
    const button = document.querySelector("[data-phone-edit]") as HTMLElement;
    expect(button.closest("[data-phone-meta]")).toBeTruthy();
    expect(document.querySelector("[data-phone-actions]")).toBeNull();
  });
});

describe("a phone card's values", () => {
  it("are the two that matter most without the option", () => {
    table();
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByText("bravo")).toBeTruthy();
    expect(screen.queryByText("charlie")).toBeNull();
  });

  it("keep a value the resource marks for every card, whose cell draws more than its empty text", () => {
    table({ phoneC: true });
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByText("bravo")).toBeTruthy();
    expect(screen.getByText("charlie")).toBeTruthy();
  });
});

describe("a phone card's status", () => {
  it("shares the values' line while the card carries the two that matter most", () => {
    table();
    const meta = document.querySelector("[data-phone-meta]") as HTMLElement;
    expect(meta.querySelector(".bb-phone-status")?.textContent).toBe("Active");
    expect(document.querySelector("[data-phone-status-row]")).toBeNull();
  });

  it("takes a line of its own, under the name, once the card carries more values than that", () => {
    table({ all: true, phoneC: true });
    const row = document.querySelector("[data-phone-row]") as HTMLElement;
    const own = row.querySelector("[data-phone-status-row]") as HTMLElement;
    expect(own.textContent).toBe("Active");
    // Between the head and the values, so the values keep the card's whole width.
    expect(own.previousElementSibling).toBe(head());
    expect(own.nextElementSibling).toBe(row.querySelector("[data-phone-meta]"));
    expect(row.querySelector("[data-phone-meta] .bb-phone-status")).toBeNull();
  });
});

describe("a phone card's value style", () => {
  const css = readFileSync(path.join(import.meta.dirname, "theme", "tokens.css"), "utf8");
  const rule = (selector: string) =>
    [...css.matchAll(/(^|\n)([^{}\n]+)\{([^}]*)\}/g)]
      .filter((m) => m[2].split(",").some((s) => s.trim() === selector))
      .map((m) => m[3])
      .join("\n");

  it("moves a long status under the values rather than squeezing them until a date is cut", () => {
    // The values take their own width first; a pill that does not fit beside them wraps to the next line.
    expect(rule(".bb-phone-meta")).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(".bb-phone-values")).toMatch(/flex:\s*1 1 auto/);
  });

  it("wraps a value at its words rather than holding it on one line to be clipped", () => {
    // A cell may draw a bare text node (a code, a date, an amount): no rule on an element inside can wrap it.
    expect(rule(".bb-phone-value")).not.toMatch(/white-space:\s*nowrap/);
    expect(rule(".bb-phone-value")).toMatch(/white-space:\s*normal/);
  });

  it("breaks inside a word only when the word alone is wider than the card", () => {
    expect(rule(".bb-phone-value")).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("keeps a label on one line beside its value", () => {
    expect(rule(".bb-phone-label")).toMatch(/white-space:\s*nowrap/);
  });
});

describe("a column a person switched on, on a phone card", () => {
  const values = () =>
    [...document.querySelectorAll("[data-phone-meta] .bb-phone-value")].map((e) => e.textContent);
  const named = () =>
    [...document.querySelectorAll("[data-phone-named] .bb-phone-value")].map((e) => e.textContent);

  it("leaves the card as it is while nothing is switched on", () => {
    table();
    expect(values()).toEqual(["Aalpha", "Bbravo"]);
    expect(document.querySelector("[data-phone-named]")).toBeNull();
  });

  it("is written under the values with its name, and takes no value's place", () => {
    table({ aside: ["a"], asked: ["a"] });
    // `a` starts hidden: the two the card shows are picked from the others, as before it was switched on.
    expect(values()).toEqual(["Bbravo"]);
    expect(named()).toEqual(["A:alpha"]);
  });

  it("is named too when the card's own two values leave it off", () => {
    table({ fourth: true, asked: ["a", "d"] });
    expect(values()).toEqual(["Aalpha", "Bbravo"]);
    // `a` is already on the card, so it is not written twice.
    expect(named()).toEqual(["D:delta"]);
  });

  it("says nothing where the record holds nothing for it", () => {
    table({ aside: ["c"], asked: ["c"] });
    expect(document.querySelector("[data-phone-named]")).toBeNull();
  });
});
