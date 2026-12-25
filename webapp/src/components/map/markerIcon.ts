import L from "leaflet";
import iconUrl from "leaflet/dist/images/marker-icon.png";
import iconRetinaUrl from "leaflet/dist/images/marker-icon-2x.png";
import shadowUrl from "leaflet/dist/images/marker-shadow.png";

/**
 * Leaflet's default marker icon is loaded via CSS-relative paths that Vite's
 * bundler rewrites incorrectly, so markers render blank. The fix is to build an
 * explicit `L.icon` from Vite-imported asset URLs and use it on every Marker.
 */
export const defaultMarkerIcon = L.icon({
  iconRetinaUrl,
  iconUrl,
  shadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});
