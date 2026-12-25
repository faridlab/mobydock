import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  type ChecklistOption,
  ChecklistPicker,
  ImagePreview,
  matchOptions,
  NumberWithUnit,
  RemoveButton,
  type Row,
  RowsEditor,
  togglePreset,
} from "./index";

afterEach(() => {
  cleanup();
  setLocale("en");
});

// `env="test"` turns off what jsdom cannot lay out: the dropdown hiding beside an unmeasured target.
const show = (node: ReactNode) => render(<MantineProvider env="test">{node}</MantineProvider>);

describe("ImagePreview", () => {
  it("shows the image while it loads", () => {
    show(<ImagePreview src="/logo.png" alt="Current logo" />);
    expect(screen.getByRole("img", { name: "Current logo" }).getAttribute("src")).toBe("/logo.png");
  });

  it("turns a broken image into the grey tile, says so, and tells the screen", () => {
    const onBroken = vi.fn();
    show(<ImagePreview src="/gone.png" alt="Current logo" onBroken={onBroken} />);
    fireEvent.error(screen.getByRole("img", { name: "Current logo" }));

    const tile = screen.getByRole("img", { name: "The image could not be loaded" });
    expect(tile.hasAttribute("data-broken")).toBe(true);
    expect(document.querySelector("img")).toBeNull();
    expect(onBroken).toHaveBeenLastCalledWith(true);
  });

  it("speaks the reader's language", () => {
    setLocale("id");
    show(<ImagePreview src="/gone.png" alt="Logo" />);
    fireEvent.error(screen.getByRole("img", { name: "Logo" }));
    expect(screen.getByRole("img", { name: "Gambar tidak bisa dimuat" })).toBeTruthy();
  });

  it("tries a new image again", () => {
    const { rerender } = show(<ImagePreview src="/gone.png" alt="Logo" />);
    fireEvent.error(screen.getByRole("img", { name: "Logo" }));
    rerender(
      <MantineProvider>
        <ImagePreview src="/new.png" alt="Logo" />
      </MantineProvider>,
    );
    expect(screen.getByRole("img", { name: "Logo" }).getAttribute("src")).toBe("/new.png");
  });
});

const fruit: ChecklistOption[] = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
  { value: "c", label: "Cherry", disabled: true, hint: "Taken by Basket 2" },
  { value: "d", label: "Durian" },
];

describe("matchOptions and togglePreset", () => {
  it("finds options by every word typed, ignoring case and accents", () => {
    expect(matchOptions(fruit, "an").map((o) => o.value)).toEqual(["b", "d"]);
    expect(matchOptions(fruit, "  ").map((o) => o.value)).toEqual(["a", "b", "c", "d"]);
    expect(matchOptions([{ value: "x", label: "Café Noir" }], "cafe noir")).toHaveLength(1);
  });

  it("adds a preset's open values, or lets them all go when they are all chosen, never touching a taken one", () => {
    const preset = { label: "Sweet", values: ["a", "b", "c"] };
    expect(togglePreset(["d"], preset, fruit)).toEqual(["d", "a", "b"]);
    expect(togglePreset(["a", "b", "d"], preset, fruit)).toEqual(["d"]);
    expect(togglePreset(["a"], preset, fruit)).toEqual(["a", "b"]);
  });
});

function Harness({ initial = [] as string[] }) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <>
      <output data-testid="value">{value.join(",")}</output>
      <ChecklistPicker
        label="Fruit"
        options={fruit}
        value={value}
        onChange={setValue}
        presets={[{ label: "Sweet", values: ["a", "b", "c"] }]}
      />
    </>
  );
}

describe("ChecklistPicker", () => {
  it("opens from its button and ticks choices as they are pressed", async () => {
    show(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const list = await screen.findByRole("group", { name: "Fruit" });
    fireEvent.click(within(list).getByRole("checkbox", { name: "Banana" }));
    expect(screen.getByTestId("value").textContent).toBe("b");
    expect(screen.getByText("1 chosen")).toBeTruthy();
  });

  it("keeps a taken choice disabled, with where it went", async () => {
    show(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const list = await screen.findByRole("group", { name: "Fruit" });
    const cherry = within(list).getByRole("checkbox", { name: /Cherry/ });
    expect((cherry as HTMLInputElement).disabled).toBe(true);
    expect(within(list).getByText(/Taken by Basket 2/)).toBeTruthy();
  });

  it("narrows the list by the search, and says when nothing matches", async () => {
    show(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const search = await screen.findByRole("textbox", { name: "Search" });
    fireEvent.change(search, { target: { value: "dur" } });
    const list = screen.getByRole("group", { name: "Fruit" });
    expect(
      within(list)
        .getAllByRole("checkbox")
        .map((c) => c.getAttribute("value")),
    ).toEqual(["d"]);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
  });

  it("picks a named set at once, then lets it go", async () => {
    show(<Harness initial={["d"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(await screen.findByRole("button", { name: "Select all Sweet" }));
    expect(screen.getByTestId("value").textContent).toBe("d,a,b");
    fireEvent.click(screen.getByRole("button", { name: "Clear Sweet" }));
    expect(screen.getByTestId("value").textContent).toBe("d");
  });
});

describe("RemoveButton", () => {
  it("is a named button that removes", () => {
    let removed = 0;
    show(<RemoveButton label="Remove tier 2" onClick={() => removed++} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove tier 2" }));
    expect(removed).toBe(1);
  });
});

function Tiers() {
  const [rows, setRows] = useState<Row[]>([{ weight: "5", price: "18000" }]);
  return (
    <>
      <output data-testid="rows">{JSON.stringify(rows)}</output>
      <RowsEditor
        what="tier"
        rows={rows}
        onChange={setRows}
        columns={[
          {
            key: "weight",
            label: "Up to",
            render: (cell) => (
              <NumberWithUnit
                label={cell.label}
                aria-label={cell["aria-label"]}
                classNames={cell.classNames}
                unit="kg"
                value={cell.value === "" ? null : Number(cell.value)}
                onChange={(v) => cell.onChange(v === null ? "" : String(v))}
              />
            ),
          },
          { key: "price", label: "Price" },
        ]}
      />
    </>
  );
}

describe("RowsEditor with a field of a column's own", () => {
  it("draws the column's field, reads the cell into it and writes back what is typed", () => {
    show(<Tiers />);
    const weight = screen.getByRole("textbox", { name: "Up to 1" }) as HTMLInputElement;
    expect(weight.value).toBe("5");
    fireEvent.change(weight, { target: { value: "7" } });
    expect(screen.getByTestId("rows").textContent).toBe(
      JSON.stringify([{ weight: "7", price: "18000" }]),
    );
    // The remove button is the shared one.
    fireEvent.click(screen.getByRole("button", { name: "Remove tier 1" }));
    expect(screen.getByTestId("rows").textContent).toBe("[]");
  });
});
