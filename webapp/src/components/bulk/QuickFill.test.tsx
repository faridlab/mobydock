import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveBar } from "@/components/save/SaveBar";
import { SaveScope, useSaveSection } from "@/components/save/SaveScope";
import { Harness, setWindowWidth } from "@/test/bulkFixture";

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

const strip = () => document.querySelector("[data-quick-fill]") as HTMLElement;
const quick = (column: string) =>
  within(strip()).getByLabelText(column, { selector: "input" }) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const apply = () => fireEvent.click(within(strip()).getByRole("button", { name: "Apply" }));
const held = () =>
  Object.fromEntries(
    (
      JSON.parse(screen.getByTestId("values").textContent ?? "[]") as [
        string,
        number | null,
        number | null,
      ][]
    ).map(([id, target, qty]) => [id, { target, qty }]),
  );

describe("QuickFill on a wide screen", () => {
  it("is one strip above the table with a field for each column that can be typed into", () => {
    render(<Harness withQuickFill />);
    expect(strip().dataset.quickLayout).toBe("strip");
    expect(within(strip()).getByText("Quick fill")).toBeTruthy();
    for (const label of ["Amount", "Off", "Count", "Note"]) expect(quick(label)).toBeTruthy();
    expect(within(strip()).queryByLabelText("Item")).toBeNull(); // read-only columns have no field
  });

  it("applies nothing until a value is typed", () => {
    render(<Harness withQuickFill />);
    expect(
      (within(strip()).getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    type(quick("Count"), "5");
    expect(
      (within(strip()).getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("puts a value into every row, all rows being the default aim", () => {
    render(<Harness withQuickFill />);
    type(quick("Count"), "5");
    apply();
    for (const id of ["Alpha", "Beta 1", "Beta 2", "Gamma"]) expect(held()[id]?.qty).toBe(5);
    expect(screen.getByText("4 rows filled.")).toBeTruthy();
    // The strip is emptied for the next fill.
    expect(quick("Count").value).toBe("");
  });

  it("aims at the checked rows once some are checked, and back at all rows when none are", () => {
    render(<Harness withQuickFill />);
    expect(within(strip()).getByLabelText("All (4)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Select Beta 1"));
    expect((within(strip()).getByLabelText("Checked (1)") as HTMLInputElement).checked).toBe(true);
    type(quick("Count"), "7");
    apply();
    expect(held()["Beta 1"]?.qty).toBe(7);
    expect(held().Alpha?.qty).toBe(20);
    expect(held()["Beta 2"]?.qty).toBeNull();
    fireEvent.click(screen.getByLabelText("Select Beta 1"));
    expect((within(strip()).getByLabelText("All (4)") as HTMLInputElement).checked).toBe(true);
  });

  it("can be told to fill every row even while some are checked", () => {
    render(<Harness withQuickFill />);
    fireEvent.click(screen.getByLabelText("Select Alpha"));
    fireEvent.click(within(strip()).getByLabelText("All (4)"));
    type(quick("Count"), "3");
    apply();
    expect(held()["Beta 2"]?.qty).toBe(3);
  });

  describe("percent of a reference", () => {
    it("sets each amount to a percent off its own row's reference, rounded by the caller's rule", () => {
      render(<Harness withQuickFill />);
      type(quick("Off"), "20");
      apply();
      expect(held().Alpha?.target).toBe(360000);
      // 20% off 1,299,950 is 1,039,960: the caller's rule rounds it down to a hundred.
      expect(held()["Beta 1"]?.target).toBe(1039900);
      expect(held()["Beta 2"]?.target).toBe(1300000);
    });

    it("skips a row with no reference, leaves its amount alone, and says how many it skipped", () => {
      render(<Harness withQuickFill />);
      type(quick("Off"), "20");
      apply();
      expect(held().Gamma?.target).toBeNull();
      expect(screen.getByText(/3 rows filled\. 1 row skipped/)).toBeTruthy();
    });

    it("fills only the checked rows' amounts when some are checked", () => {
      render(<Harness withQuickFill />);
      fireEvent.click(screen.getByLabelText("Select Alpha"));
      type(quick("Off"), "10");
      apply();
      expect(held().Alpha?.target).toBe(405000);
      expect(held()["Beta 1"]?.target).toBe(1090000);
    });

    it("fills the amount directly too, and a later column wins over an earlier one", () => {
      render(<Harness withQuickFill />);
      type(quick("Amount"), "100000");
      type(quick("Off"), "10");
      apply();
      expect(held().Alpha?.target).toBe(405000);
    });
  });

  it("applies on Enter from a field", () => {
    render(<Harness withQuickFill />);
    const count = quick("Count");
    type(count, "4");
    fireEvent.keyDown(count, { key: "Enter" });
    expect(held().Alpha?.qty).toBe(4);
  });

  it("makes its changes through the same path as typing, so the table shows them", () => {
    render(<Harness withQuickFill />);
    type(quick("Off"), "20");
    apply();
    const table = document.querySelector("[data-bulk-table]") as HTMLElement;
    expect((within(table).getByLabelText("Off, Alpha") as HTMLInputElement).value).toBe("20%");
  });
});

describe("QuickFill on a phone", () => {
  it("is one button that opens the same fields in a bottom sheet", async () => {
    setWindowWidth(375);
    render(<Harness withQuickFill />);
    expect(strip().dataset.quickLayout).toBe("stacked");
    expect(within(strip()).queryByLabelText("Count", { selector: "input" })).toBeNull();
    fireEvent.click(within(strip()).getByRole("button", { name: "Quick fill" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Count", { selector: "input" })).toBeTruthy();
    expect(within(dialog).getByLabelText("Off", { selector: "input" })).toBeTruthy();
  });

  it("applies from the sheet and closes it", async () => {
    setWindowWidth(375);
    render(<Harness withQuickFill />);
    fireEvent.click(within(strip()).getByRole("button", { name: "Quick fill" }));
    const dialog = await screen.findByRole("dialog");
    type(within(dialog).getByLabelText("Off", { selector: "input" }), "20");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
    });
    expect(held().Alpha?.target).toBe(360000);
    expect(held()["Beta 1"]?.target).toBe(1039900);
  });
});

/** A section that is always unsaved, so the page's save bar shows. */
function Unsaved() {
  useSaveSection({ id: "page", label: "page", isDirty: true, save: () => {}, reset: () => {} });
  return null;
}

/** Quick fill and the page's save bar together, as a screen holds them. */
function Page() {
  return (
    <SaveScope>
      <Unsaved />
      <Harness withQuickFill extra={() => <SaveBar />} />
    </SaveScope>
  );
}

/** Mantine marks every variant but its default (filled) on the button, so no mark means filled. */
const filledButtons = () =>
  Array.from(document.body.querySelectorAll<HTMLElement>(".mantine-Button-root"))
    .filter((b) => !b.dataset.variant || b.dataset.variant === "filled")
    .map((b) => b.textContent?.trim());

describe("QuickFill beside a save bar", () => {
  it("is an outline pill on a wide screen, so Save stays the page's only filled button", () => {
    render(<Page />);
    expect(within(strip()).getByRole("button", { name: "Apply" }).dataset.variant).toBe("default");
    expect(screen.getByRole("region", { name: "Unsaved changes" })).toBeTruthy();
    expect(filledButtons()).toEqual(["Save"]);
  });

  it("is an outline pill in the phone sheet too", async () => {
    setWindowWidth(375);
    render(<Page />);
    fireEvent.click(within(strip()).getByRole("button", { name: "Quick fill" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Apply" }).dataset.variant).toBe("default");
    expect(filledButtons()).toEqual(["Save"]);
  });
});
