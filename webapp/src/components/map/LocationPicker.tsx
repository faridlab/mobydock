import { Button, Group, NumberInput, Stack, Text } from "@mantine/core";
import { IconCurrentLocation } from "@tabler/icons-react";
import "leaflet/dist/leaflet.css";
import type { LeafletMouseEvent } from "leaflet";
import { useEffect, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { useT } from "@/lib/i18n";
import { COORDINATE_MARKS } from "@/lib/numberMarks";
import { MapPlaceSearch } from "./MapPlaceSearch";
import { getMapTiles } from "./mapTiles";
import { defaultMarkerIcon } from "./markerIcon";
import { getMapPlaceSearch, type PlaceResult, type PlaceSearch, zoomForPlace } from "./placeSearch";
import { VectorTiles } from "./VectorTiles";

/** A geographic coordinate. Matches a `{ latitude, longitude }` schema pair. */
export interface LatLng {
  latitude: number;
  longitude: number;
}

interface LocationPickerProps {
  value: LatLng | null;
  onChange: (value: LatLng) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
  /** Map center used before any point is chosen. Default: Jakarta. */
  defaultCenter?: LatLng;
  defaultZoom?: number;
  height?: number | string;
  /** Show the point and nothing to move it: no placing, no dragging, no typing, no locate button. */
  readOnly?: boolean;
  /**
   * Finds places to jump to. Defaults to the one registered with `setMapPlaceSearch`; with neither there is no
   * search box. Pass `false` to leave the box out of this picker.
   */
  placeSearch?: PlaceSearch | false;
}

const JAKARTA: LatLng = { latitude: -6.2088, longitude: 106.8456 };

/** How close the map zooms to the person's own position. */
const LOCATE_ZOOM = 16;

/** Click/drag handler that places the marker where the user clicks the map. */
function ClickToPlace({ onPick }: { onPick: (v: LatLng) => void }) {
  useMapEvents({
    click: (e: LeafletMouseEvent) => onPick({ latitude: e.latlng.lat, longitude: e.latlng.lng }),
  });
  return null;
}

/**
 * Brings the point into view when it moves from outside the map: typed coordinates, the person's own position.
 * A point placed by a tap is already in view, so the map does not shift under the finger. `focus` asks for a
 * closer look (the person's position); each ask is a new object.
 */
function KeepInView({ value, focus }: { value: LatLng | null; focus: { zoom: number } | null }) {
  const map = useMap();
  const latitude = value?.latitude;
  const longitude = value?.longitude;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `map` is stable; the point and the ask are the triggers
  useEffect(() => {
    if (latitude === undefined || longitude === undefined) return;
    const point: [number, number] = [latitude, longitude];
    if (focus) map.setView(point, focus.zoom);
    else if (!map.getBounds().contains(point)) map.panTo(point);
  }, [latitude, longitude, focus]);
  return null;
}

/** A number the person typed, or null while the box is empty or still only a sign or a point. */
const asNumber = (v: string | number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/**
 * Interactive map coordinate picker (tiles from `setMapTiles`, else OpenStreetMap's, no API key). Tap or drag the marker to set a point,
 * press "Use my location" (a full-width-on-a-phone button, 44px tall), or type the latitude and longitude. The
 * two typed fields change the point only once both hold a number, so one box alone never puts it at the
 * equator. Controlled and form-library-agnostic, like AddressComponent; for react-hook-form, bridge it with a
 * Controller (see docs). `readOnly` shows the point and nothing to move it.
 */
export function LocationPicker({
  value,
  onChange,
  label,
  error,
  defaultCenter = JAKARTA,
  defaultZoom = 12,
  height = 280,
  readOnly = false,
  placeSearch,
}: LocationPickerProps) {
  const t = useT();
  const [geoError, setGeoError] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const tiles = getMapTiles();
  const [locating, setLocating] = useState(false);
  const [focus, setFocus] = useState<{ zoom: number } | null>(null);
  // A point from a place search is the place's centre, not the exact spot, until the person moves it.
  const [approximate, setApproximate] = useState(false);
  const search = placeSearch === false ? undefined : (placeSearch ?? getMapPlaceSearch());
  const [draft, setDraft] = useState<{ lat: string | number; lng: string | number }>({
    lat: value?.latitude ?? "",
    lng: value?.longitude ?? "",
  });
  const center = value ?? defaultCenter;

  // The boxes follow the point when the map or the locate button moves it.
  const latitude = value?.latitude;
  const longitude = value?.longitude;
  useEffect(() => {
    setDraft({ lat: latitude ?? "", lng: longitude ?? "" });
  }, [latitude, longitude]);

  // Every change the person makes by hand: it settles the point and lets the map keep its own zoom.
  const set = (point: LatLng) => {
    setApproximate(false);
    setFocus(null);
    onChange(point);
  };

  const pickPlace = (place: PlaceResult) => {
    setApproximate(true);
    setFocus({ zoom: zoomForPlace(place) });
    onChange({ latitude: place.latitude, longitude: place.longitude });
  };

  const type = (next: { lat: string | number; lng: string | number }) => {
    setDraft(next);
    const lat = asNumber(next.lat);
    const lng = asNumber(next.lng);
    if (lat !== null && lng !== null) set({ latitude: lat, longitude: lng });
  };

  const locateMe = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(t("inputs.map.noGeolocation"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setApproximate(false);
        setFocus({ zoom: LOCATE_ZOOM });
        onChange({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.message);
      },
    );
  };

  return (
    <Stack gap={8}>
      {label && (
        <Text component="label" size="sm" fw={500}>
          {label}
        </Text>
      )}

      {readOnly || !search ? null : <MapPlaceSearch search={search} onPick={pickPlace} />}

      <div
        // Leaflet stacks its zoom buttons and attribution at z-index 400-1000, above a modal or sheet; its own
        // stacking context keeps them inside the map.
        style={{ height, borderRadius: 8, overflow: "hidden", isolation: "isolate" }}
        data-location-map
        data-read-only={readOnly || undefined}
      >
        <MapContainer
          center={[center.latitude, center.longitude]}
          zoom={defaultZoom}
          scrollWheelZoom={false}
          style={{ height: "100%", width: "100%" }}
        >
          {tiles.kind === "vector" ? (
            <VectorTiles
              pmtiles={tiles.pmtiles}
              attribution={tiles.attribution}
              flavor={tiles.flavor}
              lang={tiles.lang}
              maxZoom={tiles.maxZoom}
              onError={() => setTilesFailed(true)}
            />
          ) : (
            <TileLayer
              attribution={tiles.attribution}
              // One origin, no {s} subdomains by default: OpenStreetMap asks for it, and a content security policy needs one entry.
              url={tiles.url}
              maxZoom={tiles.maxZoom}
            />
          )}
          {readOnly ? null : <ClickToPlace onPick={set} />}
          <KeepInView value={value} focus={focus} />
          {value && (
            <Marker
              position={[value.latitude, value.longitude]}
              icon={defaultMarkerIcon}
              draggable={!readOnly}
              eventHandlers={{
                dragend: (e) => {
                  const { lat, lng } = e.target.getLatLng();
                  set({ latitude: lat, longitude: lng });
                },
              }}
            />
          )}
        </MapContainer>
      </div>

      {tilesFailed && (
        <Text size="xs" c="dimmed" role="status" data-tiles-failed>
          {t("inputs.map.tilesFailed")}
        </Text>
      )}

      {approximate && !readOnly && (
        <Text size="xs" c="dimmed" role="status" data-place-approximate>
          {t("inputs.map.search.approximate")}
        </Text>
      )}

      {readOnly ? null : (
        <>
          <Button
            variant="default"
            leftSection={<IconCurrentLocation size={18} stroke={1.7} />}
            loading={locating}
            onClick={locateMe}
            style={{ minHeight: 44 }}
            data-locate-me
          >
            {t("inputs.map.locateMe")}
          </Button>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <NumberInput
              label={t("inputs.geo.latitude")}
              value={draft.lat}
              onChange={(v) => type({ ...draft, lat: v })}
              {...COORDINATE_MARKS}
              decimalScale={6}
              step={0.0001}
              min={-90}
              max={90}
              hideControls
              inputMode="decimal"
              style={{ flex: 1, minWidth: 0 }}
            />
            <NumberInput
              label={t("inputs.geo.longitude")}
              value={draft.lng}
              onChange={(v) => type({ ...draft, lng: v })}
              {...COORDINATE_MARKS}
              decimalScale={6}
              step={0.0001}
              min={-180}
              max={180}
              hideControls
              inputMode="decimal"
              style={{ flex: 1, minWidth: 0 }}
            />
          </Group>
        </>
      )}

      {(geoError || error) && (
        <Text size="xs" c="red">
          {geoError ?? error}
        </Text>
      )}
    </Stack>
  );
}
