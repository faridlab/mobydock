import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/toastStore";
import type { NestedCellEdit, NestedChild } from "@/crud/types";
import { ApiError } from "@/lib/api/client";
import { listing } from "@/test/fixtures";
import { CellSurface } from "./celledit/surface";
import { NestedEditableCell } from "./NestedEditableCell";

beforeAll(() => {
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
});

afterEach(() => {
  cleanup();
  useToasts.setState({ toasts: [] });
});

const child: NestedChild = { id: "v-1", label: "Red", price: 5000, stock: 10 };
const row = { id: "p-1" };

const spec = (kind: NestedCellEdit["kind"], key: "price" | "stock", save = vi.fn(async () => {})) =>
  ({ kind, value: (c: NestedChild) => c[key] as number, save }) satisfies NestedCellEdit;

function wrap(ui: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <div data-cell-grid>{ui}</div>
      </MantineProvider>
    </QueryClientProvider>,
  );
}

const cells = (price: NestedCellEdit, stock: NestedCellEdit) => (
  <>
    <NestedEditableCell
      descriptor={listing}
      child={child}
      row={row}
      spec={price}
      field="Price"
      name="Red"
      presenter={<span>price 5000</span>}
    />
    <NestedEditableCell
      descriptor={listing}
      child={child}
      row={row}
      spec={stock}
      field="Stock"
      name="Red"
      presenter={<span>stock 10</span>}
    />
  </>
);

describe("a child's value edited in its cell", () => {
  it("saves through the resource's own call, Tab moves price to stock, and Undo writes it back", async () => {
    const price = spec("money", "price");
    const stock = spec("number", "stock");
    wrap(cells(price, stock));
    fireEvent.click(screen.getByText("price 5000"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "6000" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Tab" });
    expect(price.save).toHaveBeenCalledWith({ child, row, next: 6000, before: 5000 });
    expect((screen.getByRole("textbox") as HTMLInputElement).value, "Tab did not reach stock").toBe(
      "10",
    );

    await waitFor(() => expect(useToasts.getState().toasts[0]?.action?.label).toBe("Undo"));
    expect(useToasts.getState().toasts[0].text).toBe("Price of Red updated");
    await act(async () => useToasts.getState().toasts[0].action?.run());
    expect(price.save).toHaveBeenLastCalledWith({ child, row, next: 5000, before: 6000 });
  });

  it("puts the value back and shows the refusal on the field", async () => {
    const price = spec(
      "money",
      "price",
      vi.fn(async () => {
        throw new ApiError(422, "Invalid", { priceAmount: "Too low" });
      }),
    );
    wrap(cells(price, spec("number", "stock")));
    fireEvent.click(screen.getByText("price 5000"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toBe("Too low");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toMatch(/\b1$/);
  });

  it("shows a locked child's value with the reason and does not edit it", () => {
    wrap(
      <NestedEditableCell
        descriptor={listing}
        child={child}
        row={row}
        spec={{ ...spec("number", "stock"), locked: () => "In several warehouses" }}
        field="Stock"
        name="Red"
        presenter={<span>stock 10</span>}
      />,
    );
    fireEvent.click(screen.getByText("stock 10"));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByTitle("In several warehouses")).toBeTruthy();
  });

  it("does not edit on a phone", () => {
    wrap(
      <CellSurface.Provider value="phone">
        {cells(spec("money", "price"), spec("number", "stock"))}
      </CellSurface.Provider>,
    );
    fireEvent.click(screen.getByText("price 5000"));
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
