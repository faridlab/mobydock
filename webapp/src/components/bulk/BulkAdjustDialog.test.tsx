import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { type AdjustField, type AdjustTarget, BulkRefusedError } from "./adjust";
import { BulkAdjustDialog, type BulkAdjustDialogProps } from "./BulkAdjustDialog";

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(document, "fonts", {
    value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    configurable: true,
  });
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

const fields: AdjustField[] = [
  { key: "price", label: "Price", format: (n) => `$${n}`, bounds: { min: 0 } },
  {
    key: "count",
    label: "Count",
    format: (n) => `${n} pcs`,
    bounds: { min: 0 },
    needsReason: true,
  },
];
const targets: AdjustTarget[] = [
  { id: "a", group: "Lamp", title: "Small", detail: "L-S", values: { price: 1000, count: 10 } },
  { id: "b", group: "Lamp", title: "Large", detail: "L-L", values: { price: 2000, count: 4 } },
  { id: "c", group: "Desk", title: "Plain", values: { price: 500, count: 0 } },
];

function open(over: Partial<BulkAdjustDialogProps> = {}) {
  const props: BulkAdjustDialogProps = {
    opened: true,
    onClose: vi.fn(),
    title: "Change figures",
    subtitle: "2 selected",
    fields,
    targets,
    onSubmit: vi.fn(async () => {}),
    onDone: vi.fn(),
    ...over,
  };
  render(
    <MantineProvider>
      <BulkAdjustDialog {...props} />
    </MantineProvider>,
  );
  return props;
}

const field = (key: string) =>
  document.querySelector(`[data-adjust-field="${key}"]`) as HTMLElement;
const choose = (key: string) => fireEvent.click(within(field(key)).getByRole("checkbox"));
const type = (key: string, label: string, value: string) =>
  fireEvent.change(within(field(key)).getByLabelText(label), { target: { value } });
const applyButton = () => screen.getByRole("button", { name: /^Apply/ }) as HTMLButtonElement;

describe("BulkAdjustDialog", () => {
  it("asks for nothing until a field is chosen, and shows every row", async () => {
    open();
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Choose what to change and a value to see the result here."),
    ).toBeTruthy();
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .filter((li) => li.hasAttribute("data-adjust-row")),
    ).toHaveLength(3);
    expect(applyButton().disabled).toBe(true);
  });

  it("previews each row's figure before and after as a percent is typed", async () => {
    open();
    await screen.findByRole("dialog");
    choose("price");
    const how = within(field("price")).getByLabelText("Price: How");
    await act(async () => {
      fireEvent.focus(how);
      fireEvent.click(how);
    });
    await act(async () => {
      fireEvent.click(
        await screen.findByRole("option", { name: "Raise by a percent", hidden: true }),
      );
    });
    type("price", "Price: Percent", "10");
    const row = (id: string) => document.querySelector(`[data-adjust-row="${id}"]`) as HTMLElement;
    expect(row("a").textContent).toContain("$1000");
    expect(row("a").textContent).toContain("$1100");
    expect(row("b").textContent).toContain("$2200");
    expect(row("c").textContent).toContain("$550");
    expect(screen.getByText("3 rows will change.")).toBeTruthy();
    expect(applyButton().textContent).toBe("Apply to 3");
  });

  it("sends the included rows together, asks a reason for a stock-like field, and says it is done", async () => {
    const props = open();
    await screen.findByRole("dialog");
    choose("count");
    type("count", "Count: Value", "7");
    // A reason is needed before it can go.
    expect(applyButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "stock take" } });
    expect(applyButton().disabled).toBe(false);
    // Leave one row out.
    fireEvent.click(screen.getByRole("checkbox", { name: "Include Plain" }));
    fireEvent.click(applyButton());
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledOnce());
    expect(props.onSubmit).toHaveBeenCalledWith(
      [
        { id: "a", values: { count: 7 } },
        { id: "b", values: { count: 7 } },
      ],
      "stock take",
    );
    expect(await screen.findByText("2 rows changed.")).toBeTruthy();
    expect(props.onDone).toHaveBeenCalledWith(2);
  });

  it("names every refused row with the service's words, keeps the rest unsaved and lets it be retried", async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(
        new BulkRefusedError([
          { id: "b", field: "price", said: "The price must stay under the compare-at price." },
        ]),
      )
      .mockResolvedValueOnce(undefined);
    const onDone = vi.fn();
    open({ onSubmit, onDone });
    await screen.findByRole("dialog");
    choose("price");
    type("price", "Price: Value", "1");
    fireEvent.click(applyButton());
    const alert = await screen.findByText("Nothing was saved");
    expect(alert).toBeTruthy();
    expect(screen.getByText("1 row was refused. The rest were not saved either.")).toBeTruthy();
    const refusedRow = document.querySelector('[data-adjust-row="b"]') as HTMLElement;
    expect(within(refusedRow).getByText(/Price: The price must stay under/)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    // Leaving the refused row out, the same dialog sends the rest.
    fireEvent.click(screen.getByRole("checkbox", { name: "Include Large" }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(2));
    expect(onSubmit).toHaveBeenLastCalledWith(
      [
        { id: "a", values: { price: 1 } },
        { id: "c", values: { price: 1 } },
      ],
      undefined,
    );
  });

  it("says a failure that names no row in the service's words", async () => {
    open({ onSubmit: vi.fn().mockRejectedValue(new Error("Too many requests")) });
    await screen.findByRole("dialog");
    choose("price");
    type("price", "Price: Value", "1");
    fireEvent.click(applyButton());
    expect(await screen.findByText("Too many requests")).toBeTruthy();
    expect(screen.getByText("Nothing was saved")).toBeTruthy();
  });

  it("says a dropped connection in plain words, not the browser's", async () => {
    open({ onSubmit: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) });
    await screen.findByRole("dialog");
    choose("price");
    type("price", "Price: Value", "1");
    fireEvent.click(applyButton());
    expect(await screen.findByText("Unable to connect to the server.")).toBeTruthy();
  });

  it("states why a field cannot be changed and leaves it off", async () => {
    open({
      fields: [
        fields[0] as AdjustField,
        { ...(fields[1] as AdjustField), unavailable: "No access to stock." },
      ],
    });
    await screen.findByRole("dialog");
    expect(within(field("count")).getByText("No access to stock.")).toBeTruthy();
    expect(within(field("count")).queryByRole("checkbox")).toBeNull();
  });

  it("shows the reason in place of a locked figure and sends the others", async () => {
    const onSubmit = vi.fn(async () => {});
    open({
      onSubmit,
      targets: [
        {
          id: "a",
          title: "Small",
          values: { price: 100, count: 3 },
          locked: { count: "Stock is in several places." },
        },
        { id: "b", title: "Large", values: { price: 200, count: 4 } },
      ],
    });
    await screen.findByRole("dialog");
    choose("count");
    type("count", "Count: Value", "9");
    const locked = document.querySelector('[data-adjust-row="a"]') as HTMLElement;
    expect(within(locked).getByText("Stock is in several places.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "recount" } });
    fireEvent.click(applyButton());
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith([{ id: "b", values: { count: 9 } }], "recount"),
    );
  });

  it("waits while the current figures are being read", async () => {
    open({ loading: true });
    expect(await screen.findByText("Reading the current figures")).toBeTruthy();
    expect(document.querySelector("[data-adjust-preview]")).toBeNull();
  });
  it("refuses a typed minus in the open: the sign stays, the field says why, and Apply stays off", async () => {
    const props = open();
    await screen.findByRole("dialog");
    choose("price");
    const box = within(field("price")).getByLabelText("Price: Value") as HTMLInputElement;
    type("price", "Price: Value", "-500");
    expect(box.value).toBe("-500");
    expect(within(field("price")).getByText("Price cannot be negative")).toBeTruthy();
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(applyButton().disabled).toBe(true);
    // The preview does not work out a figure from a refused one.
    expect(screen.queryByText(/rows? will change/)).toBeNull();
    fireEvent.click(applyButton());
    expect(props.onSubmit).not.toHaveBeenCalled();
    // A lone minus is refused as well, and a good figure lets it go again.
    type("price", "Price: Value", "-");
    expect(within(field("price")).getByText("Price cannot be negative")).toBeTruthy();
    expect(applyButton().disabled).toBe(true);
    type("price", "Price: Value", "500");
    expect(within(field("price")).queryByText("Price cannot be negative")).toBeNull();
    expect(applyButton().disabled).toBe(false);
  });

  it("holds Apply off while any chosen field is invalid, and not for a field switched off", async () => {
    open();
    await screen.findByRole("dialog");
    choose("price");
    choose("count");
    type("price", "Price: Value", "100");
    type("count", "Count: Value", "-3");
    expect(within(field("count")).getByText("Count cannot be negative")).toBeTruthy();
    expect(applyButton().disabled).toBe(true);
    // Switching the invalid field off lets the valid one go.
    choose("count");
    expect(applyButton().disabled).toBe(false);
  });

  it("refuses a minus in a lower-by amount too: the amount is typed positive and the mode lowers it", async () => {
    open();
    await screen.findByRole("dialog");
    choose("price");
    const how = within(field("price")).getByLabelText("Price: How");
    await act(async () => {
      fireEvent.focus(how);
      fireEvent.click(how);
    });
    await act(async () => {
      fireEvent.click(
        await screen.findByRole("option", { name: "Lower by an amount", hidden: true }),
      );
    });
    type("price", "Price: Value", "-200");
    expect(within(field("price")).getByText("Price cannot be negative")).toBeTruthy();
    expect(applyButton().disabled).toBe(true);
    type("price", "Price: Value", "200");
    expect(applyButton().disabled).toBe(false);
  });

  it("says the refusal in Indonesian", async () => {
    setLocale("id");
    try {
      open({ fields: [{ ...(fields[0] as AdjustField), label: "Harga" }] });
      await screen.findByRole("dialog");
      choose("price");
      type("price", "Harga: Nilai", "-500");
      expect(within(field("price")).getByText("Harga tidak boleh minus")).toBeTruthy();
    } finally {
      setLocale("en");
    }
  });

  it("does not say a row's detail twice when it is the same as its title", async () => {
    open({
      targets: [
        { id: "a", title: "ATP-026", detail: "ATP-026", values: { price: 1, count: 1 } },
        { id: "b", title: "Red", detail: "ATP-027", values: { price: 1, count: 1 } },
      ],
    });
    await screen.findByRole("dialog");
    const a = document.querySelector('[data-adjust-row="a"]') as HTMLElement;
    const b = document.querySelector('[data-adjust-row="b"]') as HTMLElement;
    expect(within(a).getAllByText("ATP-026")).toHaveLength(1);
    expect(within(b).getByText("Red")).toBeTruthy();
    expect(within(b).getByText("ATP-027")).toBeTruthy();
  });
});
