/** Where the map pickers draw their background from. */
export interface MapTiles {
  /**
   * A PMTiles file (one vector tile archive on any static host that answers range requests) the maps draw
   * themselves. When set, the pickers load `protomaps-leaflet` and fetch from this address only; when empty
   * they use the raster `url` below.
   */
  pmtiles?: string;
  /** Raster tile address (a Leaflet template: `{z}`, `{x}`, `{y}`, optionally `{s}`). Default: OpenStreetMap's public tiles. */
  url?: string;
  /** Credit line shown on the map, as HTML. Default: the credit that goes with the source in use. */
  attribution?: string;
  /** Look of the vector map: `light`, `dark`, `white`, `grayscale` or `black`. Default `light`. */
  flavor?: string;
  /** Language of the labels on the vector map (an ISO 639-1 code). Default `en`. */
  lang?: string;
  /** Closest zoom the map allows. Default 19; a vector archive keeps its lines sharp past its own last zoom level. */
  maxZoom?: number;
}

/** The resolved source the pickers draw: either a vector archive or a raster template. */
export type ResolvedMapTiles =
  | {
      kind: "vector";
      pmtiles: string;
      attribution: string;
      flavor: string;
      lang: string;
      maxZoom: number;
    }
  | { kind: "raster"; url: string; attribution: string; maxZoom: number };

export const OSM_RASTER = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const PROTOMAPS_ATTRIBUTION =
  '<a href="https://protomaps.com">Protomaps</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const TAG = 'meta[name="map-tiles"]';

let configured: MapTiles | undefined;

/**
 * Chooses where every map picker gets its tiles, once at start-up. A host that serves one build for many
 * deployments can instead write the choice into the page it serves, so the build stays the same:
 *
 *   <meta name="map-tiles" content='{"pmtiles":"https://tiles.example.com/id.pmtiles","lang":"id"}'>
 *
 * A call to `setMapTiles` wins over the tag. With neither, the pickers use OpenStreetMap's public raster tiles.
 * Pass `undefined` to remove the choice.
 */
export function setMapTiles(tiles: MapTiles | undefined): void {
  configured = tiles;
}

const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const httpAddress = (v: unknown): string | undefined => {
  const s = text(v);
  return s && /^https?:\/\/\S+$/i.test(s) ? s : undefined;
};

/** The choice written into the page, or nothing; a malformed tag costs only the choice, never the page. */
export function fromPage(doc: Document = document): MapTiles {
  try {
    const raw = JSON.parse(doc.querySelector<HTMLMetaElement>(TAG)?.content ?? "{}") as Record<
      string,
      unknown
    >;
    const maxZoom =
      typeof raw.maxZoom === "number" && raw.maxZoom > 0 ? Math.min(22, raw.maxZoom) : undefined;
    return {
      pmtiles: httpAddress(raw.pmtiles),
      url: httpAddress(raw.url),
      attribution: text(raw.attribution),
      flavor: text(raw.flavor),
      lang: text(raw.lang),
      maxZoom,
    };
  } catch {
    return {};
  }
}

/** What the pickers draw now: the registered choice, else the page's tag, else OpenStreetMap's raster tiles. */
export function getMapTiles(doc: Document = document): ResolvedMapTiles {
  const c = configured ?? fromPage(doc);
  if (c.pmtiles) {
    return {
      kind: "vector",
      pmtiles: c.pmtiles,
      attribution: c.attribution ?? PROTOMAPS_ATTRIBUTION,
      flavor: c.flavor ?? "light",
      lang: c.lang ?? "en",
      maxZoom: c.maxZoom ?? 19,
    };
  }
  return {
    kind: "raster",
    url: c.url ?? OSM_RASTER,
    attribution: c.attribution ?? OSM_ATTRIBUTION,
    maxZoom: c.maxZoom ?? 19,
  };
}
