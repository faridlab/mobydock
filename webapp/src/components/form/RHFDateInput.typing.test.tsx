import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n/core";
import { RHFDateInput } from "./inputs";

afterEach(() => {
  cleanup();
  act(() => setLocale("en"));
});

/** A form of one date field; `seen` hears every value the field takes. */
function Form({ seen }: { seen: (v: unknown) => void }) {
  const { control, watch } = useForm<{ born: string | null }>({ defaultValues: { born: null } });
  seen(watch("born"));
  return (
    <RHFDateInput control={control} name="born" label="Born" dateOnly valueFormat="D MMM YYYY" />
  );
}

async function typeInto(text: string, locale: "en" | "id") {
  act(() => setLocale(locale));
  const seen = vi.fn();
  render(
    <MantineProvider>
      <Form seen={seen} />
    </MantineProvider>,
  );
  const input = screen.getByLabelText("Born");
  await act(async () => {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: text } });
    fireEvent.blur(input);
  });
  return seen.mock.calls.at(-1)?.[0];
}

describe("a date typed into a form's date field", () => {
  it("is read day-first for an Indonesian reader", async () => {
    expect(await typeInto("03/02/1990", "id")).toBe("1990-02-03");
  });

  it("is read month-first for an English reader", async () => {
    expect(await typeInto("03/02/1990", "en")).toBe("1990-03-02");
  });

  it("keeps nothing for text that names no real day", async () => {
    expect(await typeInto("31/02/1990", "id")).toBeNull();
    cleanup();
    expect(await typeInto("13/02/1990", "en")).toBeNull();
  });
});
