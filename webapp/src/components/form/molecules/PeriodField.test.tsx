import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it } from "vitest";
import type { AnyResourceDescriptor, CrudMoleculeProps, FieldKind, FieldMeta } from "@/crud/types";
import { daysBetween, PeriodField } from "./PeriodField";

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

const meta = (name: string, kind: FieldKind = "date"): FieldMeta => ({
  name,
  kind,
  required: false,
});
const descriptor = { name: "t", includes: [] } as unknown as AnyResourceDescriptor;

function renderPeriod(
  bind: CrudMoleculeProps["bind"],
  metas: FieldMeta[],
  values?: Record<string, unknown>,
) {
  function H() {
    const { control } = useForm({ values: values ?? {} });
    return (
      <PeriodField
        control={control}
        bind={bind}
        fields={metas}
        metas={Object.fromEntries(metas.map((m) => [m.name, m]))}
        descriptor={descriptor}
      />
    );
  }
  return render(
    <MantineProvider>
      <H />
    </MantineProvider>,
  );
}

describe("daysBetween", () => {
  it("measures a whole-day span", () => {
    expect(daysBetween("2026-01-01", "2026-01-11")).toBe(10);
  });
  it("is negative when the end precedes the start", () => {
    expect(daysBetween("2026-01-11", "2026-01-01")).toBe(-10);
  });
  it("gives up on anything unusable rather than guessing", () => {
    for (const [a, b] of [
      ["", "2026-01-01"],
      ["nope", "2026-01-01"],
      [null, "2026-01-01"],
      [1, 2],
    ] as const) {
      expect(daysBetween(a, b), `${a}/${b}`).toBeUndefined();
    }
  });
});

describe("PeriodField", () => {
  it("labels both ends from their real field names", () => {
    // Eight naming conventions exist; the component must never assume one.
    renderPeriod({ from: "date_start", to: "date_end" }, [meta("date_start"), meta("date_end")], {
      date_start: "2026-01-01",
      date_end: "2026-01-11",
    });
    expect(screen.getByLabelText("Date start")).toBeDefined();
    expect(screen.getByLabelText("Date end")).toBeDefined();
  });

  it("shows the span between the two", () => {
    renderPeriod({ from: "valid_from", to: "valid_to" }, [meta("valid_from"), meta("valid_to")], {
      valid_from: "2026-01-01",
      valid_to: "2026-01-02",
    });
    expect(screen.getByText("1 day")).toBeDefined();
  });

  it("flags an inverted range", () => {
    renderPeriod(
      { from: "notice_date", to: "last_working_day" },
      [meta("notice_date"), meta("last_working_day")],
      { notice_date: "2026-03-01", last_working_day: "2026-02-01" },
    );
    expect(screen.getByText("Ends before it starts")).toBeDefined();
  });

  it("renders an open-ended period without complaint", () => {
    // A permanent contract has a join date and no end; that is not an error.
    renderPeriod(
      { from: "join_date", to: "end_join_date" },
      [meta("join_date"), meta("end_join_date")],
      {
        join_date: "2026-01-01",
      },
    );
    expect(screen.queryByText("Ends before it starts")).toBeNull();
  });

  it("takes its granularity from the schema, not the field name", () => {
    // EmployeeEducation stores integer years, not dates.
    renderPeriod(
      { from: "start_year", to: "end_year" },
      [meta("start_year", "number"), meta("end_year", "number")],
      { start_year: 2018, end_year: 2022 },
    );
    const input = screen.getByLabelText("Start year") as HTMLInputElement;
    expect(input.value).toBe("2018");
  });

  it("renders nothing when no start is bound", () => {
    const { container } = renderPeriod({ to: "end_date" }, [meta("end_date")]);
    expect(container.querySelector("input")).toBeNull();
  });
});
