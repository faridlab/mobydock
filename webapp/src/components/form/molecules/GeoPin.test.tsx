import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor, CrudMoleculeProps } from "@/crud/types";
import { GeoPin } from "./GeoPin";

vi.mock("../../map/LocationPicker", () => ({
  LocationPicker: ({
    value,
    onChange,
    readOnly,
  }: {
    value: { latitude: number; longitude: number } | null;
    onChange: (v: { latitude: number; longitude: number }) => void;
    readOnly?: boolean;
  }) => (
    <button
      type="button"
      data-picker={value ? `${value.latitude},${value.longitude}` : "none"}
      data-read-only={String(Boolean(readOnly))}
      onClick={() => onChange({ latitude: -6.2, longitude: 106.8 })}
    >
      pin
    </button>
  ),
}));

afterEach(cleanup);

const descriptor = { name: "place", includes: [] } as unknown as AnyResourceDescriptor;
let latest: Record<string, unknown> = {};

function Harness({ values, disabled }: { values: Record<string, unknown>; disabled?: boolean }) {
  const { control, watch } = useForm({ values });
  latest = watch();
  const props: CrudMoleculeProps = {
    control,
    bind: { latitude: "lat", longitude: "lng" },
    fields: [],
    metas: {},
    descriptor,
    disabled,
  };
  return <GeoPin {...props} />;
}

const draw = (values: Record<string, unknown>, disabled?: boolean) =>
  render(
    <MantineProvider>
      <Harness values={values} disabled={disabled} />
    </MantineProvider>,
  );

describe("a place chosen on a map", () => {
  it("opens on the stored point, or on no pin when the record has none", async () => {
    draw({ lat: -7.25, lng: 112.75 });
    expect((await screen.findByRole("button")).getAttribute("data-picker")).toBe("-7.25,112.75");
    cleanup();
    draw({ lat: null, lng: null });
    expect((await screen.findByRole("button")).getAttribute("data-picker")).toBe("none");
  });

  it("writes both fields when the pin is placed", async () => {
    draw({ lat: null, lng: null });
    fireEvent.click(await screen.findByRole("button"));
    expect(latest.lat).toBe(-6.2);
    expect(latest.lng).toBe(106.8);
  });

  it("is read-only where the form is disabled", async () => {
    draw({ lat: -7.25, lng: 112.75 }, true);
    expect((await screen.findByRole("button")).getAttribute("data-read-only")).toBe("true");
  });
});
