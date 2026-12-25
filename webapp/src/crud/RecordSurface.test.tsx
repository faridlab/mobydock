import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { RecordSurface } from "./RecordSurface";
import { registerResources } from "./registry";
import type { AnyResourceDescriptor } from "./types";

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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const ROWS = [
  { id: "1", name: "Alpha", status: "active" },
  { id: "2", name: "Beta", status: "active" },
  { id: "3", name: "Gamma", status: "pending" },
];

/** A descriptor whose ports answer from fixtures — the surface cannot tell. */
function fakeDescriptor() {
  const findAll = vi.fn(async (_q?: unknown, _w?: Record<string, string>) => ({
    data: ROWS,
    total: ROWS.length,
    page: 1,
    limit: 50,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  }));
  const aggregate = vi.fn(async (_spec: unknown, filters: Record<string, string>) => {
    // The facet reads every status present, so the chips have counts to show;
    // a view's tab counts its own filter, so a status filter counts the one row.
    const narrowed = Object.keys(filters).some((k) => k.startsWith("status"));
    return {
      groups: [
        { key: "active", count: 2 },
        { key: "pending", count: 1 },
      ],
      total: { key: null, count: narrowed ? 1 : 3 },
      truncated: false,
    };
  });
  return {
    d: {
      name: "widget",
      label: { singular: "Widget", plural: "Widgets" },
      repository: () => ({ findAll }),
      service: () => ({ aggregate }),
      schema: {
        create: z.object({}),
        update: z.object({}),
        entity: z.object({
          id: z.string(),
          name: z.string(),
          status: z.enum(["active", "pending"]),
        }),
      },
    } as unknown as AnyResourceDescriptor,
    findAll,
  };
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
// The actions column reads `can()` from the auth context; a session with no
// token is unauthenticated-but-rendering, and an empty permission set is
// permissive, so the real provider serves without any network stubbing.
const wrap = ({ children }: { children: ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={qc}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  </MantineProvider>
);

/**
 * A value in the filter popover, read from the DOM: floating-ui measures
 * nothing in jsdom, so an open dropdown still carries display: none and no
 * role query can see it (as in the list toolbar tests).
 */
const filterOption = (text: RegExp) => {
  const el = Array.from(document.querySelectorAll<HTMLElement>("button[aria-pressed]")).find((b) =>
    text.test((b.textContent ?? "").trim()),
  );
  if (!el) throw new Error(`no filter option ${text}`);
  return el;
};

describe("RecordSurface", () => {
  it("renders rows, and the filter popover lists each value with its count", async () => {
    const { d } = fakeDescriptor();
    render(<RecordSurface d={d} />, { wrapper: wrap });
    expect(await screen.findByText("Alpha")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const option = await waitFor(() => filterOption(/^Active\s*2$/));
    expect(option.getAttribute("aria-pressed")).toBe("false");
  });

  it("groups the rows by a status, each group headed by its count from the server", async () => {
    const { d, findAll } = fakeDescriptor();
    // Grouping is chosen in the Display popover; the surface can also open
    // grouped, which is what this drives.
    render(<RecordSurface d={d} defaultGroupBy="status" />, { wrapper: wrap });
    // One heading per group, its count the aggregate's, the largest first.
    const heads = await waitFor(() => {
      const hs = Array.from(document.querySelectorAll<HTMLElement>("button[aria-expanded]")).filter(
        (b) => /\d$/.test((b.textContent ?? "").trim()),
      );
      if (hs.length < 2) throw new Error("no group headings yet");
      return hs;
    });
    expect(heads[0].textContent).toMatch(/Active\s*2/);
    expect(heads[1].textContent).toMatch(/Waiting\s*1/);
    // An open group reads its own rows, narrowed to its value.
    await waitFor(() => {
      const wires = findAll.mock.calls.map((c) => (c[1] ?? {}) as Record<string, string>);
      expect(wires.some((w) => w["status[eq]"] === "active")).toBe(true);
    });
  });

  it("offers a timeline only where the records span dates", async () => {
    const { d } = fakeDescriptor();
    const spans = {
      ...d,
      name: "spans",
      schema: {
        ...d.schema,
        entity: z.object({
          id: z.string(),
          name: z.string(),
          status: z.enum(["active", "pending"]),
          date_start: z.string().date(),
          date_end: z.string().date(),
        }),
      },
    } as unknown as AnyResourceDescriptor;
    const { unmount } = render(<RecordSurface d={spans} />, { wrapper: wrap });
    await screen.findByText("Alpha");
    expect(screen.getByRole("tab", { name: "Timeline" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Calendar" })).toBeTruthy();
    unmount();
    render(<RecordSurface d={d} />, { wrapper: wrap });
    await screen.findByText("Alpha");
    expect(screen.queryByRole("tab", { name: "Timeline" })).toBeNull();
  });

  it("pages by walking, never by page number", async () => {
    const { d: base, findAll } = fakeDescriptor();
    // A name of its own: the query cache is shared across these tests.
    const d = { ...base, name: "pagedwidget" } as unknown as AnyResourceDescriptor;
    // More rows than one page holds: only then is there anything to walk to.
    findAll.mockResolvedValue({
      data: ROWS,
      total: 120,
      page: 1,
      limit: 50,
      totalPages: 3,
      hasNext: true,
      hasPrev: false,
    });
    render(<RecordSurface d={d} />, { wrapper: wrap });
    await screen.findByText("Alpha");
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull(); // Mantine Pagination renders one
  });

  it("draws no footer when every row fits on one page", async () => {
    const { d } = fakeDescriptor();
    render(<RecordSurface d={d} />, { wrapper: wrap });
    await screen.findByText("Alpha");
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
  });

  it("ticking a value in the filter asks the list for an in-filter", async () => {
    const { d, findAll } = fakeDescriptor();
    render(<RecordSurface d={d} />, { wrapper: wrap });
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(await waitFor(() => filterOption(/^Active\s*2$/)));
    await waitFor(() => {
      const call = findAll.mock.calls.at(-1);
      const wire = (call?.[1] ?? {}) as Record<string, string>;
      expect(wire["status[in]"]).toBe("active");
    });
    // and the filter in force is stated as a removable chip under the toolbar
    expect(await screen.findByRole("button", { name: "Remove the Status filter" })).toBeTruthy();
  });

  it("offers saved views and switching one replaces the facet filters", async () => {
    const { d } = fakeDescriptor();
    render(
      <RecordSurface
        d={d}
        views={[
          {
            id: "open",
            label: "Needs attention",
            filters: [{ field: "status", op: "in", value: "pending" }],
          },
        ]}
      />,
      { wrapper: wrap },
    );
    await screen.findByText("Alpha");
    // Tabs, each counted on the server within its own filters.
    expect(await screen.findByRole("tab", { name: /^All\s?3$/ })).toBeTruthy();
    const tab = await screen.findByRole("tab", { name: /^Needs attention\s?1$/ });
    fireEvent.click(tab);
    expect(tab.getAttribute("aria-selected")).toBe("true");
    // The view's filter is what the Filter button counts, and it is stated
    // as a chip under the toolbar.
    expect(await screen.findByRole("button", { name: "Filter, 1 on" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Remove the Status filter" })).toBeTruthy();
  });
});

describe("RecordSurface with a curated view", () => {
  it("leads with the person, resolved by id for the page, and edits nothing in place", async () => {
    const people = vi.fn(async (_q?: unknown, _w?: Record<string, string>) => ({
      data: [{ id: "e1", first_name: "Rina", last_name: "Kartika", employee_number: "E000001" }],
      total: 1,
      page: 1,
      limit: 1,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    }));
    registerResources([
      {
        name: "employee",
        label: { singular: "Employee", plural: "Employees" },
        repository: () => ({ findAll: people }),
        schema: {
          create: z.object({}),
          update: z.object({}),
          entity: z.object({ id: z.string() }),
        },
      } as unknown as AnyResourceDescriptor,
    ]);
    const claims = vi.fn(async () => ({
      data: [{ id: "c1", employee_id: "e1", amount_total: "50000", currency: "IDR", note: "Taxi" }],
      total: 1,
      page: 1,
      limit: 50,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    }));
    const d = {
      name: "claim",
      label: { singular: "Claim", plural: "Claims" },
      repository: () => ({ findAll: claims }),
      schema: {
        create: z.object({}),
        update: z.object({}),
        entity: z.object({
          id: z.string(),
          employee_id: z.string().uuid(),
          amount_total: z.string(),
          currency: z.string(),
          note: z.string(),
        }),
      },
    } as unknown as AnyResourceDescriptor;

    render(
      <RecordSurface
        d={d}
        view={{ person: { field: "employee_id" }, fields: ["note", "amount_total"] }}
      />,
      { wrapper: wrap },
    );

    // one column for who: the full name with the employee number beneath it
    expect(await screen.findByText("Rina Kartika")).toBeTruthy();
    expect(screen.getByText("E000001")).toBeTruthy();
    // asked for exactly the ids on the page
    const wire = (people.mock.calls.at(-1)?.[1] ?? {}) as Record<string, string>;
    expect(wire["id[in]"]).toBe("e1");
    // the raw id is not a column, and only the named fields follow it
    expect(screen.queryByText("e1")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /currency/i })).toBeNull();
    // a reading, not an editor: no cell offers an in-place edit
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });
});

describe("RecordSurface searching through another resource", () => {
  /** Rows that hold a person's id but not their name, as placements do. */
  function placements(people: { id: string }[]) {
    const findPeople = vi.fn(async () => ({
      data: people,
      total: people.length,
      page: 1,
      limit: 200,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    }));
    registerResources([
      {
        name: "employee",
        label: { singular: "Employee", plural: "Employees" },
        repository: () => ({ findAll: findPeople }),
        schema: {
          create: z.object({}),
          update: z.object({}),
          entity: z.object({ id: z.string() }),
        },
      } as unknown as AnyResourceDescriptor,
    ]);
    const findRows = vi.fn(async (_q?: unknown, _w?: Record<string, string>) => ({
      data: [{ id: "p1", employee_id: "e9", note: "Teknisi" }],
      total: 1,
      page: 1,
      limit: 50,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    }));
    const d = {
      name: "placement",
      label: { singular: "Placement", plural: "Placements" },
      repository: () => ({ findAll: findRows }),
      schema: {
        create: z.object({}),
        update: z.object({}),
        entity: z.object({ id: z.string(), employee_id: z.string(), note: z.string() }),
      },
    } as unknown as AnyResourceDescriptor;
    return { d, findPeople, findRows };
  }

  const type = (text: string) =>
    fireEvent.change(screen.getByPlaceholderText("Find a person"), { target: { value: text } });

  it("matches the text on the person and lists the rows that point at the matches", async () => {
    const { d, findPeople, findRows } = placements([{ id: "e9" }, { id: "e7" }]);
    render(
      <RecordSurface
        d={d}
        bare
        searchAs={{ resource: "employee", field: "employee_id" }}
        searchPlaceholder="Find a person"
      />,
      { wrapper: wrap },
    );
    await screen.findByText("e9");
    // bare: the page above names the views, so the surface draws no "All" chip
    expect(screen.queryByRole("button", { name: /^All/ })).toBeNull();
    type("Rina");
    await waitFor(() => expect(findPeople).toHaveBeenCalled());
    await waitFor(() => {
      const wire = (findRows.mock.calls.at(-1)?.[1] ?? {}) as Record<string, string>;
      expect(wire["employee_id[in]"]).toBe("e9,e7");
    });
  });

  it("filters to nothing when the text matches nobody, rather than showing everyone", async () => {
    const { d, findRows } = placements([]);
    render(
      <RecordSurface
        d={d}
        searchAs={{ resource: "employee", field: "employee_id" }}
        searchPlaceholder="Find a person"
      />,
      { wrapper: wrap },
    );
    await screen.findByText("e9");
    type("nobody");
    await waitFor(() => {
      const wire = (findRows.mock.calls.at(-1)?.[1] ?? {}) as Record<string, string>;
      expect(wire["employee_id[in]"]).toBe("00000000-0000-0000-0000-000000000000");
    });
  });
});
