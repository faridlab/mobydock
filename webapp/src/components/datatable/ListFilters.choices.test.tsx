import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FilterDef } from "@/crud/listFilters";
import { FilterField } from "./ListFilters";

afterEach(cleanup);

const def = (single: boolean, choices: FilterDef["choices"]): FilterDef => ({
  field: "zone",
  label: "Zone",
  control: "enum",
  choices,
  ...(single ? { single: true } : {}),
});

const draw = (d: FilterDef, onChange = vi.fn()) => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MantineProvider>
        <FilterField def={d} value={undefined} onChange={onChange} resource="parcel" />
      </MantineProvider>
    </QueryClientProvider>,
  );
  return onChange;
};

const pick = async (selector: string, name: string) => {
  const box = document.querySelector(selector) as HTMLInputElement;
  expect(box).not.toBeNull();
  await act(async () => {
    fireEvent.focus(box);
    fireEvent.click(box);
  });
  await act(async () => {
    fireEvent.click(await screen.findByRole("option", { name, hidden: true }));
  });
};

describe("an enum filter whose choices the service keeps", () => {
  it("reads the choices once drawn and takes one of them when it says so", async () => {
    const read = vi.fn(async () => ["east", { value: "west", label: "West wing" }, "east", ""]);
    const onChange = draw(def(true, read));
    expect(read).toHaveBeenCalledTimes(1);
    // A picker, not the fixed tick list an enum of the schema gets.
    expect(document.querySelector(".mantine-Checkbox-input")).toBeNull();
    await pick(".mantine-Select-input", "West wing");
    expect(onChange).toHaveBeenLastCalledWith({ values: ["west"], labels: ["West wing"] });
    // Each value once, and no empty one.
    expect(screen.getAllByRole("option", { hidden: true }).map((o) => o.textContent)).toEqual([
      "east",
      "West wing",
    ]);
  });

  it("takes several at once otherwise", async () => {
    const onChange = draw(def(false, async () => ["east", "west"]));
    await pick(".mantine-MultiSelect-input", "east");
    expect(onChange).toHaveBeenLastCalledWith({ values: ["east"], labels: ["east"] });
  });
});
