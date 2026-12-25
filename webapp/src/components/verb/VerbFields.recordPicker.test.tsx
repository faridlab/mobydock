import { MantineProvider } from "@mantine/core";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResourceListParams } from "@/crud/hooks";

// Employees found by name: a search matches a first or last name, never the picker's "Name · number" label.
const PEOPLE = [
  { id: "e1", first_name: "Budi", last_name: "Santoso", employee_number: "EMP-001" },
  { id: "e2", first_name: "Ani", last_name: "Lestari", employee_number: "EMP-002" },
];
const searches: (string | undefined)[] = [];
vi.mock("@/crud/registry", () => ({ getResource: () => ({ name: "employee" }) }));
vi.mock("@/crud/hooks", () => ({
  useResourceList: (_d: unknown, p: ResourceListParams) => {
    const byId = p.filters?.find((f) => f.field === "id")?.value;
    if (p.pageSize !== 1) searches.push(p.search);
    const term = (p.search ?? "").toLowerCase();
    const rows = byId
      ? PEOPLE.filter((r) => r.id === byId)
      : PEOPLE.filter((r) => `${r.first_name} ${r.last_name}`.toLowerCase().includes(term));
    return { data: { data: rows }, isFetching: false, error: null };
  },
}));

const { EmployeeInput } = await import("./VerbFields");

afterEach(() => {
  cleanup();
  searches.length = 0;
});

describe("a record picker with a record chosen", () => {
  it("shows its name without searching for it, so the other records stay on offer", async () => {
    render(
      <MantineProvider env="test">
        <EmployeeInput field={{ label: "Employee" }} value="e2" onChange={() => {}} />
      </MantineProvider>,
    );
    const box = document.querySelector("input.mantine-Select-input") as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("Ani Lestari · EMP-002"));
    // Past the 250ms search delay.
    await new Promise((r) => setTimeout(r, 600));
    expect(searches.every((s) => s === undefined)).toBe(true);
  });
});
