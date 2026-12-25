import { createTheme, MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const view = {
  bounds: [
    [-6.3, 106.7],
    [-6.1, 106.9],
  ] as number[][],
  setView: vi.fn(),
  panTo: vi.fn(),
};
let clickHandler: ((e: { latlng: { lat: number; lng: number } }) => void) | undefined;

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: ReactNode }) => <div data-map>{children}</div>,
  TileLayer: ({ url }: { url: string }) => <i data-tiles={url} />,
  Marker: ({ position, draggable }: { position: number[]; draggable?: boolean }) => (
    <i data-marker={position.join(",")} data-draggable={String(Boolean(draggable))} />
  ),
  useMapEvents: (handlers: { click?: typeof clickHandler }) => {
    clickHandler = handlers.click;
    return null;
  },
  useMap: () => ({
    getBounds: () => ({
      contains: ([lat, lng]: number[]) =>
        lat >= view.bounds[0][0] &&
        lat <= view.bounds[1][0] &&
        lng >= view.bounds[0][1] &&
        lng <= view.bounds[1][1],
    }),
    setView: view.setView,
    panTo: view.panTo,
  }),
}));
vi.mock("./markerIcon", () => ({ defaultMarkerIcon: {} }));
let failVector: (() => void) | undefined;
vi.mock("./VectorTiles", () => ({
  VectorTiles: ({
    pmtiles,
    lang,
    onError,
  }: {
    pmtiles: string;
    lang: string;
    onError?: () => void;
  }) => {
    failVector = onError;
    return <i data-vector={pmtiles} data-lang={lang} />;
  },
}));

import { numberMarks } from "@/lib/numberMarks";
import { LocationPicker } from "./LocationPicker";
import { setMapTiles } from "./mapTiles";
import { type PlaceResult, setMapPlaceSearch } from "./placeSearch";

beforeEach(() => {
  clickHandler = undefined;
  view.setView.mockClear();
  view.panTo.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setMapPlaceSearch(undefined);
  setMapTiles(undefined);
  failVector = undefined;
});

const draw = (props: Partial<Parameters<typeof LocationPicker>[0]> = {}) => {
  const onChange = vi.fn();
  const utils = render(
    <MantineProvider>
      <LocationPicker value={null} onChange={onChange} {...props} />
    </MantineProvider>,
  );
  return { onChange, ...utils };
};

describe("the map picker", () => {
  it("writes a coordinate as a map does, where every other number groups its thousands", () => {
    // Indonesian marks: "." groups thousands and "," is the decimal mark, which would turn -6.2088 into -62.088.
    render(
      <MantineProvider
        theme={createTheme({ components: { NumberInput: { defaultProps: numberMarks("id-ID") } } })}
      >
        <LocationPicker value={{ latitude: -6.2088, longitude: 106.8456 }} onChange={vi.fn()} />
      </MantineProvider>,
    );
    expect((screen.getByLabelText(/Latitude/i) as HTMLInputElement).value).toBe("-6.2088");
    expect((screen.getByLabelText(/Longitude/i) as HTMLInputElement).value).toBe("106.8456");
  });

  it("places the point where the map is tapped", () => {
    const { onChange } = draw();
    act(() => clickHandler?.({ latlng: { lat: -6.2, lng: 106.8 } }));
    expect(onChange).toHaveBeenCalledWith({ latitude: -6.2, longitude: 106.8 });
  });

  it("changes the point from the typed boxes only once both hold a number", () => {
    const { onChange } = draw();
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "-6.5" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Longitude"), { target: { value: "106.9" } });
    expect(onChange).toHaveBeenCalledWith({ latitude: -6.5, longitude: 106.9 });
  });

  it("brings a point that is typed out of view into view, and leaves a point already in view alone", () => {
    const { rerender, onChange } = draw({ value: { latitude: -6.2, longitude: 106.8 } });
    expect(view.panTo).not.toHaveBeenCalled();
    rerender(
      <MantineProvider>
        <LocationPicker value={{ latitude: -7.25, longitude: 112.75 }} onChange={onChange} />
      </MantineProvider>,
    );
    expect(view.panTo).toHaveBeenCalledWith([-7.25, 112.75]);
  });

  it("uses the person's own position and zooms close to it", () => {
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (
          ok: (p: { coords: { latitude: number; longitude: number } }) => void,
        ) => ok({ coords: { latitude: -6.9, longitude: 107.6 } }),
      },
    });
    const { onChange } = draw();
    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    expect(onChange).toHaveBeenCalledWith({ latitude: -6.9, longitude: 107.6 });
  });

  it("says so when the browser has no location", () => {
    vi.stubGlobal("navigator", {});
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    expect(screen.getByText("Geolocation is not supported by this browser")).toBeTruthy();
  });

  it("read-only shows the pin and nothing to move it", () => {
    const { onChange } = draw({ value: { latitude: -6.2, longitude: 106.8 }, readOnly: true });
    expect(document.querySelector("[data-marker]")?.getAttribute("data-draggable")).toBe("false");
    expect(clickHandler).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Use my location" })).toBeNull();
    expect(screen.queryByLabelText("Latitude")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("the map's tiles and stacking", () => {
  it("asks one tile origin without subdomains, so a policy allowing that origin is enough", () => {
    const { container } = draw();
    const tiles = container.querySelector("[data-tiles]")?.getAttribute("data-tiles") ?? "";
    expect(tiles).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    expect(tiles).not.toContain("{s}");
  });

  it("draws OpenStreetMap's raster tiles and no vector layer until a PMTiles file is set", () => {
    const { container } = draw();
    expect(container.querySelector("[data-vector]")).toBeNull();
    expect(container.querySelector("[data-tiles]")).not.toBeNull();
  });

  it("draws the PMTiles file instead of the raster tiles once one is set", () => {
    setMapTiles({ pmtiles: "https://tiles.example.com/id.pmtiles", lang: "id" });
    const { container } = draw();
    const vector = container.querySelector("[data-vector]");
    expect(vector?.getAttribute("data-vector")).toBe("https://tiles.example.com/id.pmtiles");
    expect(vector?.getAttribute("data-lang")).toBe("id");
    expect(container.querySelector("[data-tiles]")).toBeNull();
  });

  it("says so, and keeps the typed boxes, when the archive cannot be read", () => {
    setMapTiles({ pmtiles: "https://tiles.example.com/id.pmtiles" });
    draw();
    expect(document.querySelector("[data-tiles-failed]")).toBeNull();
    act(() => failVector?.());
    expect(document.querySelector("[data-tiles-failed]")).not.toBeNull();
    expect(screen.getByLabelText("Latitude")).toBeTruthy();
  });

  it("keeps Leaflet's controls inside the map, below a modal opened above it", () => {
    const { container } = draw();
    const frame = container.querySelector<HTMLElement>("[data-location-map]");
    expect(frame?.style.isolation).toBe("isolate");
  });
});

describe("the place search on the map", () => {
  const hills: PlaceResult = {
    label: "Hillside, North District, Riverton",
    latitude: -6.9,
    longitude: 107.6,
    level: "village",
  };
  const province: PlaceResult = {
    label: "Riverton",
    latitude: -6.9,
    longitude: 107.6,
    level: "region",
  };

  const findAndPick = async (found: PlaceResult) => {
    vi.useFakeTimers();
    setMapPlaceSearch(async () => [found]);
    const utils = draw();
    const box = screen.getByRole("combobox");
    fireEvent.change(box, { target: { value: "hill" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    fireEvent.click(screen.getByRole("option"));
    vi.useRealTimers();
    return utils;
  };

  it("shows no search box when no provider is set", () => {
    draw();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows no search box on a read-only map or when the picker turns it off", () => {
    setMapPlaceSearch(async () => []);
    draw({ readOnly: true });
    expect(screen.queryByRole("combobox")).toBeNull();
    cleanup();
    draw({ placeSearch: false });
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("takes a provider given as a prop over the registered one", () => {
    draw({ placeSearch: async () => [] });
    expect(screen.getByRole("combobox")).toBeTruthy();
  });

  it("flies to a village at street level and moves the pin there, marked approximate", async () => {
    const { onChange, rerender } = await findAndPick(hills);
    expect(onChange).toHaveBeenCalledWith({ latitude: -6.9, longitude: 107.6 });
    rerender(
      <MantineProvider>
        <LocationPicker value={{ latitude: -6.9, longitude: 107.6 }} onChange={onChange} />
      </MantineProvider>,
    );
    expect(view.setView).toHaveBeenLastCalledWith([-6.9, 107.6], 16);
    expect(screen.getByText(/Approximate position/)).toBeTruthy();
  });

  it("zooms out for a wider place", async () => {
    const onChange = vi.fn();
    vi.useFakeTimers();
    setMapPlaceSearch(async () => [province]);
    const { rerender } = render(
      <MantineProvider>
        <LocationPicker value={null} onChange={onChange} />
      </MantineProvider>,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "river" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    fireEvent.click(screen.getByRole("option"));
    vi.useRealTimers();
    rerender(
      <MantineProvider>
        <LocationPicker value={{ latitude: -6.9, longitude: 107.6 }} onChange={onChange} />
      </MantineProvider>,
    );
    expect(view.setView).toHaveBeenLastCalledWith([-6.9, 107.6], 9);
  });

  it("drops the approximate note once the pin is placed by hand", async () => {
    await findAndPick(hills);
    expect(screen.getByText(/Approximate position/)).toBeTruthy();
    act(() => clickHandler?.({ latlng: { lat: -6.91, lng: 107.61 } }));
    expect(screen.queryByText(/Approximate position/)).toBeNull();
  });
});
