/**
 * Canals + locks (P7c). Player-built navigable water + the 3-tile lock ramp.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/water_map.h:19-44,447-523 (encoding + MakeCanal/MakeLock)
 *   src/water_cmd.cpp:492-569,326-466 (CmdBuildCanal / DoBuildLock)
 *   src/table/pricebase.h:71-76 (PR_BUILD_CANAL 5000, PR_BUILD_LOCK 7500)
 * Spec: docs/spec/26-canals-locks.md.
 *
 * Ships already BFS over TileType.Water, so canal + lock tiles are navigable
 * once written. The ship z up/down lock transit is a documented deferral.
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { DIAGDIR_DELTAS } from './trackdir';

/** WaterClass — m1 bits [5:6] (water_map.h:39-44). */
export enum WaterClass {
  Sea = 0,
  Canal = 1,
  River = 2,
  Invalid = 3,
}

/** WaterTileType — m5 bits [4:7] (water_map.h:31-36). */
export enum WaterTileType {
  Clear = 0,
  Coast = 1,
  Lock = 2,
  Depot = 3,
}

/** LockPart — m5 bits [2:3] (water_map.h:65-70). */
export enum LockPart {
  Middle = 0,
  Lower = 1,
  Upper = 2,
}

/** Price bases (pricebase.h:71,75,18). */
export const PR_BUILD_CANAL_BASE = 5000;
export const PR_BUILD_LOCK_BASE = 7500;
export const PR_BUILD_DEPOT_SHIP_BASE = 700;

/** DepotPart — which half of a two-tile ship depot a tile is (water_map.h). */
export enum DepotPart { North = 0, South = 1 }

export function getWaterClass(map: GameMap, t: number): WaterClass {
  return ((map.m1[t]! >> 5) & 0x3) as WaterClass;
}
export function getWaterTileType(map: GameMap, t: number): WaterTileType {
  return ((map.m5[t]! >> 4) & 0xf) as WaterTileType;
}
export function isWaterTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Water;
}
export function isCanal(map: GameMap, t: number): boolean {
  return isWaterTile(map, t) && getWaterClass(map, t) === WaterClass.Canal;
}
export function isLock(map: GameMap, t: number): boolean {
  return isWaterTile(map, t) && getWaterTileType(map, t) === WaterTileType.Lock;
}
/** `IsShipDepotTile` (water_map.h) — R5, spec 103 §4. */
export function isShipDepotTile(map: GameMap, t: number): boolean {
  return isWaterTile(map, t) && getWaterTileType(map, t) === WaterTileType.Depot;
}
export function getLockDirection(map: GameMap, t: number): number {
  return map.m5[t]! & 0x3;
}
export function getLockPart(map: GameMap, t: number): LockPart {
  return ((map.m5[t]! >> 2) & 0x3) as LockPart;
}

/** MakeCanal (water_map.h:447). */
export function makeCanal(map: GameMap, t: number, owner = 1): void {
  map.setTileType(t, TileType.Water);
  map.m1[t] = (owner & 0x1f) | (WaterClass.Canal << 5);
  map.m5[t] = WaterTileType.Clear << 4;
}

/**
 * MakeShipDepot (water_map.h:463-472). A ship depot is two tiles, North and
 * South halves of one depot; each keeps the **water class it already had**, so
 * a depot dug into a canal stays canal and one in the sea stays sea — which is
 * what makes the infrastructure count come out right (spec 60 §2).
 */
export function makeShipDepot(
  map: GameMap, t: number, depotId: number, part: DepotPart, axis: number,
  wc: WaterClass, owner = 1,
): void {
  map.setTileType(t, TileType.Water);
  map.m1[t] = (owner & 0x1f) | (wc << 5);
  map.m2[t] = depotId & 0xffff;
  map.m5[t] = (WaterTileType.Depot << 4) | (part << 1) | (axis & 1);
}

/** The depot id stored on a ship-depot tile. */
export function getShipDepotId(map: GameMap, t: number): number {
  return map.m2[t]!;
}
/** Which half of the depot this tile is. */
export function getShipDepotPart(map: GameMap, t: number): DepotPart {
  return ((map.m5[t]! >> 1) & 1) as DepotPart;
}
/** The depot's axis (0 = X, 1 = Y). */
export function getShipDepotAxis(map: GameMap, t: number): number {
  return map.m5[t]! & 1;
}

/** MakeLockTile (water_map.h:487). */
export function makeLockTile(map: GameMap, t: number, dir: number, part: LockPart, owner = 1): void {
  map.setTileType(t, TileType.Water);
  map.m1[t] = (owner & 0x1f) | (WaterClass.Canal << 5);
  map.m5[t] = (WaterTileType.Lock << 4) | (part << 2) | (dir & 0x3);
}

export class WaterBuilder {
  constructor(
    private map: GameMap,
    private prices: Prices,
  ) {}

  /** CmdBuildCanal (water_cmd.cpp:492): make a clearable tile a canal. */
  buildCanal(t: number, execute: boolean): { ok: boolean; cost: number; error?: string } {
    const type = this.map.getTileType(t);
    // Land (Clear) or plain sea water may become a canal; not a lock/dock/etc.
    if (type !== TileType.Clear && !(type === TileType.Water && getWaterTileType(this.map, t) === WaterTileType.Clear)) {
      return { ok: false, cost: 0, error: 'tile not clearable to canal' };
    }
    const cost = this.prices.computeBase(PR_BUILD_CANAL_BASE);
    if (execute) makeCanal(this.map, t, 1);
    return { ok: true, cost };
  }

  /**
   * CmdBuildLock (water_cmd.cpp:326-466): a 3-tile lock centred on `t` (an
   * inclined/ramp tile) along DiagDirection `dir`. lower = t−delta, upper = t+delta.
   */
  buildLock(t: number, dir: number, execute: boolean): { ok: boolean; cost: number; error?: string } {
    const { slope } = this.map.tileSlope(t);
    if (slope === Slope.Flat) return { ok: false, cost: 0, error: 'lock needs an inclined middle tile' };
    const delta = DIAGDIR_DELTAS[dir & 0x3]!;
    const mx = this.map.tileX(t);
    const my = this.map.tileY(t);
    const lx = mx - delta[0];
    const ly = my - delta[1];
    const ux = mx + delta[0];
    const uy = my + delta[1];
    if (!this.map.isValidXY(lx, ly) || !this.map.isValidXY(ux, uy)) {
      return { ok: false, cost: 0, error: 'lock flanks out of bounds' };
    }
    const cost = this.prices.computeBase(PR_BUILD_LOCK_BASE);
    if (execute) {
      const lower = this.map.tileXY(lx, ly);
      const upper = this.map.tileXY(ux, uy);
      makeLockTile(this.map, t, dir, LockPart.Middle, 1);
      makeLockTile(this.map, lower, dir, LockPart.Lower, 1);
      makeLockTile(this.map, upper, dir, LockPart.Upper, 1);
    }
    return { ok: true, cost };
  }

  /**
   * `CmdBuildShipDepot` (S6, spec 60 §2; water_cmd.cpp:112-170). Two tiles —
   * `t` and its neighbour along `axis` — both of which must be flat water.
   * "No depots on rapids" is the flatness check, and it is why a depot cannot
   * be dropped on a river running downhill.
   */
  buildShipDepot(
    t: number, axis: number, depotId: number, execute: boolean,
  ): { ok: boolean; cost: number; error?: string } {
    if (axis !== 0 && axis !== 1) return { ok: false, cost: 0, error: 'bad axis' };
    const x = this.map.tileX(t);
    const y = this.map.tileY(t);
    const x2 = x + (axis === 0 ? 1 : 0);
    const y2 = y + (axis === 0 ? 0 : 1);
    if (!this.map.isValidXY(x2, y2)) return { ok: false, cost: 0, error: 'depot runs off the map' };
    const t2 = this.map.tileXY(x2, y2);

    for (const tile of [t, t2]) {
      if (this.map.getTileType(tile) !== TileType.Water) {
        return { ok: false, cost: 0, error: 'ship depots must be built on water' };
      }
      if (this.map.tileSlope(tile).slope !== Slope.Flat) {
        return { ok: false, cost: 0, error: 'site unsuitable (no depots on rapids)' };
      }
      // A lock or an existing depot is water, but not buildable water.
      if (getWaterTileType(this.map, tile) !== WaterTileType.Clear) {
        return { ok: false, cost: 0, error: 'site unsuitable' };
      }
    }

    const cost = this.prices.computeBase(PR_BUILD_DEPOT_SHIP_BASE);
    if (execute) {
      // Read each tile's class *before* writing, so canal stays canal.
      const wc1 = getWaterClass(this.map, t);
      const wc2 = getWaterClass(this.map, t2);
      makeShipDepot(this.map, t, depotId, DepotPart.North, axis, wc1);
      makeShipDepot(this.map, t2, depotId, DepotPart.South, axis, wc2);
    }
    return { ok: true, cost };
  }
}


/**
 * Q8 (spec 99): paint a river tile, for the scenario editor.
 *
 * `WaterClass.River` rather than `Canal`, and the difference is not cosmetic:
 * a canal is *owned* (its owner pays for it and can be charged for removal),
 * while a river belongs to nobody. Writing a canal here would look identical
 * on screen and behave wrong the first time anyone tried to remove it.
 */
export function makeRiver(map: GameMap, t: number): void {
  map.setTileType(t, TileType.Water);
  map.m1[t] = (WaterClass.River << 5);
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = WaterTileType.Clear << 4;
  map.m6[t] = 0;
  map.m7[t] = 0;
}
