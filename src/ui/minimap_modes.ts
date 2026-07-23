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
