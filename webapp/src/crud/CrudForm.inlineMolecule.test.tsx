import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { shelf } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";
import type { AnyResourceDescriptor } from "./types";

vi.mock("@/components/map/LocationPicker", () => ({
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
      data-map
      data-read-only={String(Boolean(readOnly))}
      data-point={value ? `${value.latitude},${value.longitude}` : "none"}
      onClick={() => onChange({ latitude: -7.25, longitude: 112.75 })}
    >
      map
    </button>
  ),
}));

afterEach(cleanup);

const fields = z.object({
  id: z.string(),
  name: z.string(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

const described = () =>
  ({
    ...shelf,
    schema: { entity: fields, update: fields.partial(), create: fields.omit({ id: true }) },
    groups: [
      { title: "Shelf", fields: ["name"] },
      {
        title: "Place",
        component: "geo-pin",
        bind: { latitude: "lat", longitude: "lng" },
        fields: ["lat", "lng"],
      },
    ],
  }) as unknown as AnyResourceDescriptor;

const draw = (props: { readOnly?: boolean; onCommit?: () => void } = {}) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <CrudForm
          descriptor={described()}
          mode="edit"
          inline
          initial={{ id: "s1", name: "Rak", lat: null, lng: null }}
          onCommit={props.onCommit as never}
          readOnly={props.readOnly}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );

describe("a record screen with a molecule that edits", () => {
  it("shows the pin as it is, with a button to set it, and keeps it only when saved", async () => {
    const onCommit = vi.fn();
    draw({ onCommit });
    expect((await screen.findByText("map")).getAttribute("data-read-only")).toBe("true");
    fireEvent.click(document.querySelector("[data-geo-pin-edit]") as HTMLElement);
    const map = await screen.findByText("map");
    expect(map.getAttribute("data-read-only")).toBe("false");
    fireEvent.click(map);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector("[data-geo-pin-save]") as HTMLElement);
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
    expect(onCommit).toHaveBeenCalledWith("lat", { lat: -7.25, lng: 112.75 });
  });

  it("puts the old point back on cancel and writes nothing", async () => {
    const onCommit = vi.fn();
    draw({ onCommit });
    await screen.findByText("map");
    fireEvent.click(document.querySelector("[data-geo-pin-edit]") as HTMLElement);
    fireEvent.click(await screen.findByText("map"));
    expect((await screen.findByText("map")).getAttribute("data-point")).toBe("-7.25,112.75");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect((await screen.findByText("map")).getAttribute("data-point")).toBe("none");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("offers no way to change it to someone who may only read", async () => {
    draw({ readOnly: true });
    await screen.findByText("map");
    expect(document.querySelector("[data-geo-pin-edit]")).toBeNull();
  });
});
