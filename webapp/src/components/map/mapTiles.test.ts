import { afterEach, describe, expect, it } from "vitest";
import {
  fromPage,
  getMapTiles,
  OSM_ATTRIBUTION,
  OSM_RASTER,
  PROTOMAPS_ATTRIBUTION,
  setMapTiles,
} from "./mapTiles";

const page = (content?: string) => {
  const doc = document.implementation.createHTMLDocument("t");
  if (content !== undefined) {
    const meta = doc.createElement("meta");
    meta.name = "map-tiles";
    meta.content = content;
    doc.head.appendChild(meta);
  }
  return doc;
};

afterEach(() => setMapTiles(undefined));

describe("where the map draws its tiles from", () => {
  it("is OpenStreetMap's raster tiles until something else is set", () => {
    expect(getMapTiles(page())).toEqual({
      kind: "raster",
      url: OSM_RASTER,
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    });
  });

  it("reads a PMTiles file from the page's tag", () => {
    const tiles = getMapTiles(
      page('{"pmtiles":"https://tiles.example.com/id.pmtiles","lang":"id"}'),
    );
    expect(tiles).toEqual({
      kind: "vector",
      pmtiles: "https://tiles.example.com/id.pmtiles",
      attribution: PROTOMAPS_ATTRIBUTION,
      flavor: "light",
      lang: "id",
      maxZoom: 19,
    });
  });

  it("lets setMapTiles win over the page, and take it back", () => {
    const doc = page('{"pmtiles":"https://tiles.example.com/id.pmtiles"}');
    setMapTiles({ url: "https://tiles.example.net/{z}/{x}/{y}.png", attribution: "Example" });
    expect(getMapTiles(doc)).toMatchObject({
      kind: "raster",
      url: "https://tiles.example.net/{z}/{x}/{y}.png",
      attribution: "Example",
    });
    setMapTiles(undefined);
    expect(getMapTiles(doc).kind).toBe("vector");
  });

  it("ignores an address that is not http(s), and a malformed tag", () => {
    expect(fromPage(page('{"pmtiles":"javascript:alert(1)"}')).pmtiles).toBeUndefined();
    expect(getMapTiles(page("{not json")).kind).toBe("raster");
  });
});
