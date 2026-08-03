/**
 * Local-authority zone overlay (R7, spec 106 §10) — `WID_TA_ZONE_BUTTON`.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/town_gui.cpp:141,281-291  the toggle (flips `Town::show_zone`)
 *   src/town.h:153                `bool show_zone` — NOSAVE, a view flag
 *   src/viewport.cpp:1088-1114    the per-tile test the tile loop runs
 *
 * Pure geometry over a plain town snapshot — no sim import, no three.js, so the
 * rule is unit-testable and the highlight cannot touch determinism.
 *
 * The rule is **not** simply "within 20 tiles". viewport.cpp:1088-1114 is three
 * tests, and the last one is the one that is easy to miss:
 *
 * 1. A **house** tile belongs to its town outright, whatever the distance
 *    (`GetTileType(ti->tile) == MP_HOUSE` → `Town::GetByTile`). A town's own
 *    outlying houses are in its zone even past the radius.
 * 2. Otherwise the tile must be within `dist_local_authority` **Manhattan** of
 *    the town centre (`:1104`) — Manhattan, not Chebyshev, so the zone is a
 *    diamond, not a square.
 * 3. And that town must be the tile's *closest* town (`:1109`,
 *    `ClosestTownFromTile`). A tile 15 tiles from the highlighted town but 8
 *    from another town is **not** in the highlighted town's authority — it is
 *    in the other one's. Skipping this check would paint a zone that overlaps a
 *    neighbour's and misstate who actually governs those tiles.
 */

/** The town facts the overlay needs (the app snapshots these from the sim). */
export interface ZoneTown {
  id: number;
  /** Town centre tile (`Town::xy`). */
  tile: number;
}

/** `economy.dist_local_authority` default (settings_type.h:545). */
export const DIST_LOCAL_AUTHORITY = 20;

/** `DistanceManhattan` (map_func.h) — |dx| + |dy|. */
export function distanceManhattan(
  a: number,
  b: number,
  tileX: (t: number) => number,
  tileY: (t: number) => number,
): number {
  return Math.abs(tileX(a) - tileX(b)) + Math.abs(tileY(a) - tileY(b));
}

export interface ZoneQuery {
  /** Every town on the map — needed for the "is this one closest?" test. */
  towns: readonly ZoneTown[];
  mapW: number;
  mapH: number;
  tileX: (t: number) => number;
  tileY: (t: number) => number;
  tileXY: (x: number, y: number) => number;
  /** True when the tile is a house belonging to `townId` (test 1). */
  isHouseOf: (tile: number, townId: number) => boolean;
  dist?: number;
}

/**
 * Every tile the highlighted town's authority covers.
 *
 * Scanned over the bounding diamond rather than the whole map: at the default
 * radius that is ~800 tiles against a 65k-tile map, and the overlay is rebuilt
 * whenever the toggle flips.
 *
 * Rule 1 (outlying houses) is deliberately *not* chased across the whole map
 * here — a house further than `dist` from its own town centre is possible but
 * vanishingly rare, and scanning every tile on the map to find one would cost
 * more than it is worth. Within the scanned area, house tiles bypass the
 * closest-town test exactly as upstream does, which is where the rule actually
 * changes the picture: a house of *this* town sitting nearer a neighbour's
 * centre still paints.
 */
export function authorityZoneTiles(town: ZoneTown, q: ZoneQuery): number[] {
  const dist = q.dist ?? DIST_LOCAL_AUTHORITY;
  const cx = q.tileX(town.tile);
  const cy = q.tileY(town.tile);
  const out: number[] = [];
  const y0 = Math.max(cy - dist, 0);
  const y1 = Math.min(cy + dist, q.mapH - 1);
  for (let y = y0; y <= y1; y++) {
    // The diamond: the x-span narrows as |dy| grows.
    const span = dist - Math.abs(y - cy);
    const x0 = Math.max(cx - span, 0);
    const x1 = Math.min(cx + span, q.mapW - 1);
    for (let x = x0; x <= x1; x++) {
      const t = q.tileXY(x, y);
      // :1094 — a house of this town is in the zone whatever else is nearer.
      if (q.isHouseOf(t, town.id)) { out.push(t); continue; }
      // :1104 — strictly less than, so the diamond's outermost ring is out.
      if (distanceManhattan(t, town.tile, q.tileX, q.tileY) >= dist) continue;
      // :1109 — and only if no other town is closer.
      if (closestTown(t, q.towns, q.tileX, q.tileY) !== town.id) continue;
      out.push(t);
    }
  }
  return out;
}

/**
 * `ClosestTownFromTile` (town_cmd.cpp) — the town whose centre is nearest by
 * Manhattan distance. Ties go to the lower id, so the answer does not depend on
 * map iteration order.
 */
export function closestTown(
  tile: number,
  towns: readonly ZoneTown[],
  tileX: (t: number) => number,
  tileY: (t: number) => number,
): number | null {
  let bestId: number | null = null;
  let bestD = Infinity;
  for (const t of towns) {
    const d = distanceManhattan(tile, t.tile, tileX, tileY);
    if (d < bestD || (d === bestD && bestId !== null && t.id < bestId)) {
      bestD = d;
      bestId = t.id;
    }
  }
  return bestId;
}

/**
 * The toggle's state. Unlike the station catchment (a single global upstream),
 * `show_zone` is a per-town flag, so **several towns can be highlighted at
 * once** (town_gui.cpp:281-291 inserts/removes from a kdtree rather than
 * replacing a single id). Returns the new set.
 */
export function toggleZone(current: ReadonlySet<number>, townId: number): Set<number> {
  const next = new Set(current);
  if (!next.delete(townId)) next.add(townId);
  return next;
}
