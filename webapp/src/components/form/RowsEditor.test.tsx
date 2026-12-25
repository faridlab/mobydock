import { MantineProvider } from "@mantine/core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type RowColumn, RowsEditor } from "./RowsEditor";

afterEach(cleanup);

const columns: RowColumn[] = [
  { key: "weight", label: "Up to", half: true },
  { key: "price", label: "Price", half: true },
  { key: "name", label: "Shown as" },
  {
    key: "from",
    label: "From",
    half: true,
    render: (cell) => <input aria-label={cell["aria-label"]} value={cell.value} readOnly />,
  },
  {
    key: "options",
    label: "Kind",
    half: true,
    options: [{ value: "a", label: "A" }],
  },
];

function show(props: Partial<React.ComponentProps<typeof RowsEditor>> = {}) {
  return render(
    <MantineProvider>
      <RowsEditor
        columns={columns}
        rows={[{ weight: "1", price: "2", name: "x", from: "3", options: "a" }]}
        onChange={() => undefined}
        what="tier"
        {...props}
      />
    </MantineProvider>,
  );
}

describe("RowsEditor stacking", () => {
  it("marks half columns, whatever field they hold, so they can share a line when rows stack", () => {
    const { container } = show();
    const halves = Array.from(container.querySelectorAll(".mantine-InputWrapper-root, [data-half]"))
      .filter((el) => el.hasAttribute("data-half"))
      .map((el) => el.querySelector("input, select")?.getAttribute("aria-label"));
    expect(halves).toEqual(["Up to 1", "Price 1", "From 1", "Kind 1"]);
    expect(container.querySelector('[aria-label="Shown as 1"]')?.closest("[data-half]")).toBeNull();
  });

  it("stacks at the narrow width unless the screen asks for the wide one", () => {
    const narrow = show();
    expect(narrow.container.querySelector("[data-stack]")).toBeNull();
    cleanup();
    const wide = show({ stackAt: "wide" });
    expect(wide.container.querySelector("[data-stack]")?.getAttribute("data-stack")).toBe("wide");
  });
});
