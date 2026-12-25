import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";

// A table of 150 categories: more than the 100 a page holds. A search matches a name; `id[eq]` reads one row.
const ROWS = Array.from({ length: 150 }, (_, i) => ({ id: `c${i}`, name: `Kategori ${i}` }));
const reads: { search?: string; id?: string }[] = [];
let ignoresId = false;
const findAll = vi.fn(
  async (q: { limit: number; search?: string }, wire?: Record<string, string>) => {
    const id = wire?.["id[eq]"];
    const ids = wire?.["id[in]"]?.split(",");
    reads.push({ search: q.search, id: id ?? wire?.["id[in]"] });
    const term = (q.search ?? "").toLowerCase();
    // A backend that does not filter on `id` (an unlisted column) hands back the first page instead.
    const data = ids
      ? ROWS.filter((r) => ids.includes(r.id))
      : id && !ignoresId
        ? ROWS.filter((r) => r.id === id)
        : ROWS.filter((r) => r.name.toLowerCase().includes(term)).slice(0, q.limit);
    return { data, total: data.length };
  },
);
vi.mock("./registry", () => ({
  getResource: () => ({ name: "category", labelField: "name", repository: () => ({ findAll }) }),
}));

const { renderField } = await import("./fieldRegistry");
const { useRelationOptions } = await import("./useRelationOptions");
const { RelationEditor } = await import("@/components/datatable/filter/RelationEditor");

afterEach(() => {
  cleanup();
  reads.length = 0;
  ignoresId = false;
});

function Harness({ initial }: { initial: string }) {
  const { control } = useForm<Record<string, unknown>>({ defaultValues: { parent_id: initial } });
  return renderField({
    control,
    name: "parent_id",
    label: "Parent",
    meta: { name: "parent_id", kind: "string", required: false },
    relation: { resource: "category", labelField: "name" },
  });
}

const draw = (initial = "") =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MantineProvider env="test">
        <Harness initial={initial} />
      </MantineProvider>
    </QueryClientProvider>,
  );

const box = () => document.querySelector("input.mantine-Select-input") as HTMLInputElement;

describe("a form's relation picker", () => {
  it("finds a row past the first page by searching the service", async () => {
    draw();
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await act(async () => {
      box().focus();
      fireEvent.change(box(), { target: { value: "Kategori 140" } });
    });
    await waitFor(() => expect(reads.map((r) => r.search)).toContain("Kategori 140"));
    expect(await screen.findByRole("option", { name: "Kategori 140", hidden: true })).toBeTruthy();
  });

  it("names a chosen row past the first page, and does not search for its name", async () => {
    draw("c145");
    await waitFor(() => expect(box().value).toBe("Kategori 145"));
    expect(reads.some((r) => r.id === "c145")).toBe(true);
    // Past the 300ms search delay: the name in the box was never sent as a search.
    await new Promise((r) => setTimeout(r, 600));
    expect(reads.every((r) => r.search === undefined)).toBe(true);
  });

  it("never names the chosen row after another row when the backend ignores a filter on id", async () => {
    ignoresId = true;
    draw("c145");
    await waitFor(() => expect(reads.some((r) => r.id === "c145")).toBe(true));
    await new Promise((r) => setTimeout(r, 300));
    expect(box().value).not.toBe("Kategori 0");
  });
});

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MantineProvider env="test">{children}</MantineProvider>
  </QueryClientProvider>
);

describe("relation options with several rows chosen", () => {
  it("names every chosen row past the first page with one read by id", async () => {
    const { result } = renderHook(
      () => useRelationOptions("category", "name", { selected: ["c140", "c145", "c3"] }),
      { wrapper: wrap },
    );
    await waitFor(() =>
      expect(result.current.options.map((o) => o.label)).toEqual(
        expect.arrayContaining(["Kategori 140", "Kategori 145", "Kategori 3"]),
      ),
    );
    // c3 is on the first page; only the two past it are read, together.
    expect(reads.filter((r) => r.id).map((r) => r.id)).toEqual(["c140,c145"]);
  });
});

describe("a column filter on a relation", () => {
  it("finds a row past the first page by searching the service", async () => {
    render(
      <RelationEditor
        meta={{
          kind: "string",
          field: "parent_id",
          relation: { resource: "category", labelField: "name" },
        }}
        onApply={() => {}}
        onClear={() => {}}
      />,
      { wrapper: wrap },
    );
    const input = (await screen.findAllByPlaceholderText(/./)).find(
      (e) => (e as HTMLInputElement).value === "",
    ) as HTMLInputElement;
    await act(async () => {
      input.focus();
      fireEvent.change(input, { target: { value: "Kategori 141" } });
    });
    await waitFor(() => expect(reads.map((r) => r.search)).toContain("Kategori 141"));
    expect(await screen.findByRole("option", { name: "Kategori 141", hidden: true })).toBeTruthy();
  });
});
