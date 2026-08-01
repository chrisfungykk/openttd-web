/**
 * Rail-station picker model (U3, spec 49 §1) — pure.
 *
 * Upstream keeps the selection in client settings rather than the window
 * (`rail_gui.cpp:209-216`: `station_numtracks`, `station_platlength`,
 * `station_dragdrop`, `station_show_coverage`), and the placement path reads
 * them at click time (`:196-230`). So the picker is a small state object plus
 * the two derivations the placement path performs.
 *
 * No sim import, no DOM — `src/ui/pix/picker_station.ts` renders it.
 */

import { catchmentRect, type CatchmentRect } from '../catchment';

/** Upstream allows 1..7 platforms and 1..7 tiles of length (WID_BRAS_*_1..7). */
export const MIN_PLATFORMS = 1;
export const MAX_PLATFORMS = 7;
export const MIN_LENGTH = 1;
export const MAX_LENGTH = 7;

export interface StationPickerState {
  /** `station_numtracks` — platform count. */
  platforms: number;
  /** `station_platlength` — tiles per platform. */
  length: number;
  /** PLATFORM_DIR_X (0) / PLATFORM_DIR_Y (1). */
  axis: 0 | 1;
  /** `station_dragdrop` — size comes from the drag rect instead. */
  dragdrop: boolean;
  /** `station_show_coverage` — preview the catchment area. */
  coverage: boolean;
}

export function defaultStationPicker(): StationPickerState {
  // Upstream's defaults (settings: station_numtracks 1, station_platlength 1).
  return { platforms: 1, length: 1, axis: 0, dragdrop: false, coverage: false };
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(Math.max(Math.round(v), lo), hi);

/** Set the platform count, clamped to the button range. */
export function setPlatforms(s: StationPickerState, n: number): StationPickerState {
  return { ...s, platforms: clamp(n, MIN_PLATFORMS, MAX_PLATFORMS), dragdrop: false };
}

/** Set the platform length, clamped to the button range. */
export function setLength(s: StationPickerState, n: number): StationPickerState {
  return { ...s, length: clamp(n, MIN_LENGTH, MAX_LENGTH), dragdrop: false };
}

/**
 * Size derived from a drag rect (rail_gui.cpp:205-213). The rect's width and
 * height map onto platforms/length swapped by axis, each clamped to 1..7.
 */
export function dragSize(
  axis: 0 | 1,
  x0: number, y0: number, x1: number, y1: number,
): { platforms: number; length: number } {
  const w = Math.abs(x1 - x0) + 1;
  const h = Math.abs(y1 - y0) + 1;
  return axis === 0
    ? { platforms: clamp(h, MIN_PLATFORMS, MAX_PLATFORMS), length: clamp(w, MIN_LENGTH, MAX_LENGTH) }
    : { platforms: clamp(w, MIN_PLATFORMS, MAX_PLATFORMS), length: clamp(h, MIN_LENGTH, MAX_LENGTH) };
}

/** The opts our existing `station` tool consumes (app/tools/actions.ts). */
export function stationToolOpts(s: StationPickerState): Record<string, number> {
  return { axis: s.axis, platforms: s.platforms, length: s.length };
}

/**
 * The tiles a station placed at (x,y) would occupy. Axis X lays platforms out
 * along +y and length along +x; axis Y swaps them — matching
 * `StationManager.build`'s own footprint.
 */
export function plannedTiles(
  s: StationPickerState,
  x: number, y: number,
  tileXY: (x: number, y: number) => number,
): number[] {
  const w = s.axis === 0 ? s.length : s.platforms;
  const h = s.axis === 0 ? s.platforms : s.length;
  const out: number[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) out.push(tileXY(x + dx, y + dy));
  }
  return out;
}

/**
 * The catchment rect the planned station would have — the *same*
 * `catchmentRect` (station.cpp:366-381) the built-station overlay uses, so the
 * preview and the real highlight cannot drift.
 */
export function plannedCatchment(
  s: StationPickerState,
  x: number, y: number,
  radius: number,
  mapW: number, mapH: number,
  tileXY: (x: number, y: number) => number,
  tileX: (t: number) => number,
  tileY: (t: number) => number,
): CatchmentRect | null {
  const tiles = plannedTiles(s, x, y, tileXY);
  return catchmentRect({ id: -1, tiles, radius }, mapW, mapH, tileX, tileY);
}

/** Summary line for the picker window, e.g. `2 platforms × 4 tiles (X)`. */
export function stationSummary(s: StationPickerState): string {
  if (s.dragdrop) return 'Drag to size';
  const plat = s.platforms === 1 ? 'platform' : 'platforms';
  const len = s.length === 1 ? 'tile' : 'tiles';
  return `${s.platforms} ${plat} × ${s.length} ${len} (${s.axis === 0 ? 'X' : 'Y'})`;
}
