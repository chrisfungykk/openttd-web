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
import {
  RoadType, isRoadTile, getRoadBits, getTramBits, RoadBits,
} from './road';
import { getOtherTunnelBridgeEnd, getTransportType, TransportType } from './tunnelbridge';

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
  /**
   * D5 (spec 69 §2): the far end of a tunnel or bridge this tile converts with.
   * Converting half a tunnel is not a thing — both heads and the span change
   * together, so the caller applies this tile *and* this one.
   */
  endTile?: number;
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
  // D5 (spec 69 §2): a rail tunnel or bridge converts as a whole span
  // (rail_cmd.cpp:1666-1730), so it is handled before the plain-tile path.
  if (map.getTileType(tile) === TileType.TunnelBridge) {
    return convertTunnelBridgeTile(ctx, tile, to);
  }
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

/**
 * D5 (spec 69 §2): one rail tunnel or bridge (`CmdConvertRail`'s
 * `MP_TUNNELBRIDGE` case, rail_cmd.cpp:1666-1730).
 *
 * The cost is by **span**, not by track bits: `(length + 2) × RailConvertCost`,
 * the `+2` being the two heads. And the occupancy check covers the whole span
 * rather than the head tile, because a train inside a tunnel is on neither head.
 */
export function convertTunnelBridgeTile(
  ctx: ConvertContext, tile: number, to: RailType,
): ConvertTileResult {
  const { map } = ctx;
  if (getTransportType(map, tile) !== TransportType.Rail) {
    return { converted: false, cost: 0, skip: 'no-track' };
  }
  const end = getOtherTunnelBridgeEnd(map, tile);
  if (end === null) return { converted: false, cost: 0, skip: 'no-track' };

  const from = getRailType(map, tile);
  if (from === to) return { converted: false, cost: 0, skip: 'same-type' };

  if (ctx.ownerOf && ctx.ownerOf(tile) !== ctx.owner) {
    return { converted: false, cost: 0, skip: 'not-yours' };
  }
  // `TunnelBridgeIsFree(tile, endtile)` (:1680): an incompatible conversion
  // needs the *whole span* clear, not just the heads.
  if (!isCompatibleRail(from, to) && ctx.occupied) {
    const lo = Math.min(tile, end);
    const hi = Math.max(tile, end);
    const step = tunnelSpanStep(map, tile, end);
    for (let t = lo; t <= hi; t += step) {
      if (ctx.occupied(t)) return { converted: false, cost: 0, skip: 'occupied' };
    }
  }

  const length = tunnelBridgeSpan(map, tile, end);
  const cost = railConvertCost(from, to, ctx.buildRailPrice, ctx.clearRailPrice) * (length + 2);
  return { converted: true, cost, endTile: end };
}

/**
 * Tiles *between* the two heads (`GetTunnelBridgeLength`): the axis-aligned gap,
 * exclusive of both ends.
 */
export function tunnelBridgeSpan(map: GameMap, a: number, b: number): number {
  const dx = Math.abs(map.tileX(a) - map.tileX(b));
  const dy = Math.abs(map.tileY(a) - map.tileY(b));
  return Math.max(dx, dy) - 1;
}

/** The tile-index stride along a tunnel/bridge's axis (1 along x, sizeX along y). */
function tunnelSpanStep(map: GameMap, a: number, b: number): number {
  return map.tileY(a) === map.tileY(b) ? 1 : map.sizeX;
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

  const inBox = (t: number): boolean => {
    const tx = map.tileX(t);
    const ty = map.tileY(t);
    return tx >= x0 && tx <= x1 && ty >= y0 && ty <= y1;
  };

  const tiles: number[] = [];
  let cost = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tileXY(x, y);
      const r = convertRailTile(ctx, t, toType);
      if (!r.converted) continue;
      // D5 (spec 69 §2): a drag box usually contains *both* ends of a tunnel.
      // Converting from each would double-count the cost, so the pair converts
      // once, from the lower-numbered end (rail_cmd.cpp:1670-1677). With only
      // one end in the box, that end does it and both tiles still change.
      if (r.endTile !== undefined) {
        if (r.endTile < t && inBox(r.endTile)) continue;
        tiles.push(t, r.endTile);
      } else {
        tiles.push(t);
      }
      cost += r.cost;
    }
  }
  return { tiles, cost, ok: tiles.length > 0 };
}

/**
 * `CmdConvertRoad` (road_cmd.cpp:2460-2620).
 *
 * K1 audit: docs/GAP_CODE.md was right that this command was never wired up
 * (unlike its claim about CmdConvertRail, which — see convertRailArea above —
 * is fully implemented). But this sim only ever models one implicit road type
 * per RTT: `RoadType` here (road.ts:64-67) distinguishes road vs tram, not a
 * NewGRF road-type table the way `RailType` distinguishes rail/electric/
 * monorail/maglev. There is no per-tile "which road type" field to convert
 * *from*, so a real drag always finds "from === to" and comes back
 * skip:'same-type' — exactly the outcome CmdConvertRoad gives upstream when
 * you select the type a tile already has. The walk (including the tunnel/
 * bridge span case, mirroring convertTunnelBridgeTile's D5 handling) is wired
 * faithfully so it starts doing real work the day a second road type exists.
 */
export function convertRoadTile(
  ctx: ConvertContext, tile: number, rtt: RoadType,
): ConvertTileResult {
  const { map } = ctx;
  if (map.getTileType(tile) === TileType.TunnelBridge) {
    return convertRoadTunnelBridgeTile(ctx, tile, rtt);
  }
  if (!isRoadTile(map, tile)) return { converted: false, cost: 0, skip: 'no-track' };
  const bits = rtt === RoadType.Tram ? getTramBits(map, tile) : getRoadBits(map, tile);
  if (bits === RoadBits.None) return { converted: false, cost: 0, skip: 'no-track' };
  if (ctx.ownerOf && ctx.ownerOf(tile) !== ctx.owner) {
    return { converted: false, cost: 0, skip: 'not-yours' };
  }
  // Single implicit type per RTT (see doc comment above): "from" is always "to".
  return { converted: false, cost: 0, skip: 'same-type' };
}

/** The MP_TUNNELBRIDGE case of CmdConvertRoad's walk (road_cmd.cpp:2500-2560). */
function convertRoadTunnelBridgeTile(
  ctx: ConvertContext, tile: number, rtt: RoadType,
): ConvertTileResult {
  const { map } = ctx;
  if (getTransportType(map, tile) !== TransportType.Road) {
    return { converted: false, cost: 0, skip: 'no-track' };
  }
  // m3[0] is the tram flag (tunnelbridge.ts makeRoadTunnel/makeRoadBridgeRamp) —
  // a road tunnel/bridge span carries exactly one of road or tram, never both.
  const isTram = (map.m3[tile]! & 1) !== 0;
  if ((rtt === RoadType.Tram) !== isTram) return { converted: false, cost: 0, skip: 'no-track' };
  if (getOtherTunnelBridgeEnd(map, tile) === null) return { converted: false, cost: 0, skip: 'no-track' };
  if (ctx.ownerOf && ctx.ownerOf(tile) !== ctx.owner) {
    return { converted: false, cost: 0, skip: 'not-yours' };
  }
  return { converted: false, cost: 0, skip: 'same-type' };
}

/** `CmdConvertRoad` over a rectangle — see convertRoadTile for why this never
 *  actually converts anything today. */
export function convertRoadArea(
  ctx: ConvertContext, from: number, to: number, rtt: RoadType,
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
      const r = convertRoadTile(ctx, t, rtt);
      if (!r.converted) continue;
      tiles.push(t);
      cost += r.cost;
    }
  }
  return { tiles, cost, ok: tiles.length > 0 };
}
