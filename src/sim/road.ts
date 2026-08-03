/**
 * Roads — build/remove, depots, bay stops, road vehicles.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/road_type.h:56-68 (RoadBits)
 *   src/road_map.h:620-693 (tile encoding; RoadTileType Normal=0,
 *   Crossing=1, Depot=2 in m5 bits 7..6)
 *   src/road.h:240-244 (RoadBuildCost = price(95) × mult >> 3; road mult 8)
 *   src/table/pricebase.h:13,17,23-24,52
 * Spec: docs/spec/09-roads.md
 *
 * P7 scope: road type only (trams P8+ deferral documented), bay stops,
 * simple RV movement between stops sharing the train advance-unit model.
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { clearTileClearCost, makeClear, ClearGround } from './clear';
import { ROAD_ENGINES, RoadEngineSpec, roadEngineBuyCost, PR_BUILD_VEHICLE_ROAD } from './data/road_engines';
import { Randomizer } from './random';
import { DAY_TICKS } from './tick';
import {
  checkVehicleBreakdown, engineReliability, handleBreakdown, newBreakdownState,
  serviceVehicle, startupEngineReliability, type EngineReliability, type VehicleBreakdown,
} from './breakdown';
import { isRoadTunnelBridge, getOtherTunnelBridgeEnd } from './tunnelbridge';
import {
  changeServiceInterval, isValidVehicleName, refitCost, refitCostFactor, refitMask,
} from './vehicle_manage';
import { DEFAULT_GROUP } from './groups';
import { ttUpdate, ttWaitRemaining, ttSetStart } from './timetable';

export enum RoadBits {
  None = 0,
  NW = 1,
  SW = 2,
  SE = 4,
  NE = 8,
  X = 10, // SW|NE
  Y = 5, // NW|SE
  All = 15,
}

export enum RoadTileType {
  Normal = 0,
  Crossing = 1,
  Depot = 2,
}

export function isRoadTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Road;
}

export function getRoadTileType(map: GameMap, t: number): RoadTileType {
  return ((map.m5[t]! >> 6) & 0x3) as RoadTileType;
}

export function getRoadBits(map: GameMap, t: number): RoadBits {
  if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) return RoadBits.None;
  return (map.m5[t]! & 0xf) as RoadBits;
}

/** RoadType (road_type.h:23): road vs tram. */
export enum RoadType {
  Road = 0,
  Tram = 1,
}

// --- Level crossings (P9d, road_map.h) -----------------------------------
// A crossing tile is TileType.Road, RoadTileType.Crossing. m5: [7:6]=type,
// [5]=barred, [4]=reserved, [0]=road axis (0=X, 1=Y).

export function isLevelCrossing(map: GameMap, t: number): boolean {
  return isRoadTile(map, t) && getRoadTileType(map, t) === RoadTileType.Crossing;
}
export function isCrossingBarred(map: GameMap, t: number): boolean {
  return isLevelCrossing(map, t) && ((map.m5[t]! >> 5) & 1) === 1;
}
export function getCrossingRoadAxis(map: GameMap, t: number): number {
  return map.m5[t]! & 1;
}
export function setCrossingBarred(map: GameMap, t: number, barred: boolean): void {
  if (!isLevelCrossing(map, t)) return;
  map.m5[t] = barred ? (map.m5[t]! | (1 << 5)) : (map.m5[t]! & ~(1 << 5));
}
/** MakeRoadCrossing (road_map.h:646): m5 = (Crossing<<6) | roadAxis. */
export function makeRoadCrossing(map: GameMap, t: number, roadAxis: number, owner = 1): void {
  map.setTileType(t, TileType.Road);
  map.m1[t] = owner;
  map.m5[t] = (RoadTileType.Crossing << 6) | (roadAxis & 1);
}

/** Tram track bits — m3[0:3], independent of road bits in m5[0:3] (road_map.h:112). */
export function getTramBits(map: GameMap, t: number): RoadBits {
  if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) return RoadBits.None;
  return (map.m3[t]! & 0xf) as RoadBits;
}
export function hasTramTrack(map: GameMap, t: number): boolean {
  return getTramBits(map, t) !== RoadBits.None;
}

/** MakeRoadNormal — road_map.h:620-632 (road type only, no tram). */
export function makeRoadNormal(map: GameMap, t: number, bits: RoadBits, owner = 1): void {
  map.setTileType(t, TileType.Road);
  map.m1[t] = owner;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = bits | (RoadTileType.Normal << 6);
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/** MakeRoadDepot — road_map.h:680-693. */
export function makeRoadDepot(map: GameMap, t: number, depotId: number, dir: number, owner = 1): void {
  map.setTileType(t, TileType.Road);
  map.m1[t] = owner;
  map.m2[t] = depotId;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = (RoadTileType.Depot << 6) | dir;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

export function getRoadDepotDirection(map: GameMap, t: number): number {
  return map.m5[t]! & 0x3;
}

/** Bay road stop on MP_STATION: StationType Truck=3 / Bus=4, gfx = entrance dir. */
export const STATION_TYPE_TRUCK = 3;
export const STATION_TYPE_BUS = 4;

export function makeBayStop(
  map: GameMap, t: number, sid: number, isTruck: boolean, dir: number, owner = 1,
): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = sid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = dir; // gfx < 4 = bay with entrance direction
  map.m6[t] = (isTruck ? STATION_TYPE_TRUCK : STATION_TYPE_BUS) << 3;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

export function isBayStop(map: GameMap, t: number): boolean {
  if (map.getTileType(t) !== TileType.Station) return false;
  const st = (map.m6[t]! >> 3) & 0xf;
  if (st !== STATION_TYPE_TRUCK && st !== STATION_TYPE_BUS) return false;
  return (map.m5[t]! & 0xff) < 4; // gfx < 4 = bay (directional entrance)
}

/**
 * Drive-through road stop (B3, MakeDriveThroughRoadStop station_map.h:796):
 * gfx = 4 + axis (4/5). RVs drive straight through along the stop's axis.
 */
export function makeDriveThroughStop(
  map: GameMap, t: number, sid: number, isTruck: boolean, axis: number, owner = 1,
): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = sid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 4 + (axis & 1); // gfx >= 4 = drive-through, low bit = axis
  map.m6[t] = (isTruck ? STATION_TYPE_TRUCK : STATION_TYPE_BUS) << 3;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/**
 * `StationType::RoadWaypoint` (station_type.h:38) — R5, spec 103 §1.
 *
 * A road waypoint is a drive-through road stop whose station type says
 * "waypoint" instead of "bus" or "truck", so it shares the tile encoding with
 * `makeDriveThroughStop` above and differs only in `m6`. That is exactly how
 * upstream builds it: `CmdBuildRoadWaypoint` (waypoint_cmd.cpp:429) calls
 * `MakeDriveThroughRoadStop(..., StationType::RoadWaypoint, ...)`.
 */
export const STATION_TYPE_ROAD_WAYPOINT = 8;

export function makeRoadWaypoint(
  map: GameMap, t: number, wid: number, axis: number, owner = 1,
): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = wid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 4 + (axis & 1); // drive-through, low bit = axis
  map.m6[t] = STATION_TYPE_ROAD_WAYPOINT << 3;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

export function isRoadWaypointTile(map: GameMap, t: number): boolean {
  if (map.getTileType(t) !== TileType.Station) return false;
  return ((map.m6[t]! >> 3) & 0xf) === STATION_TYPE_ROAD_WAYPOINT;
}

export function isDriveThroughStop(map: GameMap, t: number): boolean {
  if (map.getTileType(t) !== TileType.Station) return false;
  const st = (map.m6[t]! >> 3) & 0xf;
  if (st !== STATION_TYPE_TRUCK && st !== STATION_TYPE_BUS) return false;
  return (map.m5[t]! & 0xff) >= 4; // gfx >= 4 = drive-through
}

/** Drive-through axis: 0 = Y (N-S), 1 = X (E-W). */
export function getDriveThroughAxis(map: GameMap, t: number): number {
  return map.m5[t]! & 1;
}

/** Any road stop (bay or drive-through). */
export function isRoadStop(map: GameMap, t: number): boolean {
  return isBayStop(map, t) || isDriveThroughStop(map, t);
}

/**
 * One-way road restriction (DisallowedRoadDirections, road_map.h:285) on a
 * normal road tile — m5 bits 4-5. DRD_NONE=0, SOUTHBOUND=1 (blocks +axis),
 * NORTHBOUND=2 (blocks -axis), BOTH=3. Non-road / non-normal tiles = NONE.
 */
export function getDisallowedRoadDirections(map: GameMap, t: number): number {
  if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) return 0;
  return (map.m5[t]! >> 4) & 0x3;
}

export function setDisallowedRoadDirections(map: GameMap, t: number, drd: number): void {
  if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) return;
  map.m5[t] = (map.m5[t]! & ~0x30) | ((drd & 0x3) << 4);
}

/** True if leaving tile `from` in direction (dx,dy) is blocked by its one-way
 *  restriction (+coord = SOUTHBOUND-blocked, -coord = NORTHBOUND-blocked). */
export function oneWayBlocks(map: GameMap, from: number, dx: number, dy: number): boolean {
  const drd = getDisallowedRoadDirections(map, from);
  if (drd === 0) return false;
  const increasing = dx > 0 || dy > 0;
  return increasing ? (drd & 1) !== 0 : (drd & 2) !== 0;
}

export interface RoadResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
}

export class RoadBuilder {
  constructor(
    private map: GameMap,
    private prices: Prices,
  ) {}

  /** RoadBuildCost — road.h:240-244; road cost_multiplier = 8 → price(95)>>0... ×8>>3 = ×1. */
  pieceCost(): number {
    return Math.trunc((this.prices.computeBase(95) * 8) / 8);
  }

  /** Build road bits on a tile (adds to existing road). */
  build(t: number, bits: RoadBits, execute: boolean): RoadResult {
    const map = this.map;
    const type = map.getTileType(t);
    let cost = 0;

    const { slope } = map.tileSlope(t);
    // P7: flat or gentle inclines only (X on NE/SW incline, Y on NW/SE)
    if (slope !== Slope.Flat) {
      const okX = (slope === (Slope.N | Slope.E) || slope === (Slope.S | Slope.W)) && (bits === RoadBits.X);
      const okY = (slope === (Slope.N | Slope.W) || slope === (Slope.S | Slope.E)) && (bits === RoadBits.Y);
      if (!okX && !okY) return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }

    if (type === TileType.Road && getRoadTileType(map, t) === RoadTileType.Normal) {
      const existing = getRoadBits(map, t);
      const newBits = bits & ~existing;
      if (newBits === 0) return { ok: false, cost: 0, error: 'already built' };
      cost += this.countBits(newBits) * this.pieceCost();
      if (execute) map.m5[t] = (existing | bits) | (RoadTileType.Normal << 6);
      return { ok: true, cost };
    }

    if (type === TileType.Clear || type === TileType.Trees) {
      cost += type === TileType.Trees ? this.prices.get('clearTrees') : clearTileClearCost(map, t, this.prices);
      cost += this.countBits(bits) * this.pieceCost();
      if (execute) makeRoadNormal(map, t, bits);
      return { ok: true, cost };
    }

    return { ok: false, cost: 0, error: 'tile occupied' };
  }

  /** Tram piece cost — ELRL cost multiplier 16 vs road 8 → ×2 (roadtypes.h). */
  tramPieceCost(): number {
    return this.pieceCost() * 2;
  }

  /**
   * Build tram-track bits (P8b). Tram bits live in m3[0:3], independent of the
   * road bits in m5[0:3] — a tile may carry road, tram, or both. Clear land
   * becomes a tram-only road tile (road bits 0); an existing road tile gains the
   * tram bits. Vanilla has no tram vehicles (NewGRF-provided), so this is
   * infrastructure only.
   */
  buildTram(t: number, bits: RoadBits, execute: boolean): RoadResult {
    const map = this.map;
    const type = map.getTileType(t);
    const { slope } = map.tileSlope(t);
    if (slope !== Slope.Flat) {
      const okX = (slope === (Slope.N | Slope.E) || slope === (Slope.S | Slope.W)) && (bits === RoadBits.X);
      const okY = (slope === (Slope.N | Slope.W) || slope === (Slope.S | Slope.E)) && (bits === RoadBits.Y);
      if (!okX && !okY) return { ok: false, cost: 0, error: 'land sloped in wrong direction' };
    }

    if (type === TileType.Road && getRoadTileType(map, t) === RoadTileType.Normal) {
      const existing = getTramBits(map, t);
      const newBits = bits & ~existing;
      if (newBits === 0) return { ok: false, cost: 0, error: 'already built' };
      const cost = this.countBits(newBits) * this.tramPieceCost();
      if (execute) map.m3[t] = (map.m3[t]! & 0xf0) | (existing | bits); // keep tram owner bits [4:7]
      return { ok: true, cost };
    }

    if (type === TileType.Clear || type === TileType.Trees) {
      let cost = type === TileType.Trees ? this.prices.get('clearTrees') : clearTileClearCost(map, t, this.prices);
      cost += this.countBits(bits) * this.tramPieceCost();
      if (execute) {
        makeRoadNormal(map, t, RoadBits.None, 1); // road tile, no road bits
        map.m3[t] = (1 << 4) | bits; // tram owner 1 in [4:7] + tram bits [0:3]
      }
      return { ok: true, cost };
    }

    return { ok: false, cost: 0, error: 'tile occupied' };
  }

  remove(t: number, bits: RoadBits, execute: boolean): RoadResult {
    const map = this.map;
    if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) {
      return { ok: false, cost: 0, error: 'no road' };
    }
    const existing = getRoadBits(map, t);
    const removed = bits & existing;
    if (removed === 0) return { ok: false, cost: 0, error: 'no road piece' };
    const cost = this.countBits(removed) * this.prices.get('clearRoadPiece');

    if (execute) {
      const left = existing & ~removed;
      if (left === RoadBits.None) {
        makeClear(map, t, ClearGround.Grass, 0);
      } else {
        map.m5[t] = left | (RoadTileType.Normal << 6);
      }
    }
    return { ok: true, cost };
  }

  buildDepot(t: number, dir: number, depotId: number, execute: boolean): RoadResult {
    const map = this.map;
    const { slope } = map.tileSlope(t);
    if (slope !== Slope.Flat) return { ok: false, cost: 0, error: 'flat land required' };
    const type = map.getTileType(t);
    let cost = 0;
    if (type === TileType.Clear) cost += clearTileClearCost(map, t, this.prices);
    else if (type === TileType.Trees) cost += this.prices.get('clearTrees');
    else return { ok: false, cost: 0, error: 'tile occupied' };
    cost += this.prices.computeBase(500); // PR_BUILD_DEPOT_ROAD

    if (execute) makeRoadDepot(map, t, depotId, dir);
    return { ok: true, cost };
  }

  private countBits(b: number): number {
    let n = 0;
    while (b) {
      n += b & 1;
      b >>= 1;
    }
    return n;
  }
}

// --- Road vehicles --------------------------------------------------------

export enum RvState {
  InDepot = 0,
  Moving = 1,
  AtStop = 2,
}

let nextRvId = 1;
export function resetRvIds(): void {
  nextRvId = 1;
}
/** Bump the id allocator past a loaded max so post-load buys don't reuse ids (P13c). */
export function bumpRvIds(minNext: number): void {
  if (minNext > nextRvId) nextRvId = minNext;
}

export class RoadVehicle {
  readonly id: number;
  spec: RoadEngineSpec;
  state = RvState.InDepot;
  depotTile: number;
  /** Path of tiles (RV moves tile-center to tile-center in P7). */
  path: number[] = [];
  pathIdx = 0;
  progress = 0;
  curSpeed = 0;
  subspeed = 0;
  cargoAmount = 0;
  cargoSource = 0;
  cargoLoadTick = 0;
  /** Stop station ids to loop. */
  stops: number[] = [];
  currentStop = 0;
  loadCycle = 0;

  /** Timetable (V1) — per-stop travel/wait ticks + running counters. Aligned to
   *  stops; meaningful only when the manager's timetables are enabled. */
  travelTimes: number[] = [];
  waitTimes: number[] = [];
  currentOrderTime = 0;
  latenessCounter = 0;
  timetableStart = 0;
  timetableStarted = false;
  /** S5 (spec 59 §2): which stored times were intended rather than measured. */
  travelTimetabled: boolean[] = [];
  waitTimetabled: boolean[] = [];
  /** S5: per-leg speed caps; 0xffff = none. Stored, not yet enforced. */
  maxSpeeds: number[] = [];
  /** S5: VehicleFlag::AutofillTimetable / AutofillPreserveWaitTime. */
  autofill = false;
  autofillPreserveWait = false;

  /** Breakdown state (P4e). Null unless breakdowns are enabled. */
  breakdown: VehicleBreakdown | null = null;
  breakdownFlag = false;

  /** Crash state (V2). crashed=false → fine; crashCtr counts to removal. */
  crashed = false;
  crashCtr = 0;
  victims = 0;
  /** UI-I5 cont: VS_STOPPED — a stopped RV holds (never true in the corpus). */
  stopped = false;

  /** Custom name (pV; CmdRenameVehicle). Empty = the default engine name. */
  name = '';
  /** Service interval + flags (pV; CmdChangeServiceInt, vehicle_cmd.cpp:1116). */
  serviceInterval = 0;
  servintIsCustom = false;
  servintIsPercent = false;
  /**
   * reverse_ctr (roadveh_cmd.cpp:386): CmdTurnRoadVeh sets 180; the RV turns at
   * the next opportunity within that many ticks. 0 = not turning.
   */
  reverseCtr = 0;
  /** Refitted cargo (pV; CmdRefitVehicle). Null = the spec's default cargo. */
  refitCargo: string | null = null;
  /** Vehicle group (pX; group_cmd.cpp:524-551). DEFAULT_GROUP = ungrouped. */
  groupId: number = DEFAULT_GROUP;

  /** The cargo this RV actually carries — the refit override, else the spec's. */
  get cargoType(): string {
    return this.refitCargo ?? this.spec.cargo;
  }

  constructor(spec: RoadEngineSpec, depotTile: number) {
    this.id = nextRvId++;
    this.spec = spec;
    this.depotTile = depotTile;
  }
}

/** Manager-level RV breakdown flags persisted in save/load (P4e). */
export interface RoadVehManagerState {
  breakdownsEnabled: boolean;
  breakdownSeed: number;
  bdTick: number;
  gameMonths: number;
  bdRngState: [number, number] | null;
  timetablesEnabled?: boolean;
  crashesEnabled?: boolean;
  crashSeed?: number;
  crashRngState?: [number, number] | null;
}

export interface RvHooks {
  stationIdAt?: (tile: number) => number | undefined;
  takeCargo?: (stationId: number, type: string, maxAmount: number, tick: number) => { amount: number; enqueueTick: number };
  deliver?: (cargoType: string, amount: number, src: number, dst: number, loadTick: number, tick: number) => number;
  onIncome?: (income: number) => void;
  currentTick?: () => number;
  onCrash?: (rvId: number, victims: number) => void;
}

/** Default RV base_life in years (RoadEngineSpec has no lifelength — refinement). */
const DEFAULT_RV_BASE_LIFE = 8;
/** RV default decay_speed (EngineInfo.decay_speed not in our spec). */
const DEFAULT_RV_DECAY_SPEED = 20;
/** Dedicated RV breakdown RNG salt (off the main _random stream). */
const RV_BREAKDOWN_SALT = 0x00d0eac0;
/** Dedicated RV crash RNG salt (V2). */
const RV_CRASH_SALT = 0x00c2a5b0;
/** RoadVehIsCrashed removes the wreck at crashed_ctr ≥ 2220 (roadveh_cmd.cpp:531). */
const RV_CRASH_MAX = 2220;
/** CmdTurnRoadVeh arms reverse_ctr = 180 (roadveh_cmd.cpp:386). */
const RV_TURN_TICKS = 180;

export class RoadVehicleManager {
  vehicles = new Map<number, RoadVehicle>();
  hooks: RvHooks = {};

  /** Breakdowns (P4e). Opt-in — off by default so fixtures are byte-identical.
   *  Dedicated RNG off the main stream; state hashed/saved only when enabled. */
  breakdownsEnabled = false;
  breakdownSeed = 0;
  gameMonths = 0;
  bdTick = 0;
  private engineParams = new Map<number, EngineReliability>();
  private _bdRng: Randomizer | null = null;

  /** Timetables (V1). Opt-in — off by default so fixtures are byte-identical.
   *  Integer-only, no RNG; state hashed/saved only when enabled. */
  timetablesEnabled = false;
  enableTimetables(): void { this.timetablesEnabled = true; }

  /** Set an RV's per-stop timetable (travel/wait ticks aligned to its stops). */
  setTimetable(rvId: number, travelTimes: number[], waitTimes: number[]): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv) return false;
    rv.travelTimes = travelTimes.slice();
    rv.waitTimes = waitTimes.slice();
    return true;
  }
  /** Auto-separation across a shared route group (CmdSetTimetableStart). */
  setTimetableStart(rvIds: number[], startTick: number): boolean {
    const vehs = rvIds.map((id) => this.vehicles.get(id)).filter((v): v is RoadVehicle => !!v);
    return ttSetStart(vehs, startTick);
  }

  /** Crashes (V2). Opt-in — off by default so fixtures are byte-identical.
   *  Dedicated RNG off the main stream; state hashed/saved only when enabled. */
  crashesEnabled = false;
  crashSeed = 0;
  private _crashRng: Randomizer | null = null;
  enableCrashes(gameSeed: number): void {
    this.crashesEnabled = true;
    this.crashSeed = (gameSeed ^ RV_CRASH_SALT) >>> 0;
    this.crashRng();
  }
  private crashRng(): Randomizer {
    if (!this._crashRng) { this._crashRng = new Randomizer(); this._crashRng.setSeed(this.crashSeed); }
    return this._crashRng;
  }

  /**
   * Crash an RV (RoadVehicle::Crash, roadveh_cmd.cpp:540-553). victims =
   * RandomRange(cargo+1) + 1 driver; crashed_ctr = flooded?2000:1. Passengers
   * lost; Accident news fired via the hook.
   */
  private crashRv(rv: RoadVehicle, flooded: boolean): void {
    this.applyCrash(rv, flooded ? 2000 : 1, this.crashRng().next());
  }

  /** Shared mutation for crashRv and crashByDisaster — see either caller. */
  private applyCrash(rv: RoadVehicle, crashCtr: number, randomDraw: number): void {
    if (rv.crashed) return;
    rv.crashed = true;
    rv.crashCtr = crashCtr;
    rv.victims = (randomDraw % (rv.cargoAmount + 1)) + 1; // +1 driver
    rv.cargoAmount = 0;
    rv.curSpeed = 0;
    rv.subspeed = 0;
    this.hooks.onCrash?.(rv.id, rv.victims);
  }

  /**
   * K6 (disaster_vehicle.cpp): a disaster FSM (Big-UFO-Destroyer ground
   * strike, aircraft crash-onto-vehicle) crashes an RV via the same
   * RoadVehicle::Crash path as `crashRv`, but draws its random victim count
   * from the *caller's* RNG stream instead of this manager's `crashRng()` —
   * disasters run their own dedicated, independently-seeded Randomizer (see
   * `enableDynamicOpen` in industry.ts for the pattern) and must not depend on
   * `crashesEnabled`/the unrelated V2 crash feature being on. Returns the RV's
   * tile and victim count for the caller's news item, or undefined if the RV
   * doesn't exist or is already crashed.
   */
  crashByDisaster(rvId: number, randomDraw: number): { tile: number; victims: number } | undefined {
    const rv = this.vehicles.get(rvId);
    if (!rv || rv.crashed) return undefined;
    this.applyCrash(rv, 1, randomDraw);
    return { tile: rv.path[rv.pathIdx] ?? rv.depotTile, victims: rv.victims };
  }

  /**
   * K6: DisasterTick_Big_Ufo landing (disaster_vehicle.cpp:588-604) forces a
   * breakdown — fixed breakdown_ctr=5, breakdown_delay=0xF0, not a random
   * roll — on every ground vehicle within `radius` tiles. No-op unless
   * breakdowns are enabled: a vehicle the breakdown subsystem doesn't track
   * has no VehicleBreakdown to arm, and `tick()` never looks at one for a
   * vehicle it isn't tracking (see the `this.breakdownsEnabled && rv.breakdown`
   * gate above).
   */
  breakdownRoadVehiclesNear(map: GameMap, centreTile: number, radius: number): void {
    if (!this.breakdownsEnabled) return;
    const cx = map.tileX(centreTile);
    const cy = map.tileY(centreTile);
    for (const rv of this.vehicles.values()) {
      if (rv.crashed || rv.state !== RvState.Moving || !rv.breakdown) continue;
      const tile = rv.path[rv.pathIdx];
      if (tile === undefined) continue;
      if (Math.abs(map.tileX(tile) - cx) <= radius && Math.abs(map.tileY(tile) - cy) <= radius) {
        rv.breakdown.breakdownCtr = 5;
        rv.breakdown.breakdownDelay = 0xf0;
      }
    }
  }

  constructor(
    private map: GameMap,
    private prices: Prices,
  ) {}

  enableBreakdowns(gameSeed: number): void {
    this.breakdownsEnabled = true;
    this.breakdownSeed = (gameSeed ^ RV_BREAKDOWN_SALT) >>> 0;
    for (const rv of this.vehicles.values()) this.initBreakdown(rv);
  }
  private breakdownRng(): Randomizer {
    if (!this._bdRng) {
      this._bdRng = new Randomizer();
      this._bdRng.setSeed((this.breakdownSeed ^ 0x5eed) >>> 0);
    }
    return this._bdRng;
  }
  private engParamsFor(spec: RoadEngineSpec): EngineReliability {
    let p = this.engineParams.get(spec.id);
    if (!p) {
      const r = new Randomizer();
      r.setSeed((this.breakdownSeed ^ Math.imul(spec.id + 1, 0x9e3779b1)) >>> 0);
      p = startupEngineReliability(r, DEFAULT_RV_BASE_LIFE, DEFAULT_RV_DECAY_SPEED);
      this.engineParams.set(spec.id, p);
    }
    return p;
  }
  private engineReliabilityNow(spec: RoadEngineSpec): number {
    return engineReliability(this.engParamsFor(spec), this.gameMonths);
  }
  private initBreakdown(rv: RoadVehicle): void {
    const p = this.engParamsFor(rv.spec);
    rv.breakdown = newBreakdownState(this.engineReliabilityNow(rv.spec), p.spdDec);
  }

  buy(depotTile: number, engineId: number): { ok: boolean; cost: number; rvId?: number } {
    if (getRoadTileType(this.map, depotTile) !== RoadTileType.Depot) return { ok: false, cost: 0 };
    const spec = ROAD_ENGINES.find((e) => e.id === engineId);
    if (!spec) return { ok: false, cost: 0 };
    const cost = roadEngineBuyCost(spec, (b) => this.prices.computeBase(b === PR_BUILD_VEHICLE_ROAD ? PR_BUILD_VEHICLE_ROAD : b));
    const rv = new RoadVehicle(spec, depotTile);
    if (this.breakdownsEnabled) this.initBreakdown(rv);
    this.vehicles.set(rv.id, rv);
    return { ok: true, cost, rvId: rv.id };
  }

  /** UI-I5 cont: toggle VS_STOPPED — a moving RV halts, a stopped one resumes. */
  startStop(rvId: number): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv) return false;
    rv.stopped = !rv.stopped;
    if (rv.stopped) { rv.curSpeed = 0; rv.subspeed = 0; }
    return true;
  }

  /** UI-I5 cont: clone an RV — buy the same engine in its home depot + copy stops. */
  cloneRv(rvId: number): { ok: boolean; cost: number; rvId?: number } {
    const src = this.vehicles.get(rvId);
    if (!src) return { ok: false, cost: 0 };
    const res = this.buy(src.depotTile, src.spec.id);
    if (!res.ok || res.rvId === undefined) return res;
    const nv = this.vehicles.get(res.rvId)!;
    nv.stops = src.stops.slice();
    nv.currentStop = 0;
    return res;
  }

  /* ------------------------------------------------ pV vehicle management */

  /** CmdRenameVehicle (vehicle_cmd.cpp:1078) — spec 35 §1. */
  renameRv(rvId: number, name: string): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv) return false;
    const others: string[] = [];
    for (const v of this.vehicles.values()) if (v !== rv && v.name !== '') others.push(v.name);
    if (!isValidVehicleName(name, others)) return false;
    rv.name = name;
    return true;
  }

  /** CmdChangeServiceInt (vehicle_cmd.cpp:1116) — spec 35 §2. */
  setServiceInterval(rvId: number, interval: number, isCustom: boolean, isPercent: boolean): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv) return false;
    const st = changeServiceInterval('road', interval, isCustom, isPercent);
    if (!st) return false;
    rv.serviceInterval = st.interval;
    rv.servintIsCustom = st.isCustom;
    rv.servintIsPercent = st.isPercent;
    return true;
  }

  /**
   * CmdTurnRoadVeh (roadveh_cmd.cpp:362-392) — spec 35 §6. Rejects stopped,
   * crashed, broken-down, in-depot and loading RVs, plus one-way road tiles and
   * tunnel/bridge heads entered head-on. On success arms the 180-tick turn
   * countdown; the tick loop flips the path when it fires.
   */
  turnRv(rvId: number): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv) return false;
    // :373-379 — every disqualifying vehicle state.
    if (rv.stopped || rv.crashed) return false;
    if (rv.breakdown && rv.breakdown.breakdownCtr !== 0) return false;
    if (rv.state === RvState.InDepot || rv.state === RvState.AtStop) return false;
    const tile = rv.path[rv.pathIdx];
    if (tile === undefined) return false;
    // :381 — a one-way road tile can't be turned on.
    if (isRoadTile(this.map, tile) && getRoadTileType(this.map, tile) === RoadTileType.Normal &&
        getDisallowedRoadDirections(this.map, tile) !== 0) return false;
    // :383 — inside a tunnel/bridge (wormhole) is out too.
    if (isRoadTunnelBridge(this.map, tile)) return false;
    rv.reverseCtr = RV_TURN_TICKS; // :386
    return true;
  }

  /**
   * CmdRefitVehicle for a road vehicle (vehicle_cmd.cpp:493) — spec 35 §7.
   * An RV is a single unit, so this refits it alone: legal only in a depot, and
   * only to a cargo in the engine's default-class refit mask.
   */
  refitRv(rvId: number, cargo: string): { ok: boolean; cost: number; capacity: number } {
    const rv = this.vehicles.get(rvId);
    if (!rv) return { ok: false, cost: 0, capacity: 0 };
    if (rv.state !== RvState.InDepot || rv.crashed) return { ok: false, cost: 0, capacity: 0 };
    const mask = refitMask({ kind: 'wagonOrRoad', defaultCargo: rv.spec.cargo });
    if (!mask.includes(cargo)) return { ok: false, cost: 0, capacity: 0 };
    const base = this.prices.computeBase(PR_BUILD_VEHICLE_ROAD);
    // refit_cost is 0 for every original road engine (table/engines.h:68 MR).
    const cost = refitCost(base, refitCostFactor(0, rv.cargoType, cargo), false);
    rv.refitCargo = cargo;
    rv.cargoAmount = 0; // refitting empties the vehicle
    return { ok: true, cost, capacity: rv.spec.capacity };
  }

  /** CmdMassStartStopVehicle (vehicle_cmd.cpp:666) — spec 35 §3. */
  massStartStop(start: boolean, depotTile?: number): number {
    let n = 0;
    for (const rv of this.vehicles.values()) {
      if (rv.crashed) continue;
      if (rv.stopped !== start) continue; // already in the target state
      if (depotTile !== undefined && !(rv.state === RvState.InDepot && rv.depotTile === depotTile)) continue;
      if (this.startStop(rv.id)) n++;
    }
    return n;
  }

  /** CmdDepotSellAllVehicles (vehicle_cmd.cpp:700) — spec 35 §4. */
  depotSellAll(depotTile: number): { refund: number; sold: number } {
    if (getRoadTileType(this.map, depotTile) !== RoadTileType.Depot) return { refund: 0, sold: 0 };
    let refund = 0;
    let sold = 0;
    for (const rv of [...this.vehicles.values()]) {
      if (rv.state !== RvState.InDepot || rv.depotTile !== depotTile) continue;
      refund += roadEngineBuyCost(rv.spec, (b) => this.prices.computeBase(b));
      this.vehicles.delete(rv.id);
      sold++;
    }
    return { refund, sold };
  }

  /** BFS route over road tiles + bay stops (P7: unweighted shortest). */
  private route(from: number, toStation: number): number[] | null {
    const map = this.map;
    const prev = new Map<number, number>();
    const queue: number[] = [from];
    prev.set(from, -1);

    // Road, depot, level crossing (P9d) + bay/drive-through road stops (B3) +
    // road tunnel/bridge heads (B5).
    const passable = (t: number): boolean =>
      isRoadTile(map, t) || isRoadStop(map, t) || isRoadTunnelBridge(map, t);
    // A drive-through stop only connects along its axis (X=1 → dx moves).
    const axisAllows = (t: number, dx: number, dy: number): boolean =>
      !isDriveThroughStop(map, t) ||
      (getDriveThroughAxis(map, t) === 1 ? dx !== 0 : dy !== 0);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (this.hooks.stationIdAt?.(cur) === toStation && isRoadStop(map, cur)) {
        const path: number[] = [];
        let c = cur;
        while (c !== -1) {
          path.push(c);
          c = prev.get(c)!;
        }
        path.reverse();
        return path;
      }
      const x = map.tileX(cur);
      const y = map.tileY(cur);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.isValidXY(nx, ny)) continue;
        const nt = map.tileXY(nx, ny);
        if (prev.has(nt)) continue;
        if (!passable(nt)) continue;
        // One-way: can't leave `cur` against its restriction (B3).
        if (oneWayBlocks(map, cur, dx, dy)) continue;
        // Drive-through stops connect only along their axis.
        if (!axisAllows(cur, dx, dy) || !axisAllows(nt, dx, dy)) continue;
        prev.set(nt, cur);
        queue.push(nt);
      }
      // Road tunnel/bridge: jump from this head to the far head (B5).
      if (isRoadTunnelBridge(map, cur)) {
        const other = getOtherTunnelBridgeEnd(map, cur);
        if (other !== null && !prev.has(other)) {
          prev.set(other, cur);
          queue.push(other);
        }
      }
    }
    return null;
  }

  setStops(rvId: number, stops: number[]): boolean {
    const rv = this.vehicles.get(rvId);
    if (!rv || stops.length === 0) return false;
    rv.stops = stops;
    rv.currentStop = 0;
    if (rv.state === RvState.InDepot) {
      const path = this.route(rv.depotTile, stops[0]!);
      if (!path) return false;
      rv.path = path;
      rv.pathIdx = 0;
      rv.state = RvState.Moving;
    }
    return true;
  }

  private static readonly LOAD_CYCLE = 40;

  tick(): void {
    const tick = this.hooks.currentTick?.() ?? 0;
    const newDay = this.breakdownsEnabled && this.bdTick % DAY_TICKS === 0;
    for (const rv of this.vehicles.values()) {
      // V2: a crashed RV runs its wreck timer, then is removed (RoadVehIsCrashed).
      if (rv.crashed) {
        rv.crashCtr++;
        if (rv.crashCtr >= RV_CRASH_MAX) this.vehicles.delete(rv.id);
        continue;
      }
      // V2: level-crossing collision — a train barred the crossing this RV is on.
      if (this.crashesEnabled && rv.state === RvState.Moving) {
        const cur = rv.path[rv.pathIdx];
        if (cur !== undefined && isCrossingBarred(this.map, cur)) { this.crashRv(rv, false); continue; }
        if (cur !== undefined && this.map.getTileType(cur) === TileType.Water) { this.crashRv(rv, true); continue; }
      }
      if (rv.stopped) continue; // UI-I5 cont: VS_STOPPED halts the RV
      // pV: an armed turn (CmdTurnRoadVeh reverse_ctr) runs down and flips the
      // RV back along the tiles it came from (roadveh_cmd.cpp:386 + :1584).
      if (rv.reverseCtr > 0) {
        rv.reverseCtr--;
        if (rv.reverseCtr === 0) this.applyTurn(rv);
      }
      if (this.timetablesEnabled) rv.currentOrderTime++; // per-tick order timer
      if (rv.state === RvState.Moving) {
        if (this.breakdownsEnabled && rv.breakdown && this.stepBreakdown(rv, newDay)) continue;
        this.move(rv);
        // Arrival: a travel leg just finished (Moving → AtStop this tick).
        // (move() mutates rv.state; TS can't narrow through it → read via cast.)
        if (this.timetablesEnabled && (rv.state as RvState) === RvState.AtStop) ttUpdate(rv, true, tick);
      } else if (rv.state === RvState.AtStop) {
        rv.loadCycle++;
        if (rv.loadCycle < RoadVehicleManager.LOAD_CYCLE) continue;
        rv.loadCycle = 0;
        this.loadUnload(rv, tick);
      }
    }
    if (this.breakdownsEnabled) this.bdTick++;
  }

  /** Reliability/breakdown machine for a moving RV; true = broken (skip move). */
  private stepBreakdown(rv: RoadVehicle, newDay: boolean): boolean {
    const bd = rv.breakdown!;
    if (newDay) checkVehicleBreakdown(bd, this.breakdownRng(), rv.curSpeed, false);
    const step = handleBreakdown(bd, this.bdTick, true);
    if (step.stopped) {
      rv.curSpeed = 0;
      rv.subspeed = 0;
      rv.breakdownFlag = true;
      return true;
    }
    rv.breakdownFlag = false;
    return false;
  }

  /** Service an RV's breakdown state (e.g. a depot visit) — serviceVehicle reset. */
  serviceVehicle(rvId: number): void {
    const rv = this.vehicles.get(rvId);
    if (rv?.breakdown) serviceVehicle(rv.breakdown, this.engineReliabilityNow(rv.spec));
  }

  /** Manager-level breakdown flags for save/load (P4e). */
  serializeState(): RoadVehManagerState {
    return {
      breakdownsEnabled: this.breakdownsEnabled,
      breakdownSeed: this.breakdownSeed,
      bdTick: this.bdTick,
      gameMonths: this.gameMonths,
      bdRngState: this._bdRng ? [this._bdRng.state[0], this._bdRng.state[1]] : null,
      timetablesEnabled: this.timetablesEnabled,
      crashesEnabled: this.crashesEnabled,
      crashSeed: this.crashSeed,
      crashRngState: this._crashRng ? [this._crashRng.state[0], this._crashRng.state[1]] : null,
    };
  }
  restoreState(st: RoadVehManagerState): void {
    this.breakdownsEnabled = st.breakdownsEnabled ?? false;
    this.breakdownSeed = st.breakdownSeed ?? 0;
    this.bdTick = st.bdTick ?? 0;
    this.gameMonths = st.gameMonths ?? 0;
    this.timetablesEnabled = st.timetablesEnabled ?? false;
    this.crashesEnabled = st.crashesEnabled ?? false;
    this.crashSeed = st.crashSeed ?? 0;
    if (st.crashRngState) {
      this._crashRng = new Randomizer();
      this._crashRng.state = [st.crashRngState[0] >>> 0, st.crashRngState[1] >>> 0];
    } else {
      this._crashRng = null;
    }
    if (st.bdRngState) {
      this._bdRng = new Randomizer();
      this._bdRng.state = [st.bdRngState[0] >>> 0, st.bdRngState[1] >>> 0];
    } else {
      this._bdRng = null;
    }
  }

  private move(rv: RoadVehicle): void {
    // Level crossing (P9d): hold before entering a barred crossing (roadveh_cmd.cpp:999).
    const next = rv.path[rv.pathIdx + 1];
    if (next !== undefined && isCrossingBarred(this.map, next)) {
      rv.curSpeed = 0;
      rv.subspeed = 0;
      return;
    }

    // DoUpdateSpeed-style: accel 256 subspeed units/tick (RV original model
    // roadveh_cmd.cpp:744: accel 256, overtaking 512)
    const spd = rv.subspeed + 256;
    rv.subspeed = spd & 0xff;
    const maxSpeed = rv.spec.maxSpeed;
    rv.curSpeed = Math.min(rv.curSpeed + (spd >> 8), maxSpeed);

    // Advance: RV speed unit is half train unit → advance = speed*3/4 /2
    let advance = Math.trunc((rv.curSpeed * 3) / 8) + rv.progress;
    const TILE_COST = 192 * 16;

    while (advance >= TILE_COST) {
      advance -= TILE_COST;
      rv.pathIdx++;
      if (rv.pathIdx >= rv.path.length - 1) {
        rv.state = RvState.AtStop;
        rv.curSpeed = 0;
        rv.progress = 0;
        rv.loadCycle = 0;
        return;
      }
    }
    rv.progress = advance;
  }

  /**
   * Execute an armed turn (pV): the RV heads back the way it came, then resumes
   * the route to its current stop from there. Upstream reverses the vehicle's
   * direction in place (roadveh_cmd.cpp:1584 RoadVehicle turn handling); with our
   * tile-path movement model the equivalent is walking the travelled prefix
   * backwards and re-routing from the far end.
   */
  private applyTurn(rv: RoadVehicle): void {
    if (rv.state !== RvState.Moving) return;
    const travelled = rv.path.slice(0, rv.pathIdx + 1);
    if (travelled.length < 2) return;
    rv.path = travelled.reverse();
    rv.pathIdx = 0;
    rv.progress = 0;
    rv.curSpeed = 0;
    rv.subspeed = 0;
  }

  private loadUnload(rv: RoadVehicle, tick: number): void {
    const stopStation = rv.stops[rv.currentStop]!;

    // Unload + pay
    if (rv.cargoAmount > 0 && rv.cargoSource !== stopStation) {
      const income = this.hooks.deliver?.(rv.cargoType, rv.cargoAmount, rv.cargoSource, stopStation, rv.cargoLoadTick, tick) ?? 0;
      this.hooks.onIncome?.(income);
      rv.cargoAmount = 0;
      return;
    }

    // Load
    if (rv.cargoAmount < rv.spec.capacity) {
      const res = this.hooks.takeCargo?.(stopStation, rv.cargoType, rv.spec.capacity - rv.cargoAmount, tick);
      if (res && res.amount > 0) {
        if (rv.cargoAmount === 0) rv.cargoLoadTick = res.enqueueTick;
        rv.cargoAmount += res.amount;
        rv.cargoSource = stopStation;
        return;
      }
    }

    // Depart to next stop — hold at the stop until the timetabled wait elapses.
    if (this.timetablesEnabled) {
      if (rv.currentOrderTime < ttWaitRemaining(rv)) return;
      ttUpdate(rv, false, tick); // wait leg finished (departure)
    }
    rv.currentStop = (rv.currentStop + 1) % rv.stops.length;
    const from = rv.path[rv.path.length - 1]!;
    const path = this.route(from, rv.stops[rv.currentStop]!);
    if (path) {
      rv.path = path;
      rv.pathIdx = 0;
      rv.progress = 0;
      rv.state = RvState.Moving;
    }
  }
}
