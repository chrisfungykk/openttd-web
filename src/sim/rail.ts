/**
 * Rail construction — tracks, depots, foundations, costs.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/track_type.h:19-54 (Track/TrackBits)
 *   src/rail_map.h (tile encoding, RailTileType)
 *   src/rail.h:428-470 (cost formulas)
 *   src/table/railtypes.h (cost multipliers)
 *   src/rail_cmd.cpp:258-406 (foundation tables, CheckRailSlope)
 *   src/rail_cmd.cpp:423-604 (CmdBuildSingleRail), 606+ (remove), 961+ (depot)
 * Spec: docs/spec/05-rail.md
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { clearTileClearCost, makeClear, ClearGround } from './clear';

export enum Track {
  X = 0,
  Y = 1,
  Upper = 2,
  Lower = 3,
  Left = 4,
  Right = 5,
}

export enum TrackBits {
  None = 0,
  X = 1,
  Y = 2,
  Upper = 4,
  Lower = 8,
  Left = 16,
  Right = 32,
  Cross = 3,
  Horz = 12,
  Vert = 48,
  All = 63,
}

export enum RailType {
  Rail = 0,
  Electric = 1,
  Monorail = 2,
  Maglev = 3,
}

/** table/railtypes.h cost multipliers. */
export const RAIL_COST_MULT: Record<RailType, number> = {
  [RailType.Rail]: 8,
  [RailType.Electric]: 12,
  [RailType.Monorail]: 16,
  [RailType.Maglev]: 24,
};

/** Compatibility (powered-on): rail↔electric share power partially. */
export function hasPowerOnRail(engineRt: RailType, tileRt: RailType): boolean {
  if (engineRt === tileRt) return true;
  // Rail engines run on electric rail (railtypes.h powered_railtypes)
  if (engineRt === RailType.Rail && tileRt === RailType.Electric) return true;
  return false;
}

export function isCompatibleRail(tileRt: RailType, buildRt: RailType): boolean {
  // compatible_railtypes: rail & electric mutually compatible; others self-only
  if (tileRt === buildRt) return true;
  const pair = (a: RailType, b: RailType): boolean =>
    (a === RailType.Rail && b === RailType.Electric) || (a === RailType.Electric && b === RailType.Rail);
  return pair(tileRt, buildRt);
}

export enum RailTileType {
  Normal = 0,
  Signals = 1,
  Depot = 3,
}

export enum Foundation {
  None = 0,
  Leveled = 1,
  InclinedX = 2,
  InclinedY = 3,
  SteepBoth = 4,
  SteepLower = 5,
  /** Halftile foundations keyed by corner (renderer detail). */
  HalftileW = 6,
  HalftileS = 7,
  HalftileE = 8,
  HalftileN = 9,
  Invalid = 255,
}

// rail_cmd.cpp:259-278
const VALID_TRACKS_WITHOUT_FOUNDATION: readonly TrackBits[] = [
  TrackBits.All, TrackBits.Right, TrackBits.Upper, TrackBits.X,
  TrackBits.Left, TrackBits.None, TrackBits.Y, TrackBits.Lower,
  TrackBits.Lower, TrackBits.Y, TrackBits.None, TrackBits.Left,
  TrackBits.X, TrackBits.Upper, TrackBits.Right,
];

// rail_cmd.cpp:281-300
const VALID_TRACKS_ON_LEVELED_FOUNDATION: readonly TrackBits[] = [
  TrackBits.None, TrackBits.Left, TrackBits.Lower, TrackBits.Y | TrackBits.Lower | TrackBits.Left,
  TrackBits.Right, TrackBits.All, TrackBits.X | TrackBits.Lower | TrackBits.Right, TrackBits.All,
  TrackBits.Upper, TrackBits.X | TrackBits.Upper | TrackBits.Left, TrackBits.All, TrackBits.All,
  TrackBits.Y | TrackBits.Upper | TrackBits.Right, TrackBits.All, TrackBits.All,
];

/** TracksOverlap (track_func.h): ≥2 tracks overlap unless exactly HORZ or VERT. */
export function tracksOverlap(bits: TrackBits): boolean {
  if ((bits & (bits - 1)) === 0) return false; // 0 or 1 bit
  return bits !== TrackBits.Horz && bits !== TrackBits.Vert;
}

/** GetRailFoundation — rail_cmd.cpp:302-380 (non-steep paths). */
export function getRailFoundation(tileh: Slope, bits: TrackBits): Foundation {
  if (bits === TrackBits.None) return Foundation.None;

  if (tileh & Slope.Steep) {
    // Steep slope: only single-corner tracks on the raised corner side
    const raised = tileh & 0xf;
    let higherTrack: TrackBits;
    let lowerTrack: TrackBits;
    // Steep slope raised corner: exactly 3 bits set; the missing corner is lowest,
    // opposite is 2 up. Upstream maps corner→track: N→Upper, S→Lower, W→Left, E→Right
    if (raised === (Slope.N | Slope.W | Slope.E)) { higherTrack = TrackBits.Upper; lowerTrack = TrackBits.Lower; }
    else if (raised === (Slope.S | Slope.W | Slope.E)) { higherTrack = TrackBits.Lower; lowerTrack = TrackBits.Upper; }
    else if (raised === (Slope.N | Slope.S | Slope.W)) { higherTrack = TrackBits.Left; lowerTrack = TrackBits.Right; }
    else if (raised === (Slope.N | Slope.S | Slope.E)) { higherTrack = TrackBits.Right; lowerTrack = TrackBits.Left; }
    else return Foundation.Invalid;

    if ((bits & ~(higherTrack | lowerTrack)) !== 0) return Foundation.Invalid;
    return (bits & higherTrack) !== 0 ? Foundation.SteepBoth : Foundation.SteepLower;
  }

  if ((~VALID_TRACKS_WITHOUT_FOUNDATION[tileh]! & bits) === 0) return Foundation.None;

  const validOnLeveled = (~VALID_TRACKS_ON_LEVELED_FOUNDATION[tileh]! & bits) === 0;

  switch (bits) {
    case TrackBits.Left: return Foundation.HalftileW;
    case TrackBits.Lower: return Foundation.HalftileS;
    case TrackBits.Right: return Foundation.HalftileE;
    case TrackBits.Upper: return Foundation.HalftileN;

    case TrackBits.Horz:
      if (tileh === Slope.N) return Foundation.HalftileN;
      if (tileh === Slope.S) return Foundation.HalftileS;
      return validOnLeveled ? Foundation.Leveled : Foundation.Invalid;

    case TrackBits.Vert:
      if (tileh === Slope.W) return Foundation.HalftileW;
      if (tileh === Slope.E) return Foundation.HalftileE;
      return validOnLeveled ? Foundation.Leveled : Foundation.Invalid;

    case TrackBits.X: {
      const oneCorner = tileh === Slope.N || tileh === Slope.E || tileh === Slope.S || tileh === Slope.W;
      if (oneCorner) return Foundation.InclinedX;
      return validOnLeveled ? Foundation.Leveled : Foundation.Invalid;
    }
    case TrackBits.Y: {
      const oneCorner = tileh === Slope.N || tileh === Slope.E || tileh === Slope.S || tileh === Slope.W;
      if (oneCorner) return Foundation.InclinedY;
      return validOnLeveled ? Foundation.Leveled : Foundation.Invalid;
    }
    default:
      return validOnLeveled ? Foundation.Leveled : Foundation.Invalid;
  }
}

// --- Tile accessors -------------------------------------------------------

export function isRailTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Railway;
}

export function getRailTileType(map: GameMap, t: number): RailTileType {
  return ((map.m5[t]! >> 6) & 0x3) as RailTileType;
}

export function isPlainRail(map: GameMap, t: number): boolean {
  const rtt = getRailTileType(map, t);
  return rtt === RailTileType.Normal || rtt === RailTileType.Signals;
}

export function getTrackBits(map: GameMap, t: number): TrackBits {
  return (map.m5[t]! & 0x3f) as TrackBits;
}

export function setTrackBits(map: GameMap, t: number, b: TrackBits): void {
  map.m5[t] = (map.m5[t]! & 0xc0) | b;
}

export function getRailType(map: GameMap, t: number): RailType {
  return (map.m8[t]! & 0x3f) as RailType;
}

/**
 * K1: RailGroundType (rail_map.h:484-499) — plain-rail ground/fence state,
 * stored in m4 bits[0:4). `makeRailNormal`/`makeRailDepot` already zero m4,
 * so Barren=0 is the correct as-built value; `TileLoop_Track` (tileloop.ts's
 * `trackFenceTileLoop`) advances it to Grass and computes fences from there.
 */
export enum RailGroundType {
  Barren = 0,
  Grass = 1,
  FenceNW = 2,
  FenceSE = 3,
  FenceSENW = 4,
  FenceNE = 5,
  FenceSW = 6,
  FenceNESW = 7,
  FenceVert1 = 8,
  FenceVert2 = 9,
  FenceHoriz1 = 10,
  FenceHoriz2 = 11,
  SnowOrDesert = 12,
  HalfTileWater = 13,
  HalfTileSnow = 14,
}

/** GetRailGroundType — rail_map.h:492-495. */
export function getRailGroundType(map: GameMap, t: number): RailGroundType {
  return (map.m4[t]! & 0xf) as RailGroundType;
}

/** SetRailGroundType — rail_map.h:497-500. */
export function setRailGroundType(map: GameMap, t: number, rgt: RailGroundType): void {
  map.m4[t] = (map.m4[t]! & 0xf0) | (rgt & 0xf);
}

/** MakeRailNormal — rail_map.h:518-530. */
export function makeRailNormal(map: GameMap, t: number, bits: TrackBits, rt: RailType, owner = 1): void {
  map.setTileType(t, TileType.Railway);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = (RailTileType.Normal << 6) | bits;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = rt;
}

/** MakeRailDepot — rail_map.h:551-563. DiagDirection: NE=0 SE=1 SW=2 NW=3. */
export function makeRailDepot(map: GameMap, t: number, depotId: number, dir: number, rt: RailType, owner = 1): void {
  map.setTileType(t, TileType.Railway);
  map.m1[t] = owner;
  map.m2[t] = depotId;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = (RailTileType.Depot << 6) | dir;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = rt;
}

export function getDepotDirection(map: GameMap, t: number): number {
  return map.m5[t]! & 0x3;
}

// --- Costs (rail.h:428-470) ----------------------------------------------

export function railBuildCost(prices: Prices, rt: RailType): number {
  return Math.trunc((prices.get('buildRail') * RAIL_COST_MULT[rt]) / 8);
}

export function railClearCost(prices: Prices, rt: RailType): number {
  return Math.max(prices.get('clearRail'), Math.trunc((-railBuildCost(prices, rt) * 3) / 4));
}

export function railConvertCost(prices: Prices, from: RailType, to: RailType): number {
  const rebuild = railBuildCost(prices, to) + railClearCost(prices, from);
  if (hasPowerOnRail(from, to) || hasPowerOnRail(to, from)) {
    const upgrade =
      Math.trunc(railBuildCost(prices, to) / 8) +
      Math.max(0, railBuildCost(prices, to) - railBuildCost(prices, from));
    return Math.min(upgrade, rebuild);
  }
  return rebuild;
}

// --- Build/remove logic ---------------------------------------------------

export interface RailResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
}

export class RailBuilder {
  constructor(
    private map: GameMap,
    private prices: Prices,
    private buildOnSlopes = true, // world_settings.ini def=true
  ) {}

  /** CheckRailSlope — rail_cmd.cpp:389-406. */
  checkRailSlope(tileh: Slope, railBits: TrackBits, existing: TrackBits): RailResult {
    const fNew = getRailFoundation(tileh, railBits | existing);
    if (fNew === Foundation.Invalid || (fNew !== Foundation.None && !this.buildOnSlopes)) {
      return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }
    const fOld = getRailFoundation(tileh, existing);
    return { ok: true, cost: fNew !== fOld ? this.prices.get('buildFoundation') : 0 };
  }

  /** CmdBuildSingleRail — rail_cmd.cpp:423-604 (P3 subset: railway + clear tiles). */
  buildSingleRail(tile: number, rt: RailType, track: Track, execute: boolean): RailResult {
    const trackbit = (1 << track) as TrackBits;
    const { slope: tileh } = this.map.tileSlope(tile);
    let cost = 0;

    const type = this.map.getTileType(tile);
    if (type === TileType.Railway) {
      if (!isPlainRail(this.map, tile)) return { ok: false, cost: 0, error: 'tile occupied (depot)' };
      if (!isCompatibleRail(getRailType(this.map, tile), rt)) {
        return { ok: false, cost: 0, error: 'impossible track combination' };
      }
      const existing = getTrackBits(this.map, tile);
      if (existing & trackbit) return { ok: false, cost: 0, error: 'already built' };

      const slopeRes = this.checkRailSlope(tileh, trackbit, existing);
      if (!slopeRes.ok) return slopeRes;
      cost += slopeRes.cost;

      if (execute) {
        setTrackBits(this.map, tile, existing | trackbit);
      }
    } else if (type === TileType.Clear || type === TileType.Trees) {
      const slopeRes = this.checkRailSlope(tileh, trackbit, TrackBits.None);
      if (!slopeRes.ok) return slopeRes;
      cost += slopeRes.cost;

      // Landscape clear cost
      if (type === TileType.Trees) {
        cost += this.prices.get('clearTrees');
      } else {
        cost += clearTileClearCost(this.map, tile, this.prices);
      }

      if (execute) {
        makeRailNormal(this.map, tile, trackbit, rt);
      }
    } else {
      return { ok: false, cost: 0, error: 'tile occupied' };
    }

    cost += railBuildCost(this.prices, rt);
    return { ok: true, cost };
  }

  /** CmdRemoveSingleRail — rail_cmd.cpp:606+ (plain rail path). */
  removeSingleRail(tile: number, track: Track, execute: boolean): RailResult {
    const trackbit = (1 << track) as TrackBits;
    if (!isRailTile(this.map, tile) || !isPlainRail(this.map, tile)) {
      return { ok: false, cost: 0, error: 'no railroad track' };
    }
    const bits = getTrackBits(this.map, tile);
    if (!(bits & trackbit)) return { ok: false, cost: 0, error: 'no railroad track' };

    const rt = getRailType(this.map, tile);
    const cost = railClearCost(this.prices, rt);

    if (execute) {
      const remaining = bits & ~trackbit;
      if (remaining === TrackBits.None) {
        makeClear(this.map, tile, ClearGround.Grass, 0); // DoClearSquare → bare land
      } else {
        setTrackBits(this.map, tile, remaining);
      }
    }
    return { ok: true, cost };
  }

  /** CanBuildDepotByTileh — depot exit dir vs slope (depot_func.h). */
  private canBuildDepotByTileh(dir: number, tileh: Slope): boolean {
    if (tileh & Slope.Steep) return false;
    // Entrance side must be flat-ish: the two corners at the exit edge not raised.
    // DiagDir NE=0: exit toward -x → corners N,E must satisfy... upstream table:
    // return !(tileh & _depot_slope_masks[dir]) style; masks per dir:
    const masks: readonly number[] = [
      Slope.W | Slope.S, // NE exit: SW side may be raised
      Slope.W | Slope.N, // SE
      Slope.N | Slope.E, // SW
      Slope.S | Slope.E, // NW
    ];
    return (tileh & ~masks[dir]! & 0xf) === 0;
  }

  /** CmdBuildTrainDepot — rail_cmd.cpp:961-1035. */
  buildDepot(tile: number, rt: RailType, dir: number, depotId: number, execute: boolean): RailResult {
    const { slope: tileh } = this.map.tileSlope(tile);
    let cost = 0;

    if (tileh !== Slope.Flat) {
      if (!this.buildOnSlopes || !this.canBuildDepotByTileh(dir, tileh)) {
        return { ok: false, cost: 0, error: 'flat land required' };
      }
      cost += this.prices.get('buildFoundation');
    }

    const type = this.map.getTileType(tile);
    if (type === TileType.Clear) {
      cost += clearTileClearCost(this.map, tile, this.prices);
    } else if (type === TileType.Trees) {
      cost += this.prices.get('clearTrees');
    } else {
      return { ok: false, cost: 0, error: 'tile occupied' };
    }

    cost += this.prices.get('buildDepotTrain');

    if (execute) {
      makeRailDepot(this.map, tile, depotId, dir, rt);
    }
    return { ok: true, cost };
  }
}
