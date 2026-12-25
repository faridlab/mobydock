import type { Layer } from "leaflet";
import * as Leaflet from "leaflet";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

interface VectorTilesProps {
  /** The PMTiles file to draw. */
  pmtiles: string;
  attribution: string;
  flavor: string;
  lang: string;
  maxZoom: number;
  /** Called once when the archive cannot be read (wrong address, no range support, blocked by CORS or CSP). */
  onError?: () => void;
}

/**
 * Asks the file for its first two bytes. A host that answers 206 can serve the tile reads the map makes; one that
 * answers 200 would send the whole archive to every picker, so it counts as failed, and the body is dropped.
 */
export async function archiveReadable(address: string, signal?: AbortSignal): Promise<boolean> {
  const stop = new AbortController();
  signal?.addEventListener("abort", () => stop.abort(), { once: true });
  try {
    const response = await fetch(address, { headers: { Range: "bytes=0-1" }, signal: stop.signal });
    return response.status === 206;
  } catch {
    return false;
  } finally {
    stop.abort();
  }
}

/**
 * A vector basemap read from one PMTiles file, drawn on canvas by `protomaps-leaflet` (loaded on first use, so a
 * picker on raster tiles never carries it). Drawn with system fonts: nothing but the archive is fetched.
 */
export function VectorTiles({
  pmtiles,
  attribution,
  flavor,
  lang,
  maxZoom,
  onError,
}: VectorTilesProps) {
  const map = useMap();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `map` is stable; the source is the trigger, `onError` is read once
  useEffect(() => {
    let layer: Layer | undefined;
    let gone = false;
    const abort = new AbortController();
    // protomaps-leaflet reads Leaflet from the page's global, which Leaflet only sets in some builds.
    const scope = globalThis as { L?: unknown };
    scope.L ??= Leaflet;
    void import("protomaps-leaflet").then(async ({ leafletLayer }) => {
      if (gone) return;
      layer = leafletLayer({
        url: pmtiles,
        attribution,
        flavor,
        lang,
        maxZoom,
      }) as unknown as Layer;
      layer.addTo(map);
      if (!(await archiveReadable(pmtiles, abort.signal)) && !gone) onError?.();
    });
    return () => {
      gone = true;
      abort.abort();
      layer?.remove();
    };
  }, [pmtiles, attribution, flavor, lang, maxZoom]);
  return null;
}
