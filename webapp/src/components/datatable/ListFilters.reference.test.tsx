import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FilterDef } from "@/crud/listFilters";
import { FilterField } from "./ListFilters";

// The records a reference filter offers, as the target resource's list would answer them.
vi.mock("@/crud/useRelationOptions", () => {
  const found = {
    options: [
      { value: "s1", label: "Promo" },
      { value: "s2", label: "Terlaris" },
    ],
    isLoading: false,
    isFetching: false,
  };
  return {
    useRelationOptions: () => found,
    useRelationSearch: () => ({ ...found, term: "", searchProps: {} }),
  };
});

afterEach(cleanup);

const def = (single: boolean): FilterDef => ({
  field: "showcases.showcase_id",
  label: "Showcase",
  control: "reference",
  relation: { resource: "showcase", labelField: "name" },
  ...(single ? { single: true } : {}),
});

const draw = (d: FilterDef, onChange = vi.fn()) => {
  render(
    <MantineProvider>
      <FilterField def={d} value={undefined} onChange={onChange} resource="product" />
    </MantineProvider>,
  );
  return onChange;
};

describe("a reference filter", () => {
  it("takes one record when the service matches it by equality only, and names it", async () => {
    const onChange = draw(def(true));
    // A single select, not the several-at-once picker the other references get.
    expect(document.querySelector(".mantine-MultiSelect-input")).toBeNull();
    const box = document.querySelector(".mantine-Select-input") as HTMLInputElement;
    expect(box).not.toBeNull();
    await act(async () => {
      fireEvent.focus(box);
      fireEvent.click(box);
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("option", { name: "Terlaris", hidden: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ values: ["s2"], labels: ["Terlaris"] });
  });
});
