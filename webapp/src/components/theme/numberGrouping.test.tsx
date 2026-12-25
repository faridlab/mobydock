import { createTheme, MantineProvider, NumberInput } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it } from "vitest";
import { RHFCoordinateInput } from "@/components/form/CoordinateInput";
import { numberMarks } from "@/lib/numberMarks";
import { theme } from "./theme";

afterEach(cleanup);

describe("number fields", () => {
  it("know each locale's marks", () => {
    expect(numberMarks("id-ID")).toEqual({ thousandSeparator: ".", decimalSeparator: "," });
    expect(numberMarks("en-US")).toEqual({ thousandSeparator: ",", decimalSeparator: "." });
  });

  it("group their thousands the locale's way without being asked", () => {
    render(
      <MantineProvider theme={theme} env="test">
        <NumberInput aria-label="Price" value={200000} onChange={() => {}} />
      </MantineProvider>,
    );
    const { thousandSeparator } = numberMarks();
    expect((screen.getByLabelText("Price") as HTMLInputElement).value).toBe(
      `200${thousandSeparator}000`,
    );
  });
});

describe("a coordinate field", () => {
  it("is written as a map writes it, even where numbers group with points", () => {
    function Harness() {
      const { control } = useForm({ defaultValues: { latitude: -6.2088 } });
      return <RHFCoordinateInput control={control} name="latitude" aria-label="Latitude" />;
    }
    render(
      <MantineProvider
        theme={createTheme({ components: { NumberInput: { defaultProps: numberMarks("id-ID") } } })}
        env="test"
      >
        <Harness />
      </MantineProvider>,
    );
    expect((screen.getByLabelText("Latitude") as HTMLInputElement).value).toBe("-6.2088");
  });
});
