// Basemap sources, kept in one place so every map in the app stays consistent.
//
// CARTO's free basemaps now answer with an "API KEY REQUIRED" watermark tile, so the
// map had no streets. Both sources below are free and need no key:
//   * OpenFreeMap — vector styles for the MapLibre maps (https://openfreemap.org)
//   * OpenStreetMap — raster tiles for the Leaflet ops map (usage policy:
//     https://operations.osmfoundation.org/policies/tiles/ — fine for a demo, not
//     for heavy production traffic).

export const MAPLIBRE_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const LEAFLET_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const LEAFLET_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
