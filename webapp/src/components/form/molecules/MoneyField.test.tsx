import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it } from "vitest";
import type { AnyResourceDescriptor, CrudMoleculeProps, FieldMeta } from "@/crud/types";
import { CURRENCY } from "@/lib/config";
import { MoneyField } from "./MoneyField";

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

const meta = (name: string): FieldMeta => ({ name, kind: "number", required: false });

/** MoneyField reads neither `fields` nor `descriptor`; a stub keeps the harness honest
 *  about the contract without pretending those inputs matter here. */
const descriptor = { name: "thing", includes: [] } as unknown as AnyResourceDescriptor;

function Harness({
  bind,
  metas,
  values,
}: {
  bind: CrudMoleculeProps["bind"];
  metas?: CrudMoleculeProps["metas"];
  values?: Record<string, unknown>;
}) {
  const { control } = useForm({ values: values ?? {} });
  return (
    <MoneyField
      control={control}
      bind={bind}
      fields={Object.values(metas ?? {})}
      metas={metas ?? {}}
      descriptor={descriptor}
    />
  );
}

function renderMoney(props: Parameters<typeof Harness>[0]) {
  return render(
    <MantineProvider>
      <Harness {...props} />
    </MantineProvider>,
  );
}

describe("MoneyField", () => {
  it("labels the amount from its real field name", () => {
    // The entity calls it `amount_total`; the molecule asks for `amount`.
    renderMoney({
      bind: { amount: "amount_total", currency: "currency" },
      metas: { amount_total: meta("amount_total") },
      values: { amount_total: 1500, currency: "IDR" },
    });
    expect(screen.getByLabelText("Amount total")).toBeDefined();
  });

  it("shows a bound currency as an editable field", () => {
    renderMoney({
      bind: { amount: "amount_total", currency: "currency" },
      values: { amount_total: 1500, currency: "IDR" },
    });
    const input = screen.getByLabelText("Currency") as HTMLInputElement;
    expect(input.value).toBe("IDR");
  });

  it("uppercases a typed currency code", () => {
    // ISO-4217 is upper case; the schema only caps the length, so the widget
    // normalises rather than storing "idr".
    renderMoney({
      bind: { amount: "amount_total", currency: "currency" },
      values: { amount_total: 1, currency: "" },
    });
    const input = screen.getByLabelText("Currency") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "usd" } });
    expect(input.value).toBe("USD");
  });

  it("marks the currency as assumed when the entity stores none", () => {
    // 21 entities store an amount with no currency field (finding F1). The
    // fallback must read as an assumption, not as stored data.
    renderMoney({
      bind: { amount: "net_pay" },
      values: { net_pay: 900 },
    });
    expect(screen.getByText(`${CURRENCY} (assumed)`)).toBeDefined();
    expect(screen.queryByLabelText("Currency")).toBeNull();
  });

  it("renders nothing when no amount slot is bound", () => {
    // A mis-bound group should disappear, not leave a stray currency box.
    const { container } = renderMoney({ bind: { currency: "currency" } });
    expect(container.querySelector("input")).toBeNull();
  });

  it("shows an exchange rate only when one is bound", () => {
    renderMoney({ bind: { amount: "debit_amount" }, values: { debit_amount: 5 } });
    expect(screen.queryByLabelText("Exchange rate")).toBeNull();

    renderMoney({
      bind: { amount: "debit_amount", rate: "exchange_rate" },
      values: { debit_amount: 5, exchange_rate: 15800 },
    });
    expect(screen.getByLabelText("Exchange rate")).toBeDefined();
  });
});
