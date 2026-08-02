/**
 * Tunnels & bridges (rail transport; road variants arrive P7).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/tunnelbridge_cmd.cpp:94-107 (CalcBridgeLenCostFactor), 213-231
 *   (CheckBridgeSlope), 310-637 (CmdBuildBridge), 647-800 (CmdBuildTunnel)
 *   src/table/bridge_land.h:785+ (_orig_bridge specs)
 *   src/tunnel_map.h:73-85, src/bridge_map.h:128-174 (encodings)
 * Spec: docs/spec/05-rail.md
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { RailType, railBuildCost } from './rail';
import { clearTileClearCost, makeClear, ClearGround } from './clear';
import { Terraformer } from './terraform';

/** DiagDirection NE=0 SE=1 SW=2 NW=3; tile deltas. */
export const DIAGDIR_DELTA: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], // NE
  [0, 1], // SE
  [1, 0], // SW
  [0, -1], // NW
];

/** Bridge specs — table/bridge_land.h:796-830 (year, minLen, maxLen, priceMult, maxSpeed). */
export interface BridgeSpec {
  year: number;
  minLength: number;
  maxLength: number;
  price: number;
  speed: number; // km/h
  name: string;
}

export const BRIDGE_SPECS: readonly BridgeSpec[] = [
  { year: 0, minLength: 0, maxLength: 0xffff, price: 80, speed: 32, name: 'Wooden' },
  { year: 0, minLength: 0, maxLength: 2, price: 112, speed: 48, name: 'Concrete' },
  { year: 1930, minLength: 0, maxLength: 5, price: 144, speed: 64, name: 'Girder, steel' },
  { year: 0, minLength: 2, maxLength: 10, price: 168, speed: 80, name: 'Suspension, concrete' },
  { year: 1930, minLength: 3, maxLength: 0xffff, price: 185, speed: 96, name: 'Suspension, steel' },
  { year: 1930, minLength: 3, maxLength: 0xffff, price: 192, speed: 112, name: 'Suspension, steel' },
  { year: 1930, minLength: 3, maxLength: 7, price: 224, speed: 160, name: 'Cantilever, steel' },
  { year: 1930, minLength: 3, maxLength: 8, price: 232, speed: 208, name: 'Cantilever, steel' },
  { year: 1930, minLength: 3, maxLength: 9, price: 248, speed: 240, name: 'Cantilever, steel' },
  { year: 1930, minLength: 0, maxLength: 2, price: 240, speed: 256, name: 'Girder, steel' },
  { year: 1995, minLength: 2, maxLength: 0xffff, price: 255, speed: 320, name: 'Tubular, steel' },
  { year: 2005, minLength: 2, maxLength: 0xffff, price: 380, speed: 512, name: 'Tubular, steel' },
];

/** CalcBridgeLenCostFactor — tunnelbridge_cmd.cpp:94-107. */
export function calcBridgeLenCostFactor(length: number): number {
  if (length < 2) return length;
  length -= 2;
  let sum = 2;
  for (let delta = 1; ; delta++) {
    for (let count = 0; count < delta; count++) {
      if (length === 0) return sum;
      sum += delta;
      length--;
    }
  }
}

export enum TransportType {
  Rail = 0,
  Road = 1,
  Water = 2,
}

// --- Tunnel/bridge tile accessors ----------------------------------------

export function isTunnelBridgeTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.TunnelBridge;
}

export function isBridgeHead(map: GameMap, t: number): boolean {
  return isTunnelBridgeTile(map, t) && (map.m5[t]! & 0x80) !== 0;
}

export function isTunnelHead(map: GameMap, t: number): boolean {
  return isTunnelBridgeTile(map, t) && (map.m5[t]! & 0x80) === 0;
}

export function getTunnelBridgeDirection(map: GameMap, t: number): number {
  return map.m5[t]! & 0x3;
}

export function getBridgeType(map: GameMap, t: number): number {
  return (map.m6[t]! >> 2) & 0xf;
}

/** MakeRailTunnel — tunnel_map.h:73-85. */
export function makeRailTunnel(map: GameMap, t: number, dir: number, rt: RailType, owner = 1): void {
  map.setTileType(t, TileType.TunnelBridge);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = (TransportType.Rail << 2) | dir;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = rt;
}

/** MakeRailBridgeRamp — bridge_map.h:128-174. */
export function makeRailBridgeRamp(
  map: GameMap, t: number, bridgeType: number, dir: number, rt: RailType, owner = 1,
): void {
  map.setTileType(t, TileType.TunnelBridge);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 0x80 | (TransportType.Rail << 2) | dir;
  map.m6[t] = (bridgeType & 0xf) << 2;
  map.m7[t] = 0;
  map.m8[t] = rt;
}

/** Transport type of a tunnel/bridge head (m5 bits 2-3). */
export function getTransportType(map: GameMap, t: number): TransportType {
  return ((map.m5[t]! >> 2) & 0x3) as TransportType;
}

export function isRoadTunnelBridge(map: GameMap, t: number): boolean {
  return isTunnelBridgeTile(map, t) && getTransportType(map, t) === TransportType.Road;
}

/** B5: road/tram tunnel head (m3[0] = tram flag). */
export function makeRoadTunnel(map: GameMap, t: number, dir: number, isTram: boolean, owner = 1): void {
  map.setTileType(t, TileType.TunnelBridge);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = isTram ? 1 : 0;
  map.m4[t] = 0;
  map.m5[t] = (TransportType.Road << 2) | dir;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/** B5: road/tram bridge ramp (m3[0] = tram flag). */
export function makeRoadBridgeRamp(
  map: GameMap, t: number, bridgeType: number, dir: number, isTram: boolean, owner = 1,
): void {
  map.setTileType(t, TileType.TunnelBridge);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = isTram ? 1 : 0;
  map.m4[t] = 0;
  map.m5[t] = 0x80 | (TransportType.Road << 2) | dir;
  map.m6[t] = (bridgeType & 0xf) << 2;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/**
 * K1: MakeAqueductBridgeRamp — bridge_map.h:182-185: `MakeBridgeRamp(t, o, 0,
 * d, TRANSPORT_WATER)`. Aqueducts have no bridge-type table (BRIDGE_SPECS is
 * rail/road only), so the stored bridgeType is always 0.
 */
export function makeAqueductBridgeRamp(map: GameMap, t: number, dir: number, owner = 1): void {
  map.setTileType(t, TileType.TunnelBridge);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 0x80 | (TransportType.Water << 2) | dir;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/**
 * The far head of a tunnel/bridge, walking from `head` in its facing direction
 * until the paired head. Returns null if none found (malformed). Used by the RV
 * pathfinder to "jump" across a road tunnel/bridge span (B5).
 */
export function getOtherTunnelBridgeEnd(map: GameMap, head: number): number | null {
  const dir = getTunnelBridgeDirection(map, head);
  const delta = DIAGDIR_DELTA[dir];
  if (!delta) return null;
  const [dx, dy] = delta;
  let x = map.tileX(head) + dx;
  let y = map.tileY(head) + dy;
  for (let steps = 0; steps < 64; steps++) {
    if (!map.isValidXY(x, y)) return null;
    const t = map.tileXY(x, y);
    if (isTunnelBridgeTile(map, t)) return t;
    x += dx;
    y += dy;
  }
  return null;
}

/** Bridge-above marker uses type bits 2..3 (docs/landscape.html). */
export function setBridgeAbove(map: GameMap, t: number, axis: number): void {
  map.type[t] = map.type[t]! | (1 << (2 + axis));
}
export function hasBridgeAbove(map: GameMap, t: number): boolean {
  return (map.type[t]! & 0x0c) !== 0;
}
export function clearBridgeAbove(map: GameMap, t: number): void {
  map.type[t] = map.type[t]! & ~0x0c;
}

export interface TBResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
}

/** GetInclinedSlopeDirection — slope_func.h:239-248. NE/SE/SW/NW slopes. */
function inclinedSlopeDirection(s: Slope): number {
  const SLOPE_NE = Slope.N | Slope.E;
  const SLOPE_SE = Slope.S | Slope.E;
  const SLOPE_SW = Slope.S | Slope.W;
  const SLOPE_NW = Slope.N | Slope.W;
  switch (s) {
    case SLOPE_NE: return 0;
    case SLOPE_SE: return 1;
    case SLOPE_SW: return 2;
    case SLOPE_NW: return 3;
    default: return -1;
  }
}

export class TunnelBridgeBuilder {
  constructor(
    private map: GameMap,
    private prices: Prices,
    private terraformer: Terraformer,
    private maxTunnelLength = 64, // world_settings.ini def
    private maxBridgeLength = 64,
    private maxBridgeHeight = 12,
    private buildOnSlopes = true,
  ) {}

  /** CmdBuildTunnel — tunnelbridge_cmd.cpp:647-800. Rail wrapper. */
  buildTunnel(startTile: number, rt: RailType, execute: boolean): TBResult {
    return this.tunnelCore(
      startTile,
      execute,
      (tiles) => (tiles + 2) * railBuildCost(this.prices, rt),
      (t, dir) => makeRailTunnel(this.map, t, dir, rt),
    );
  }

  /** B5: road/tram tunnel. Carriageway cost per tile = buildRoad. */
  buildRoadTunnel(startTile: number, isTram: boolean, execute: boolean): TBResult {
    return this.tunnelCore(
      startTile,
      execute,
      (tiles) => (tiles + 2) * this.prices.get('buildRoad'),
      (t, dir) => makeRoadTunnel(this.map, t, dir, isTram),
    );
  }

  private tunnelCore(
    startTile: number,
    execute: boolean,
    carriagewayCost: (tiles: number) => number,
    makeHead: (t: number, dir: number) => void,
  ): TBResult {
    const { slope: startTileh, minH: startZ } = this.map.tileSlope(startTile);
    const dir = inclinedSlopeDirection(startTileh);
    if (dir < 0) return { ok: false, cost: 0, error: 'site unsuitable for tunnel' };

    // Tunnel digs into the hill: delta = TileOffsByDiagDir(incline direction)
    // (tunnelbridge_cmd.cpp:693)
    const digDir = dir;
    const [dx, dy] = DIAGDIR_DELTA[digDir]!;

    let cost = 0;
    let tilesCoef = 3;
    let tiles = 0;
    let tilesBump = 25;

    let ex = this.map.tileX(startTile);
    let ey = this.map.tileY(startTile);
    let endTile = startTile;

    for (;;) {
      ex += dx;
      ey += dy;
      if (!this.map.isValidXY(ex, ey)) return { ok: false, cost: 0, error: 'tunnel through map border' };
      endTile = this.map.tileXY(ex, ey);
      const { minH: endZ } = this.map.tileSlope(endTile);
      if (startZ === endZ) break;

      tiles++;
      if (tiles === tilesBump) {
        tilesCoef++;
        tilesBump *= 2;
      }

      cost += this.prices.get('buildTunnel');
      cost += Math.floor(cost / (1 << tilesCoef)); // longer-tunnel multiplier
    }

    cost += this.prices.get('buildTunnel');

    if (tiles > this.maxTunnelLength) return { ok: false, cost: 0, error: 'tunnel too long' };

    const endType = this.map.getTileType(endTile);
    if (endType !== TileType.Clear && endType !== TileType.Trees) {
      return { ok: false, cost: 0, error: 'unable to excavate land' };
    }
    cost += endType === TileType.Trees
      ? this.prices.get('clearTrees')
      : clearTileClearCost(this.map, endTile, this.prices);

    // End slope must be complementary; otherwise terraform
    const { slope: endTileh } = this.map.tileSlope(endTile);
    const complement = ((startTileh & 0xf) ^ 0xf) & 0xf; // ComplementSlope for non-steep
    if (endTileh !== complement) {
      const res = this.terraformer.terraform(endTile, (endTileh & complement) as Slope, false, execute);
      if (!res.ok) return { ok: false, cost: 0, error: 'unable to excavate land' };
      cost += res.cost;
    }
    cost += this.prices.get('buildTunnel');

    cost += carriagewayCost(tiles);

    if (execute) {
      makeHead(startTile, digDir);
      makeHead(endTile, (digDir + 2) % 4);
    }

    return { ok: true, cost };
  }

  /** CheckBridgeSlope — tunnelbridge_cmd.cpp:213-231. */
  private checkBridgeSlope(isNorthPiece: boolean, axis: number, tileh: Slope): { ok: boolean; cost: number } {
    const SLOPE_NE = Slope.N | Slope.E;
    const SLOPE_SE = Slope.S | Slope.E;
    const SLOPE_SW = Slope.S | Slope.W;
    const SLOPE_NW = Slope.N | Slope.W;

    const validInclined = isNorthPiece
      ? (axis === 0 ? SLOPE_NE : SLOPE_NW)
      : (axis === 0 ? SLOPE_SW : SLOPE_SE);

    if (tileh === Slope.Flat) return { ok: true, cost: this.prices.get('buildFoundation') };
    if (tileh === validInclined) return { ok: true, cost: 0 };

    // Other non-steep slopes need leveled foundation (cost); steep invalid
    if (tileh & Slope.Steep) return { ok: false, cost: 0 };
    return { ok: true, cost: this.prices.get('buildFoundation') };
  }

  /** CmdBuildBridge — tunnelbridge_cmd.cpp:310-637. Rail wrapper. */
  buildBridge(
    tileStart: number,
    tileEnd: number,
    bridgeType: number,
    rt: RailType,
    execute: boolean,
  ): TBResult {
    const spec = BRIDGE_SPECS[bridgeType];
    if (!spec) return { ok: false, cost: 0, error: 'invalid bridge type' };
    return this.bridgeCore(
      tileStart, tileEnd, bridgeType, execute,
      (len) => len * railBuildCost(this.prices, rt),
      (t, bt, dir) => makeRailBridgeRamp(this.map, t, bt, dir, rt),
      spec, false,
    );
  }

  /** B5: road/tram bridge. Carriageway cost per tile = buildRoad. */
  buildRoadBridge(
    tileStart: number, tileEnd: number, bridgeType: number, isTram: boolean, execute: boolean,
  ): TBResult {
    const spec = BRIDGE_SPECS[bridgeType];
    if (!spec) return { ok: false, cost: 0, error: 'invalid bridge type' };
    return this.bridgeCore(
      tileStart, tileEnd, bridgeType, execute,
      (len) => len * this.prices.get('buildRoad'),
      (t, bt, dir) => makeRoadBridgeRamp(this.map, t, bt, dir, isTram),
      spec, false,
    );
  }

  /**
   * K1: CmdBuildBridge (TRANSPORT_WATER) — tunnelbridge_cmd.cpp:389 (no
   * bridge-type spec for water, only capped by max_bridge_length: :372),
   * :472 (flat land at either end is rejected, not just foundation-costed),
   * :626-631 (flat PR_BUILD_AQUEDUCT per-tile price, no spec.price scaling).
   * No carriageway (aqueducts carry no vehicles of their own).
   */
  buildAqueduct(tileStart: number, tileEnd: number, execute: boolean): TBResult {
    return this.bridgeCore(
      tileStart, tileEnd, 0, execute,
      () => 0,
      (t, _bt, dir) => makeAqueductBridgeRamp(this.map, t, dir),
      null, true,
    );
  }

  private bridgeCore(
    tileStart: number,
    tileEnd: number,
    bridgeType: number,
    execute: boolean,
    carriagewayCost: (bridgeLen: number) => number,
    makeRamp: (t: number, bridgeType: number, dir: number) => void,
    spec: BridgeSpec | null,
    requireNonFlatEnds: boolean,
  ): TBResult {
    const x0 = this.map.tileX(tileStart);
    const y0 = this.map.tileY(tileStart);
    const x1 = this.map.tileX(tileEnd);
    const y1 = this.map.tileY(tileEnd);

    if (tileStart === tileEnd) return { ok: false, cost: 0, error: 'cannot start and end on same tile' };

    let axis: number;
    if (x0 === x1) axis = 1; // AXIS_Y
    else if (y0 === y1) axis = 0; // AXIS_X
    else return { ok: false, cost: 0, error: 'start and end must be in line' };

    let start = tileStart;
    let end = tileEnd;
    if (end < start) {
      const tmp = start;
      start = end;
      end = tmp;
    }

    let bridgeLen = (axis === 0 ? Math.abs(x1 - x0) : Math.abs(y1 - y0)) - 1;
    if (spec) {
      if (bridgeLen < spec.minLength || bridgeLen > Math.min(spec.maxLength, this.maxBridgeLength)) {
        return { ok: false, cost: 0, error: 'bridge length out of range' };
      }
    } else if (bridgeLen > this.maxBridgeLength) {
      return { ok: false, cost: 0, error: 'bridge too long' };
    }
    bridgeLen += 2; // heads

    const { slope: tilehStart, minH: zStartRaw } = this.map.tileSlope(start);
    const { slope: tilehEnd, minH: zEndRaw } = this.map.tileSlope(end);

    // Apply foundation: flat tiles get leveled ramp foundation raising z
    const zStart = zStartRaw + (tilehStart === Slope.Flat ? 0 : 1);
    const zEnd = zEndRaw + (tilehEnd === Slope.Flat ? 0 : 1);
    // Upstream normalizes via ApplyFoundationToSlope; simplified: inclined
    // ramp keeps top z = minH+1, flat stays minH. Both heads must match.
    const zTopStart = tilehStart === Slope.Flat ? zStartRaw : zStart;
    const zTopEnd = tilehEnd === Slope.Flat ? zEndRaw : zEnd;
    if (zTopStart !== zTopEnd) return { ok: false, cost: 0, error: 'bridgeheads not at same height' };

    // K1: aqueducts can't be built on flat land at either end (tunnelbridge_cmd.cpp:472).
    if (requireNonFlatEnds && (tilehStart === Slope.Flat || tilehEnd === Slope.Flat)) {
      return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }

    let cost = 0;

    const northCheck = this.checkBridgeSlope(true, axis, tilehStart);
    if (!northCheck.ok || (northCheck.cost !== 0 && !this.buildOnSlopes && tilehStart !== Slope.Flat)) {
      return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }
    const southCheck = this.checkBridgeSlope(false, axis, tilehEnd);
    if (!southCheck.ok || (southCheck.cost !== 0 && !this.buildOnSlopes && tilehEnd !== Slope.Flat)) {
      return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }

    for (const head of [start, end]) {
      const ht = this.map.getTileType(head);
      if (ht === TileType.Clear) cost += clearTileClearCost(this.map, head, this.prices);
      else if (ht === TileType.Trees) cost += this.prices.get('clearTrees');
      else return { ok: false, cost: 0, error: 'tile occupied' };
    }
    cost += northCheck.cost + southCheck.cost;

    // Middle tiles: clearance checks
    const [dx, dy] = axis === 0 ? [1, 0] : [0, 1];
    let mx = this.map.tileX(start) + dx;
    let my = this.map.tileY(start) + dy;
    while (this.map.tileXY(mx, my) !== end) {
      const mt = this.map.tileXY(mx, my);
      const { minH, slope } = this.map.tileSlope(mt);
      const maxZ = minH + (slope === Slope.Flat ? 0 : slope & Slope.Steep ? 2 : 1);
      if (maxZ > zTopStart) return { ok: false, cost: 0, error: 'bridge too low for terrain' };
      if (zTopStart >= minH + this.maxBridgeHeight) {
        return { ok: false, cost: 0, error: 'bridge too high for terrain' };
      }
      if (hasBridgeAbove(this.map, mt)) return { ok: false, cost: 0, error: 'must demolish bridge first' };
      if (execute) setBridgeAbove(this.map, mt, axis);
      mx += dx;
      my += dy;
    }

    // Carriageway cost + length-factored bridge cost (tunnelbridge_cmd.cpp:620-628)
    cost += carriagewayCost(bridgeLen);
    const factor = calcBridgeLenCostFactor(bridgeLen);
    cost += spec
      ? Math.floor((factor * this.prices.get('buildBridge') * spec.price) / 256)
      // K1: aqueducts use a flat per-tile PR_BUILD_AQUEDUCT price, not a
      // bridge-type-scaled one (tunnelbridge_cmd.cpp:626-631).
      : factor * this.prices.computeBase(10000);

    if (execute) {
      const dir = axis === 0 ? 2 : 1; // AxisToDiagDir: X→SW(2), Y→SE(1)
      makeRamp(start, bridgeType, dir);
      makeRamp(end, bridgeType, (dir + 2) % 4);
    }

    return { ok: true, cost };
  }

  /**
   * K1: DoClearBridge (tunnelbridge_cmd.cpp:949-1029), water branch — cost is
   * a flat `len * PR_CLEAR_AQUEDUCT` (tunnelbridge_cmd.cpp:978,1029; base
   * cost is overridden to the aqueduct clear price rather than the transport-
   * specific add-ons rail/road bridges get, per TunnelBridgeClearCost's
   * `TRANSPORT_WATER` case). No generic bridge removal exists in this sim yet
   * (rail/road bridges have none either), so this stays aqueduct-specific
   * rather than a shared `removeBridge`. `head` may be either end.
   */
  removeAqueduct(head: number, execute: boolean): TBResult {
    if (!isBridgeHead(this.map, head) || getTransportType(this.map, head) !== TransportType.Water) {
      return { ok: false, cost: 0, error: 'not an aqueduct' };
    }
    const end = getOtherTunnelBridgeEnd(this.map, head);
    if (end === null) return { ok: false, cost: 0, error: 'malformed aqueduct' };

    const dx = Math.abs(this.map.tileX(end) - this.map.tileX(head));
    const dy = Math.abs(this.map.tileY(end) - this.map.tileY(head));
    const len = Math.max(dx, dy) + 1; // GetTunnelBridgeLength(head, end) + 2 heads

    const cost = len * this.prices.computeBase(2000); // PR_CLEAR_AQUEDUCT

    if (execute) {
      const dir = getTunnelBridgeDirection(this.map, head);
      const [ddx, ddy] = DIAGDIR_DELTA[dir]!;
      makeClear(this.map, head, ClearGround.Grass, 0);
      makeClear(this.map, end, ClearGround.Grass, 0);
      let mx = this.map.tileX(head) + ddx;
      let my = this.map.tileY(head) + ddy;
      while (this.map.tileXY(mx, my) !== end) {
        clearBridgeAbove(this.map, this.map.tileXY(mx, my));
        mx += ddx;
        my += ddy;
      }
    }
    return { ok: true, cost };
  }
}
