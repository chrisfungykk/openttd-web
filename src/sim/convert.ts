/**
 * Track/road type conversion (S6, spec 60 §3) — pure.
 *
 * `RailConvertCost` (rail.h:456-474), `RoadConvertCost` (road.h:269-276) and
 * the per-tile walk of `CmdConvertRail` (rail_cmd.cpp:1539-1760) /
 * `CmdConvertRoad` (road_cmd.cpp:2460-2620).
 */

import { GameMap, TileType } from './map';
import {
  RailType, RAIL_COST_MULT, hasPowerOnRail, isCompatibleRail,
  getRailType, getRailTileType, RailTileType, getTrackBits, TrackBits,
} from './rail';
import { RoadType } from './road';

/** `RailBuildCost(rt)` — the build price scaled by the type's multiplier. */
export function railBuildCost(rt: RailType, buildRailPrice: number): number {
  return Math.trunc((buildRailPrice * RAIL_COST_MULT[rt]) / 8);
}

/** `RailClearCost(rt)` — negative, as clearing pays back (pricebase.h:38). */
export function railClearCost(rt: RailType, clearRailPrice: number): number {
  return Math.trunc((clearRailPrice * RAIL_COST_MULT[rt]) / 8);
}

/**
 * `RailConvertCost` (rail.h:456-474), **per track bit**.
 *
 * Converting between *related* types (rail↔electric) costs an eighth of the new
 * track plus any price difference — labour plus materials — and never more than
 * tearing it up and rebuilding. Unrelated types pay the full rebuild.
 */
export function railConvertCost(
  from: RailType, to: RailType, buildRailPrice: number, clearRailPrice: number,
): number {
  const rebuild = railBuildCost(to, buildRailPrice) + railClearCost(from, clearRailPrice);
  if (hasPowerOnRail(from, to) || hasPowerOnRail(to, from)) {
    const buildTo = railBuildCost(to, buildRailPrice);
    const buildFrom = railBuildCost(from, buildRailPrice);
    const upgrade = Math.trunc(buildTo / 8) + Math.max(0, buildTo - buildFrom);
    return Math.min(upgrade, rebuild);
  }
  return rebuild;
}

/**
 * `RoadConvertCost` (road.h:269-276). Same type is **free** — which is what
 * makes building a road stop over existing road cost nothing — and otherwise
 * it is exactly build + clear, with no upgrade discount.
 */
export function roadConvertCost(
  from: RoadType, to: RoadType, buildRoadPrice: number, clearRoadPrice: number,
): number {
  if (from === to) return 0;
  return buildRoadPrice + clearRoadPrice;
}

/**
 * Track pieces on a tile for costing (rail_cmd.cpp:1655-1665): the bit count,
 * squared when the tracks overlap — upstream's "a crossing costs more than two
 * straights" rule.
 */
export function trackPieces(bits: number): number {
  const n = countBits(bits);
  return tracksOverlap(bits) ? n * n : n;
}

function countBits(x: number): number {
  let n = 0;
  let v = x;
  while (v !== 0) { n += v & 1; v >>>= 1; }
  return n;
}

/** `TracksOverlap` — both diagonals, or a diagonal plus a crossing straight. */
function tracksOverlap(bits: number): boolean {
  const x = (bits & TrackBits.X) !== 0;
  const y = (bits & TrackBits.Y) !== 0;
  if (x && y) return true;
  const upper = (bits & TrackBits.Upper) !== 0;
  const lower = (bits & TrackBits.Lower) !== 0;
  const left = (bits & TrackBits.Left) !== 0;
  const right = (bits & TrackBits.Right) !== 0;
  return (upper && lower) || (left && right);
}

/** Why a tile was skipped or refused. */
export type ConvertSkip = 'no-track' | 'same-type' | 'not-yours' | 'occupied';

export interface ConvertTileResult {
  converted: boolean;
  cost: number;
  skip?: ConvertSkip;
}

export interface ConvertContext {
  map: GameMap;
  buildRailPrice: number;
  clearRailPrice: number;
  /** The company doing the converting. */
  owner: number;
  /** True when a train sits on this tile (blocks an incompatible conversion). */
  occupied?: (tile: number) => boolean;
  /** Tile owner, for the ownership check. */
  ownerOf?: (tile: number) => number;
}

/**
 * One tile of `CmdConvertRail`'s walk (rail_cmd.cpp:1554-1680).
 *
 * A tile with no track is *skipped*, not an error — that is what lets a player
 * drag a conversion box across mixed terrain and convert only the rails in it.
 */
export function convertRailTile(
  ctx: ConvertContext, tile: number, to: RailType,
): ConvertTileResult {
  const { map } = ctx;
  if (map.getTileType(tile) !== TileType.Railway) return { converted: false, cost: 0, skip: 'no-track' };

  const from = getRailType(map, tile);
  if (from === to) return { converted: false, cost: 0, skip: 'same-type' };

  if (ctx.ownerOf && ctx.ownerOf(tile) !== ctx.owner) {
    return { converted: false, cost: 0, skip: 'not-yours' };
  }
  // An incompatible conversion needs the tile clear; a compatible one (rail
  // <-> electric) can be done under a train.
  if (!isCompatibleRail(from, to) && ctx.occupied?.(tile)) {
    return { converted: false, cost: 0, skip: 'occupied' };
  }

  const bits = getRailTileType(map, tile) === RailTileType.Depot ? 1 : getTrackBits(map, tile);
  const pieces = trackPieces(bits);
  const cost = railConvertCost(from, to, ctx.buildRailPrice, ctx.clearRailPrice) * pieces;
  return { converted: true, cost };
}

/** Write a tile's rail type — the inverse of `getRailType` (rail.ts:194). */
export function setRailType(map: GameMap, tile: number, rt: RailType): void {
  map.m8[tile] = ((map.m8[tile]! & ~0x3f) | (rt & 0x3f)) & 0xffff;
}

export interface ConvertAreaResult {
  /** Tiles actually converted. */
  tiles: number[];
  cost: number;
  /** True when at least one tile converted (upstream's `found_convertible_track`). */
  ok: boolean;
}

/**
 * `CmdConvertRail` over a rectangle (rail_cmd.cpp:1552-1553 + the loop).
 * Returns the tiles to convert and the total cost; the caller applies them, so
 * the walk stays pure.
 */
export function convertRailArea(
  ctx: ConvertContext, from: number, to: number, toType: RailType,
): ConvertAreaResult {
  const { map } = ctx;
  const x0 = Math.min(map.tileX(from), map.tileX(to));
  const x1 = Math.max(map.tileX(from), map.tileX(to));
  const y0 = Math.min(map.tileY(from), map.tileY(to));
  const y1 = Math.max(map.tileY(from), map.tileY(to));

  const tiles: number[] = [];
  let cost = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tileXY(x, y);
      const r = convertRailTile(ctx, t, toType);
      if (!r.converted) continue;
      tiles.push(t);
      cost += r.cost;
    }
  }
  return { tiles, cost, ok: tiles.length > 0 };
}
