import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MoneyInput, roundTo } from "./MoneyInput";

// A store in Indonesia: the app's locale and currency are Indonesian and rupiah.
vi.mock("@/lib/config", async (original) => ({
  ...(await original<typeof import("@/lib/config")>()),
  LOCALE: "id-ID",
  CURRENCY: "IDR",
}));

afterEach(cleanup);

/** A parent that holds the amount, as a form would, and shows what it holds. */
function Harness({ start = null, currency }: { start?: number | null; currency?: string }) {
  const [amount, setAmount] = useState<number | null>(start);
  return (
    <MantineProvider>
      <MoneyInput label="Price" value={amount} onChange={setAmount} currency={currency} />
      <output data-testid="held">{amount === null ? "null" : String(amount)}</output>
    </MantineProvider>
  );
}

const field = () => screen.getByLabelText("Price") as HTMLInputElement;
const held = () => screen.getByTestId("held").textContent;
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

describe("MoneyInput", () => {
  it("shows the Rp prefix and the locale's thousands separator for an amount it is given", () => {
    render(<Harness start={1250000} />);
    expect(field().value.replace(/\s/g, " ")).toBe("Rp 1.250.000");
  });

  it("groups thousands while typing and hands the parent a number", () => {
    render(<Harness />);
    type("1234567");
    expect(field().value.replace(/\s/g, " ")).toBe("Rp 1.234.567");
    expect(held()).toBe("1234567");
  });

  it("has no decimals for rupiah: a decimal separator typed is not kept", () => {
    render(<Harness />);
    type("1500,75");
    expect(held()).toBe("1500");
    expect(field().value).not.toContain(",");
  });

  it("gives a currency its own scale: dollars keep two decimals", () => {
    render(<Harness currency="USD" />);
    type("19,999");
    expect(held()).toBe("19.99");
  });

  it("gives null for an emptied field, not zero or an empty string", () => {
    render(<Harness start={5000} />);
    type("");
    expect(held()).toBe("null");
  });

  it("does not take a negative amount unless asked", () => {
    render(<Harness />);
    type("-500");
    expect(held()).toBe("500");
  });

  it("follows the parent when it changes the amount", () => {
    const { rerender } = render(
      <MantineProvider>
        <MoneyInput label="Price" value={1000} onChange={() => {}} />
      </MantineProvider>,
    );
    rerender(
      <MantineProvider>
        <MoneyInput label="Price" value={2500} onChange={() => {}} />
      </MantineProvider>,
    );
    expect(field().value.replace(/\s/g, " ")).toBe("Rp 2.500");
  });
});

describe("roundTo", () => {
  it("leaves no float noise behind", () => {
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundTo(19.99 * 100, 0)).toBe(1999);
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2500.6, 0)).toBe(2501);
  });
});
