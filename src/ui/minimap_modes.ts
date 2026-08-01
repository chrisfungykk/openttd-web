/**
 * Minimap view-modes (UI1) — the per-tile colour mapping for the 7 smallmap
 * modes, mirroring OTTD's smallmap (smallmap_gui.cpp): contour, vehicles,
 * industry, routes/linkstats, vegetation, owner. Pure (integer → RGB), so the
 * mapping is unit-testable independent of the canvas render.
 */

import { GameMap, TileType } from '../sim/map';

export enum MinimapMode {
  Contour = 0, Vehicles = 1, Industry = 2, Routes = 3, Vegetation = 4, Owner = 5, LinkStats = 6,
}

export const MINIMAP_MODE_NAMES = ['Contour', 'Vehicles', 'Industry', 'Routes', 'Vegetation', 'Owner', 'Links'];

type RGB = [number, number, number];

const WATER: RGB = [30, 70, 110];
const CLEAR: RGB = [40, 90, 40];
const DIM: RGB = [55, 60, 55];

/** Per-tile RGB for a given minimap mode (smallmap_gui.cpp colour tables). */
export function minimapColor(map: GameMap, t: number, mode: MinimapMode): RGB {
  const type = map.getTileType(t);
  const water = type === TileType.Water;
  const isTransport = type === TileType.Railway || type === TileType.Road ||
    type === TileType.Station || type === TileType.TunnelBridge;

  switch (mode) {
    case MinimapMode.Contour: {
      if (water) return WATER;
      if (type === TileType.Railway || type === TileType.TunnelBridge) return [150, 150, 155];
      if (type === TileType.Road) return [70, 70, 75];
      if (type === TileType.House) return [190, 160, 110];
      if (type === TileType.Industry) return [170, 120, 60];
      if (type === TileType.Station) return [240, 90, 90];
      if (type === TileType.Trees) return [25, 70, 30];
      const h = map.tileHeight(t);
      return [40 + h * 10, 90 + h * 8, 40 + h * 5];
    }
    case MinimapMode.Vehicles:
      // Transport infrastructure bright (where vehicles run), everything else dim.
      return water ? WATER : isTransport ? [230, 230, 90] : DIM;
    case MinimapMode.Industry:
      if (type === TileType.Industry) return [255, 140, 40];
      if (type === TileType.Station) return [240, 90, 90];
      return water ? WATER : DIM;
    case MinimapMode.Routes:
    case MinimapMode.LinkStats:
      if (type === TileType.Station) return [240, 90, 90];
      if (isTransport) return [200, 200, 205];
      return water ? WATER : DIM;
    case MinimapMode.Vegetation:
      if (type === TileType.Trees) return [20, 110, 30];
      if (type === TileType.Clear) return CLEAR;
      return water ? WATER : [90, 90, 80];
    case MinimapMode.Owner: {
      if (water) return WATER;
      const owner = map.m1[t]! & 0x1f;
      if (owner === 0) return [80, 80, 80]; // town/none
      // Deterministic per-owner hue.
      const hue = (owner * 47) & 0xff;
      return [80 + (hue & 0x7f), 60 + ((hue >> 1) & 0x7f), 100 + ((hue >> 2) & 0x3f)];
    }
    default:
      return CLEAR;
  }
}

/**
 * UI1 click-to-scroll — inverse-project a click within the (CSS-stretched)
 * minimap canvas back to a map tile. `offsetX/Y` are pixels inside the displayed
 * canvas of size `dispW×dispH` (getBoundingClientRect), independent of the
 * canvas's intrinsic pixel size. Pure integer math → unit-testable. The result
 * is clamped to the map, so edge/overshoot clicks land on the border tile.
 */
export function minimapClickToTile(
  offsetX: number,
  offsetY: number,
  dispW: number,
  dispH: number,
  mapW: number,
  mapH: number,
): { tileX: number; tileY: number } {
  const clamp = (v: number, hi: number): number => Math.min(Math.max(v, 0), hi);
  const fx = dispW > 0 ? offsetX / dispW : 0;
  const fy = dispH > 0 ? offsetY / dispH : 0;
  return {
    tileX: clamp(Math.floor(fx * mapW), mapW - 1),
    tileY: clamp(Math.floor(fy * mapH), mapH - 1),
  };
}

/** A rectangle in minimap-canvas pixels (the current-view overlay box). */
export interface ViewRect { x: number; y: number; w: number; h: number; }

/**
 * UI1 view-box overlay: project the main viewport's tile footprint (centre
 * `cx,cz`, span `spanX×spanZ` tiles) onto a `dispW×dispH` minimap canvas — the
 * white "current view" rectangle OTTD's smallmap draws (smallmap_gui.cpp
 * DrawVehicles/the viewport frame). Clamped to the canvas. Pure → unit-testable.
 */
export function minimapViewRect(
  cx: number,
  cz: number,
  spanX: number,
  spanZ: number,
  mapW: number,
  mapH: number,
  dispW: number,
  dispH: number,
): ViewRect {
  const px = mapW > 0 ? dispW / mapW : 0;
  const pz = mapH > 0 ? dispH / mapH : 0;
  let x = (cx - spanX / 2) * px;
  let y = (cz - spanZ / 2) * pz;
  let w = spanX * px;
  let h = spanZ * pz;
  if (x < 0) { w += x; x = 0; }
  if (y < 0) { h += y; y = 0; }
  if (x + w > dispW) w = dispW - x;
  if (y + h > dispH) h = dispH - y;
  return { x, y, w: Math.max(0, w), h: Math.max(0, h) };
}

/* ---------------------------------------------------------------- pU legend */

/**
 * A smallmap legend row (pU) — GAP_SCREENS v2 backlog row 5
 * (`WID_SM_LEGEND` / `ENABLE_ALL` / `DISABLE_ALL` / `TOGGLETOWNNAME` /
 * `SHOW_HEIGHT`).
 *
 * Upstream: `smallmap_gui.cpp:46-55` (LegendAndColour) + the per-mode tables
 * `_legend_land_contours:84`, `_legend_vehicles:109`, `_legend_routes:120`,
 * `_legend_vegetation:133`, `_legend_land_owners:150`. Ours carries the colour
 * we actually paint (minimapColor above) rather than an upstream palette index.
 */
export interface LegendEntry {
  label: string;
  colour: RGB;
  /** `show_on_map` (smallmap_gui.cpp:52) — cleared by a legend-row click. */
  shown: boolean;
}

/**
 * Per-mode legend rows, matching the upstream tables' order and wording. Rows
 * name what `minimapColor` actually paints for that mode, so the legend and the
 * canvas cannot drift apart.
 */
export function legendFor(mode: MinimapMode): LegendEntry[] {
  const mk = (label: string, colour: RGB): LegendEntry => ({ label, colour, shown: true });
  switch (mode) {
    case MinimapMode.Contour: // _legend_land_contours:84
      return [
        mk('Roads', [70, 70, 75]),
        mk('Railroads', [150, 150, 155]),
        mk('Stations / airports / docks', [240, 90, 90]),
        mk('Buildings / industries', [190, 160, 110]),
        mk('Trees', [25, 70, 30]),
        mk('Water', WATER),
      ];
    case MinimapMode.Vehicles: // _legend_vehicles:109
      return [
        mk('Transport routes', [230, 230, 90]),
        mk('Water', WATER),
        mk('Other land', DIM),
      ];
    case MinimapMode.Industry:
      return [
        mk('Industries', [255, 140, 40]),
        mk('Stations', [240, 90, 90]),
        mk('Water', WATER),
      ];
    case MinimapMode.Routes: // _legend_routes:120
      return [
        mk('Stations', [240, 90, 90]),
        mk('Transport routes', [200, 200, 205]),
        mk('Water', WATER),
      ];
    // S2 (spec 56): LinkStats draws the cargo-flow overlay on top of the route
    // tiles, so its legend describes the *lines* rather than the tiles.
    case MinimapMode.LinkStats:
      return [
        mk('Stations', [240, 90, 90]),
        mk('Light flow', [90, 160, 240]),
        mk('Heavy flow', [240, 170, 60]),
        mk('Overloaded', [220, 70, 70]),
      ];
    case MinimapMode.Vegetation: // _legend_vegetation:133
      return [
        mk('Trees', [20, 110, 30]),
        mk('Grass land', CLEAR),
        mk('Bare land', [90, 90, 80]),
        mk('Water', WATER),
      ];
    case MinimapMode.Owner: // _legend_land_owners:150
      return [
        mk('Water', WATER),
        mk('No owner / town', [80, 80, 80]),
        mk('Company-owned', [140, 100, 160]),
      ];
    default:
      return [];
  }
}

/** `WID_SM_ENABLE_ALL` / `WID_SM_DISABLE_ALL` (smallmap_gui.cpp legend buttons). */
export function setAllShown(rows: readonly LegendEntry[], shown: boolean): LegendEntry[] {
  return rows.map((r) => ({ ...r, shown }));
}

/** A legend-row click toggles that row's `show_on_map`. */
export function toggleLegendRow(rows: readonly LegendEntry[], index: number): LegendEntry[] {
  return rows.map((r, i) => (i === index ? { ...r, shown: !r.shown } : { ...r }));
}

/**
 * Ctrl-click a legend row: isolate it (that row on, every other off). If it is
 * already the only row shown, the click restores all rows — upstream's
 * click-to-isolate / click-again-to-restore behaviour.
 */
export function isolateLegendRow(rows: readonly LegendEntry[], index: number): LegendEntry[] {
  const onlyThis = rows.every((r, i) => r.shown === (i === index));
  if (onlyThis) return setAllShown(rows, true);
  return rows.map((r, i) => ({ ...r, shown: i === index }));
}

/** Overlay label toggles (`WID_SM_TOGGLETOWNNAME`, `SHOW_HEIGHT`, `SHOW_IND_NAMES`). */
export interface MinimapOverlays {
  townNames: boolean;
  heights: boolean;
  industryNames: boolean;
}

export const DEFAULT_MINIMAP_OVERLAYS: MinimapOverlays = {
  townNames: false,
  heights: false,
  industryNames: false,
};

/**
 * Colour lookup honouring the legend: a tile whose legend row is hidden falls
 * back to the dim "not shown" colour, which is how upstream's `show_on_map`
 * filtering reads on the canvas.
 */
export function minimapColorFiltered(
  map: GameMap,
  t: number,
  mode: MinimapMode,
  legend: readonly LegendEntry[],
): RGB {
  const c = minimapColor(map, t, mode);
  const row = legend.find((r) => r.colour[0] === c[0] && r.colour[1] === c[1] && r.colour[2] === c[2]);
  if (row && !row.shown) return DIM;
  return c;
}
