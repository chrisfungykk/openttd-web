/**
 * Station catchment overlay (pU) — GAP_SCREENS v2 backlog row 1
 * (`WID_SV_CATCHMENT` / `WID_TV_CATCHMENT` / `WID_W_CATCHMENT`).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/station.cpp:366-381    Station::GetCatchmentRect — the station's tile
 *                              rect grown by the catchment radius, clamped to
 *                              the map edges
 *   src/station_gui.cpp:1435-1437 the CATCHMENT toggle button state
 *                              (`_viewport_highlight_station`)
 *
 * Pure geometry over a plain station snapshot: no sim import, no three.js, so
 * the overlay maths are unit-testable and cannot touch determinism (the
 * highlight is read-only presentation).
 */

/** The station facts the overlay needs (the app snapshots these from the sim). */
export interface CatchmentStation {
  id: number;
  /** Every tile the station occupies (platforms / stops / airport / dock). */
  tiles: readonly number[];
  /** Per-type catchment radius (CA_TRAIN 4, CA_BUS/TRUCK 3, CA_DOCK/AIR 5). */
  radius: number;
}

/** An inclusive tile rect in map coordinates. */
export interface CatchmentRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Station::GetCatchmentRect (station.cpp:366-381): the bounding box of the
 * station's tiles, grown by the catchment radius on each side and clamped to
 * the map. Returns null for a station with no tiles (upstream asserts a
 * non-empty rect; we degrade instead).
 */
export function catchmentRect(
  st: CatchmentStation,
  mapW: number,
  mapH: number,
  tileX: (t: number) => number,
  tileY: (t: number) => number,
): CatchmentRect | null {
  if (st.tiles.length === 0) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const t of st.tiles) {
    const x = tileX(t);
    const y = tileY(t);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return {
    left: Math.max(left - st.radius, 0), // :374
    top: Math.max(top - st.radius, 0), // :375
    right: Math.min(right + st.radius, mapW - 1), // :376 Map::MaxX()
    bottom: Math.min(bottom + st.radius, mapH - 1), // :377 Map::MaxY()
  };
}

/**
 * Every tile inside the catchment rect, as tile indices — what the viewport
 * highlight paints. Returns an empty array when the station has no tiles.
 */
export function catchmentTiles(
  st: CatchmentStation,
  mapW: number,
  mapH: number,
  tileX: (t: number) => number,
  tileY: (t: number) => number,
  tileXY: (x: number, y: number) => number,
): number[] {
  const r = catchmentRect(st, mapW, mapH, tileX, tileY);
  if (!r) return [];
  const out: number[] = [];
  for (let y = r.top; y <= r.bottom; y++) {
    for (let x = r.left; x <= r.right; x++) out.push(tileXY(x, y));
  }
  return out;
}

/**
 * The catchment toggle's state (station_gui.cpp:1435-1437): at most one station
 * is highlighted at a time, and clicking the lowered button clears it —
 * `_viewport_highlight_station` is a single global.
 */
export function toggleCatchment(current: number | null, stationId: number): number | null {
  return current === stationId ? null : stationId;
}

/** Human-readable summary for the station window's catchment row. */
export function catchmentSummary(st: CatchmentStation, r: CatchmentRect | null): string {
  if (!r) return 'Catchment: (no tiles)';
  const w = r.right - r.left + 1;
  const h = r.bottom - r.top + 1;
  return `Catchment: radius ${st.radius} · ${w}×${h} tiles`;
}
