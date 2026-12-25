import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MinorMoneyInput, type MinorMoneyInputProps } from "./MinorMoneyInput";

afterEach(cleanup);

const NB = " ";

/** A parent that holds the amount, as a form would, and shows what it holds and every change it was sent. */
function Harness({
  start = null,
  onChange,
  ...props
}: { start?: number | null; onChange?: (v: number | null) => void } & Partial<
  Omit<MinorMoneyInputProps, "value" | "onChange">
>) {
  const [amount, setAmount] = useState<number | null>(start);
  return (
    <MantineProvider>
      <MinorMoneyInput
        label="Amount"
        locale="en-US"
        currency="USD"
        {...props}
        value={amount}
        onChange={(v) => {
          setAmount(v);
          onChange?.(v);
        }}
      />
      <output data-testid="held">{amount === null ? "null" : String(amount)}</output>
    </MantineProvider>
  );
}

const field = () => screen.getByLabelText("Amount") as HTMLInputElement;
const held = () => screen.getByTestId("held").textContent;
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const leave = () => fireEvent.blur(field());

describe("MinorMoneyInput", () => {
  it("shows an amount as the currency writes it, beside its symbol", () => {
    render(<Harness start={123_450} />);
    expect(field().value).toBe("1,234.50");
    expect(screen.getByText("$")).toBeTruthy();
  });

  it("hands the parent whole minor units: 12.50 typed is 1250, and nothing is a float", () => {
    render(<Harness />);
    type("12.5");
    expect(held()).toBe("1250");
    type("0.07");
    expect(held()).toBe("7");
    type("0.1");
    expect(held()).toBe("10");
  });

  it("groups while typing and writes the cents out when the field is left", () => {
    render(<Harness />);
    type("1234567");
    expect(field().value).toBe("1,234,567");
    expect(held()).toBe("123456700");
    type("1234567.5");
    leave();
    expect(field().value).toBe("1,234,567.50");
    expect(held()).toBe("123456750");
  });

  it("takes no more fraction digits than the currency has", () => {
    render(<Harness />);
    type("1.239");
    expect(field().value).toBe("1.23");
    expect(held()).toBe("123");
  });

  it("is rupiah in hundredths shown whole: 196.000 is 19_600_000, a decimal mark is cut off", () => {
    render(<Harness currency="IDR" locale="id-ID" />);
    type("196000");
    expect(field().value).toBe("196.000");
    expect(held()).toBe("19600000");
    type("1500,75");
    expect(field().value).toBe("1.500");
    expect(held()).toBe("150000");
    expect(screen.getByText("Rp")).toBeTruthy();
  });

  it("shows a fraction rupiah does not write instead of rounding it away", () => {
    render(<Harness currency="IDR" locale="id-ID" start={19_600_050} />);
    expect(field().value).toBe("196.000,50");
    leave();
    expect(held()).toBe("19600050");
  });

  it("puts the symbol after the digits where the locale does", () => {
    render(<Harness currency="EUR" locale="de-DE" start={123_450} />);
    expect(field().value).toBe("1.234,50");
    expect(screen.getByText("€")).toBeTruthy();
    expect(screen.queryByText(`€${NB}`)).toBeNull();
  });

  it("gives null for an emptied field, not zero", () => {
    render(<Harness start={5000} />);
    type("");
    expect(held()).toBe("null");
  });

  it("holds a half-typed minus without telling the parent, then goes back on leaving", () => {
    const seen = vi.fn();
    render(<Harness start={500} allowNegative onChange={seen} />);
    type("-");
    expect(field().value).toBe("-");
    expect(seen).not.toHaveBeenCalled();
    type("-5");
    expect(held()).toBe("-500");
    type("-");
    leave();
    expect(field().value).toBe("-5.00");
  });

  it("takes no minus unless the screen says so", () => {
    render(<Harness />);
    type("-5");
    expect(field().value).toBe("5");
    expect(held()).toBe("500");
  });

  it("follows the parent's number when it changes from outside", () => {
    function Outside() {
      const [v, setV] = useState<number | null>(100);
      return (
        <MantineProvider>
          <MinorMoneyInput label="Amount" currency="USD" locale="en-US" value={v} onChange={setV} />
          <button type="button" onClick={() => setV(250_000)}>
            reset
          </button>
        </MantineProvider>
      );
    }
    render(<Outside />);
    expect(field().value).toBe("1.00");
    fireEvent.click(screen.getByText("reset"));
    expect(field().value).toBe("2,500.00");
  });

  describe("limits", () => {
    it("holds an amount inside min and max when the field is left", () => {
      const seen = vi.fn();
      render(<Harness min={500} max={10_000} onChange={seen} />);
      type("0.50");
      leave();
      expect(held()).toBe("500");
      expect(field().value).toBe("5.00");
      type("250");
      leave();
      expect(held()).toBe("10000");
      expect(field().value).toBe("100.00");
    });

    it("leaves an out-of-range amount alone and says which limit it breaks with clampBehavior none", () => {
      render(<Harness max={10_000} min={500} clampBehavior="none" />);
      type("250");
      leave();
      expect(held()).toBe("25000");
      expect(screen.getByText("Must be at most $100.00.")).toBeTruthy();
      expect(field().getAttribute("aria-invalid")).toBe("true");
      type("1");
      expect(screen.getByText("Must be at least $5.00.")).toBeTruthy();
      type("50");
      expect(screen.queryByText(/Must be/)).toBeNull();
    });
  });

  it("refuses an amount past a safe integer instead of sending a wrong one", () => {
    render(<Harness />);
    type("90071992547409.91");
    expect(held()).toBe("9007199254740991");
    type("90071992547409.92");
    expect(held()).toBe("9007199254740991");
  });

  it("keeps the caret past the same digits when grouping inserts a mark", () => {
    render(<Harness start={123_400} />);
    const el = field();
    el.focus();
    // "1,234.00" with a digit typed after the 1: "1|,234.00" -> "15,234.00"
    fireEvent.change(el, { target: { value: "15,234.00", selectionStart: 2, selectionEnd: 2 } });
    expect(el.value).toBe("15,234.00");
    expect(el.selectionStart).toBe(2);
  });

  it("passes the field's own props through", () => {
    render(<Harness placeholder="0.00" disabled />);
    expect(field().placeholder).toBe("0.00");
    expect(field().disabled).toBe(true);
  });
});
