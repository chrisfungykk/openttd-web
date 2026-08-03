/**
 * Ships + docks; aircraft + airports.
 *
 * Upstream basis: src/ship_cmd.cpp (movement/pathfind over water),
 * src/station_map.h (Dock/Airport StationTypes), src/aircraft_cmd.cpp +
 * src/airport.cpp (airport state machines).
 *
 * P10 model: ships BFS-route over water tiles between docks (buoys as
 * optional waypoints); aircraft fly point-to-point between airports with a
 * simplified state machine (parked → taxi → takeoff → cruise → landing →
 * taxi → parked) preserving upstream's single-runway mutual exclusion —
 * full per-airport-type state machine tables are a documented deferral.
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { StationManager, CA_DOCK } from './station';
import { Randomizer } from './random';
import { DAY_TICKS } from './tick';
import { ttUpdate, ttWaitRemaining, ttSetStart } from './timetable';
import {
  checkVehicleBreakdown, clearAircraftBreakdown, engineReliability, handleAircraftBreakdown,
  handleBreakdown, newBreakdownState, serviceVehicle as serviceBreakdown, startupEngineReliability,
  type EngineReliability, type VehicleBreakdown,
} from './breakdown';
import {
  SHIP_ENGINES, AIRCRAFT_ENGINES, ShipSpec, AircraftSpec,
  shipBuyCost, aircraftBuyCost, PR_BUILD_STATION_DOCK, PR_BUILD_STATION_AIRPORT,
  PR_BUILD_VEHICLE_SHIP,
} from './data/water_air_engines';
import {
  changeServiceInterval, isValidVehicleName, refitCost, refitCostFactor, refitMask,
} from './vehicle_manage';
import { DEFAULT_GROUP } from './groups';
import {
  AIRPORT_SPECS, airportCapacity, airportCatchment, remapLegacyAirportId,
  SAVE_VERSION_AIRPORT_RENUMBER, airportHasHangar,
} from './data/airports';
// R5 (spec 103 §4): ship depot tiles are where a `goto_depot` order routes to.
import { isShipDepotTile } from './water';
import { AirportBlocks, BLOCK_AIRPORT_BUSY, BLOCK_NONE, AHeading } from './data/airport_fta';
// S3 (spec 57): the FTA movement driver.
import {
  airportMove, findFreeTerminal, findFreeHelipad, ftaFor, isTerminalHeading,
} from './airport_fta_move';

/** StationType values on MP_STATION (station_map.h enum order). */
export const STATION_TYPE_AIRPORT = 1;
export const STATION_TYPE_DOCK = 5;
export const STATION_TYPE_BUOY = 6;

export function makeDockTile(map: GameMap, t: number, sid: number, owner = 1): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = sid;
  map.m5[t] = 0;
  map.m6[t] = STATION_TYPE_DOCK << 3;
}

export function makeAirportTile(map: GameMap, t: number, sid: number, gfx: number, owner = 1): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = sid;
  map.m5[t] = gfx;
  map.m6[t] = STATION_TYPE_AIRPORT << 3;
}

export function stationTypeAt(map: GameMap, t: number): number {
  if (map.getTileType(t) !== TileType.Station) return -1;
  return (map.m6[t]! >> 3) & 0xf;
}

export enum VState {
  InDepot = 0,
  Moving = 1,
  AtStop = 2,
  TakingOff = 3,
  Cruising = 4,
  Landing = 5,
}

let nextShipId = 1;
let nextPlaneId = 1;
export function resetWaterAirIds(): void {
  nextShipId = 1;
  nextPlaneId = 1;
}
/** Bump the id allocators past a loaded max so post-load buys don't reuse ids (P13c). */
export function bumpWaterAirIds(minShip: number, minPlane: number): void {
  if (minShip > nextShipId) nextShipId = minShip;
  if (minPlane > nextPlaneId) nextPlaneId = minPlane;
}

export class Ship {
  readonly id: number;
  spec: ShipSpec;
  state = VState.AtStop;
  /** UI-I5 cont: VS_STOPPED — a stopped ship holds (never true in the corpus). */
  stopped = false;
  path: number[] = [];
  pathIdx = 0;
  progress = 0;
  curSpeed = 0;
  subspeed = 0;
  cargoAmount = 0;
  cargoSource = 0;
  cargoLoadTick = 0;
  stops: number[] = [];
  currentStop = 0;
  loadCycle = 0;
  /** Timetable (V1) — per-stop travel/wait ticks + running counters. */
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
  /** Breakdown state (P4f). Null unless breakdowns are enabled. */
  breakdown: VehicleBreakdown | null = null;
  breakdownFlag = false;

  /** Custom name (pV; CmdRenameVehicle). Empty = the default engine name. */
  name = '';
  /** Service interval + flags (pV; CmdChangeServiceInt). */
  serviceInterval = 0;
  /**
   * R5 (spec 103 §4): the tile of a pending `goto_depot` order, or null.
   *
   * Upstream keeps this in `current_order` as `OT_GOTO_DEPOT` with
   * `OrderDepotTypeFlag::Service`; ours is a single field because a ship has
   * one such order at a time and there is no order *type* on this vehicle to
   * fold it into yet.
   */
  depotOrderTile: number | null = null;
  servintIsCustom = false;
  servintIsPercent = false;
  /** Refitted cargo (pV; CmdRefitVehicle). Null = the spec's default cargo. */
  refitCargo: string | null = null;
  /** Vehicle group (pX; group_cmd.cpp:524-551). DEFAULT_GROUP = ungrouped. */
  groupId: number = DEFAULT_GROUP;

  /** The cargo this ship actually carries — the refit override, else the spec's. */
  get cargoType(): string {
    return this.refitCargo ?? this.spec.cargo;
  }

  constructor(spec: ShipSpec, home: number) {
    this.id = nextShipId++;
    this.spec = spec;
    this.path = [home];
  }
}

export class Aircraft {
  readonly id: number;
  spec: AircraftSpec;
  state = VState.AtStop;
  /** Current airport station id; destination while cruising. */
  atStation: number;
  destStation = 0;
  /** Cruise progress 0..1 ×4096. */
  cruiseProgress = 0;
  cruiseLength = 0;
  stops: number[] = [];
  currentStop = 0;
  loadCycle = 0;
  paxAboard = 0;
  mailAboard = 0;
  cargoSource = 0;
  cargoLoadTick = 0;
  /** Timetable (V1) — per-stop travel/wait ticks + running counters. */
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
  /** Breakdown state (P4f). Null unless breakdowns are enabled. */
  breakdown: VehicleBreakdown | null = null;
  breakdownFlag = false;
  /** Crash state (P4g). crashCtr 0 = fine; >0 = crashed, counts up to removal. */
  crashed = false;
  crashCtr = 0;
  victims = 0;
  /** UI-I5 cont: VS_STOPPED — a stopped aircraft holds (never true in the corpus). */
  stopped = false;
  /** Custom name (pV; CmdRenameVehicle). Empty = the default engine name. */
  name = '';
  /** Service interval + flags (pV; CmdChangeServiceInt). */
  serviceInterval = 0;
  /** R5 (spec 103 §4): the station id of a pending hangar order, or null. */
  depotOrderStation: number | null = null;
  servintIsCustom = false;
  servintIsPercent = false;
  /** Vehicle group (pX; group_cmd.cpp:524-551). DEFAULT_GROUP = ungrouped. */
  groupId: number = DEFAULT_GROUP;
  /**
   * V6a: the airport block this plane currently holds (BLOCK_NONE = none). Only
   * meaningful under `airportFtaEnabled`; the runway (AIRPORT_BUSY) reservation
   * that serialises takeoff/landing at a live airport.
   */
  ftaHeld = BLOCK_NONE;
  /**
   * S3 (spec 57): the plane's node in its airport's FTA graph, and the heading
   * it is moving toward. Only meaningful under `airportFtaEnabled`; the tick
   * walks the graph node by node so planes taxi and queue instead of teleporting
   * between the four coarse `VState`s.
   */
  ftaPos = 0;
  ftaHeading: number = AHeading.HANGAR;
  /** Ticks spent waiting on a blocked node — surfaced for the QA probe. */
  ftaWaited = 0;

  constructor(spec: AircraftSpec, station: number) {
    this.id = nextPlaneId++;
    this.spec = spec;
    this.atStation = station;
  }
}

/** Manager-level water/air breakdown + crash flags persisted in save/load (P4f/P4g). */
export interface WaterAirManagerState {
  breakdownsEnabled: boolean;
  breakdownSeed: number;
  bdTick: number;
  gameMonths: number;
  bdRngState: [number, number] | null;
  crashesEnabled?: boolean;
  crashSeed?: number;
  crashRngState?: [number, number] | null;
  /** E1: airport layout type per station + FSM-depth opt-in flag (B7). */
  airportType?: [number, number][];
  airportFsmDepthEnabled?: boolean;
  /** V1: ship/aircraft timetables opt-in flag. */
  timetablesEnabled?: boolean;
  /** V6a: airport taxi-node FTA contention opt-in flag. */
  airportFtaEnabled?: boolean;
}

const DEFAULT_WA_BASE_LIFE = 8; // years — ShipSpec/AircraftSpec carry no lifelength
const DEFAULT_WA_DECAY_SPEED = 20;
const WA_BREAKDOWN_SALT = 0x0057a1e2;
/**
 * K5: aircraft never stop for a breakdown (vehicle.cpp:1330) — SPEED_LIMIT_BROKEN
 * (aircraft_cmd.cpp:633) caps their display speed instead of zeroing it.
 */
const SPEED_LIMIT_BROKEN = 320;

// Aircraft crashes (P4g). MaybeCrashAirplane (aircraft_cmd.cpp:1384): default
// plane_crashes=2 → prob = (0x4000 << 2) / 1500; crash iff GB(Random(),0,22) ≤ prob.
const AIRCRAFT_CRASH_SALT = 0x000a1c5a;
const PLANE_CRASHES = 2;
const CRASH_PROB = Math.trunc((0x4000 << PLANE_CRASHES) / 1500); // = 43
/** crashed_counter removal threshold (aircraft_cmd.cpp:1223), advanced +3/tick. */
const AIRCRAFT_CRASH_MAX = 10000;

export interface WAHooks {
  stationIdAt?: (tile: number) => number | undefined;
  takeCargo?: (stationId: number, type: string, maxAmount: number, tick: number) => { amount: number; enqueueTick: number };
  deliver?: (cargoType: string, amount: number, src: number, dst: number, loadTick: number, tick: number) => number;
  onIncome?: (income: number) => void;
  currentTick?: () => number;
  stationSign?: (stationId: number) => number | undefined;
  /** An aircraft crashed (P4g) — reports the plane id + victim count (news). */
  onAircraftCrash?: (planeId: number, victims: number) => void;
}

export class WaterAirManager {
  ships = new Map<number, Ship>();
  aircraft = new Map<number, Aircraft>();
  /** Runway occupancy per airport station id (single-runway exclusion). */
  private runwayBusy = new Map<number, number>();
  /** B7: airport layout type per station (for capacity + hangar view). */
  airportType = new Map<number, number>();
  /**
   * B7: opt-in terminal-capacity gate. Off by default so the aircraft FSM stays
   * byte-identical; when on, a landing plane parks only if a terminal is free,
   * else it keeps circling — enabling airport congestion (intl w/o lock).
   */
  airportFsmDepthEnabled = false;

  /**
   * V6a: airport taxi-node FTA contention. Opt-in — off by default (fixtures
   * byte-identical). When on, takeoff/landing acquire the shared runway block
   * (AIRPORT_BUSY) via a per-station `AirportBlocks` reservation (the real FTA
   * engine primitive) instead of the `runwayBusy` single-holder map, so two
   * planes serialise on the runway through the block model.
   */
  airportFtaEnabled = false;
  enableAirportFta(): void { this.airportFtaEnabled = true; }
  private airportBlocks = new Map<number, AirportBlocks>();
  private blocksFor(station: number): AirportBlocks {
    let b = this.airportBlocks.get(station);
    if (!b) { b = new AirportBlocks(); this.airportBlocks.set(station, b); }
    return b;
  }

  /**
   * V6a: rebuild the per-station block reservations from the planes' held blocks
   * (call after a save-load so a mid-runway plane's reservation is restored and
   * still blocks a second plane). A taking-off plane holds its `atStation`
   * runway; a landing plane holds its `destStation` runway.
   */
  rebuildAirportReservations(): void {
    this.airportBlocks.clear();
    if (!this.airportFtaEnabled) return;
    for (const p of this.aircraft.values()) {
      if (p.ftaHeld === BLOCK_NONE) continue;
      const station = p.state === VState.TakingOff ? p.atStation : p.destStation;
      this.blocksFor(station).reserve(p.ftaHeld);
    }
  }

  /** Timetables (V1). Opt-in — off by default (fixtures byte-identical). Ships +
   *  aircraft share the P11e engine via the stops-based `TtVehicle` interface. */
  timetablesEnabled = false;
  enableTimetables(): void { this.timetablesEnabled = true; }
  setShipTimetable(id: number, travel: number[], wait: number[]): boolean {
    const s = this.ships.get(id);
    if (!s) return false;
    s.travelTimes = travel.slice(); s.waitTimes = wait.slice();
    return true;
  }
  setAircraftTimetable(id: number, travel: number[], wait: number[]): boolean {
    const a = this.aircraft.get(id);
    if (!a) return false;
    a.travelTimes = travel.slice(); a.waitTimes = wait.slice();
    return true;
  }
  setShipTimetableStart(ids: number[], startTick: number): boolean {
    return ttSetStart(ids.map((i) => this.ships.get(i)).filter((v): v is Ship => !!v), startTick);
  }
  setAircraftTimetableStart(ids: number[], startTick: number): boolean {
    return ttSetStart(ids.map((i) => this.aircraft.get(i)).filter((v): v is Aircraft => !!v), startTick);
  }
  hooks: WAHooks = {};

  // Breakdowns (P4f). Opt-in — off by default so fixtures are byte-identical.
  // Dedicated RNG off the main stream; ships get a reliability bonus. Mirrors the
  // train (P4c) / road-vehicle (P4e) wiring.
  breakdownsEnabled = false;
  breakdownSeed = 0;
  gameMonths = 0;
  bdTick = 0;
  private _bdRng: Randomizer | null = null;
  private _relCache = new Map<string, EngineReliability>();

  // Aircraft crashes (P4g). Opt-in; dedicated crash RNG off the main stream.
  crashesEnabled = false;
  crashSeed = 0;
  private _crashRng: Randomizer | null = null;

  constructor(
    private map: GameMap,
    private prices: Prices,
    private stations: StationManager,
  ) {}

  /** Turn breakdowns on (dedicated salted RNG) + init every existing vehicle. */
  enableBreakdowns(gameSeed: number): void {
    this.breakdownsEnabled = true;
    this.breakdownSeed = (gameSeed ^ WA_BREAKDOWN_SALT) >>> 0;
    for (const ship of this.ships.values()) this.initShipBreakdown(ship);
    for (const plane of this.aircraft.values()) this.initAircraftBreakdown(plane);
  }

  private breakdownRng(): Randomizer {
    if (!this._bdRng) {
      this._bdRng = new Randomizer();
      this._bdRng.setSeed((this.breakdownSeed ^ 0x5eed) >>> 0);
    }
    return this._bdRng;
  }

  /** Per-engine reliability params (cached), salted per vehicle-kind + id. */
  private engParams(kind: 's' | 'a', id: number): EngineReliability {
    const key = `${kind}${id}`;
    let p = this._relCache.get(key);
    if (!p) {
      const r = new Randomizer();
      r.setSeed((this.breakdownSeed ^ Math.imul(id + (kind === 's' ? 1 : 1000), 0x9e3779b1)) >>> 0);
      p = startupEngineReliability(r, DEFAULT_WA_BASE_LIFE, DEFAULT_WA_DECAY_SPEED);
      this._relCache.set(key, p);
    }
    return p;
  }

  // K5: the ship's +0x6666 reliability bonus (vehicle.cpp:1313) only shifts the
  // breakdown-*roll* comparison inside checkVehicleBreakdown(..., isShip=true) —
  // it must not be baked into the stored reliability, or the vehicle-details
  // pane (vehicle_gui.cpp:2633) would display an inflated, wrong percentage.
  private shipReliabilityNow(spec: ShipSpec): number {
    return engineReliability(this.engParams('s', spec.id), this.gameMonths);
  }
  private aircraftReliabilityNow(spec: AircraftSpec): number {
    return engineReliability(this.engParams('a', spec.id), this.gameMonths);
  }
  private initShipBreakdown(ship: Ship): void {
    ship.breakdown = newBreakdownState(this.shipReliabilityNow(ship.spec), this.engParams('s', ship.spec.id).spdDec);
  }
  private initAircraftBreakdown(plane: Aircraft): void {
    plane.breakdown = newBreakdownState(this.aircraftReliabilityNow(plane.spec), this.engParams('a', plane.spec.id).spdDec);
  }

  /** Advance a ship's reliability/breakdown machine; true = broken (skip movement). */
  private stepBreakdown(bd: VehicleBreakdown, curSpeed: number, newDay: boolean): boolean {
    // isShip=true (vehicle.cpp:1313): ships get the +0x6666 comparison-only bonus.
    if (newDay) checkVehicleBreakdown(bd, this.breakdownRng(), curSpeed, false, true);
    return handleBreakdown(bd, this.bdTick, false).stopped;
  }

  /** Service a ship/aircraft breakdown (reset reliability + clear). */
  /** Turn aircraft crashes on (dedicated salted RNG off the main stream). */
  enableAircraftCrashes(gameSeed: number): void {
    this.crashesEnabled = true;
    this.crashSeed = (gameSeed ^ AIRCRAFT_CRASH_SALT) >>> 0;
  }
  private crashRng(): Randomizer {
    if (!this._crashRng) {
      this._crashRng = new Randomizer();
      this._crashRng.setSeed(this.crashSeed);
    }
    return this._crashRng;
  }

  /** MaybeCrashAirplane (aircraft_cmd.cpp:1384) — rolled when a plane lands. */
  private maybeCrashAircraft(plane: Aircraft): void {
    if ((this.crashRng().next() & 0x3fffff) > CRASH_PROB) return; // GB(r,0,22) > prob
    this.crashAircraft(plane);
  }

  private crashAircraft(plane: Aircraft): void {
    if (plane.crashed) return;
    plane.crashed = true;
    plane.crashCtr = 1;
    plane.victims = this.crashRng().next() % (plane.paxAboard + 1); // RandomRange(pass+1)
    plane.paxAboard = 0;
    plane.mailAboard = 0;
    const tile = this.stations.stations.get(plane.atStation)?.signTile;
    if (tile !== undefined) this.stations.modifyStationRatingAround(tile, 1, -160, 30);
    this.hooks.onAircraftCrash?.(plane.id, plane.victims);
  }

  /** Advance a crashed aircraft; true → remove it (rubble cleared). */
  private handleCrashedAircraft(plane: Aircraft): boolean {
    plane.crashCtr += 3;
    return plane.crashCtr >= AIRCRAFT_CRASH_MAX;
  }

  serviceShip(shipId: number): void {
    const s = this.ships.get(shipId);
    if (s?.breakdown) serviceBreakdown(s.breakdown, this.shipReliabilityNow(s.spec));
  }
  serviceAircraft(planeId: number): void {
    const a = this.aircraft.get(planeId);
    if (a?.breakdown) serviceBreakdown(a.breakdown, this.aircraftReliabilityNow(a.spec));
  }

  /**
   * Q4 (spec 96 §5): depot-service routing for ships and aircraft.
   *
   * `serviceInterval` has been on both vehicle types since pV and **nothing
   * has ever read it** — there is no order type that sends a ship or a plane
   * anywhere, so the interval counted down against nothing and `serviceShip`
   * was reachable only by hand.
   *
   * This is the minimum honest version: when a vehicle's interval has elapsed
   * *and it is stopped at a stop*, it is serviced there. Not upstream's
   * `CheckIfShipNeedsService` order machinery — that needs a depot-order model
   * these two types do not have — but enough that the interval is not
   * decorative, and a natural place for the real routing to land later.
   *
   * Opt-in: `serviceIntervalsEnabled` is off by default, so the flag-off tick
   * is byte-identical.
   */
  serviceIntervalsEnabled = false;
  enableServiceIntervals(): void {
    this.serviceIntervalsEnabled = true;
  }

  /** Days since each vehicle was last serviced, keyed by vehicle id. */
  private readonly sinceService = new Map<string, number>();

  private serviceKey(kind: 'ship' | 'air', id: number): string {
    return `${kind}:${id}`;
  }

  /**
   * One day's worth of service accounting. Called from the tick on a day
   * boundary; a no-op unless `serviceIntervalsEnabled`.
   */
  advanceServiceDay(): void {
    if (!this.serviceIntervalsEnabled) return;

    for (const ship of this.ships.values()) {
      if (ship.serviceInterval <= 0) continue;
      const key = this.serviceKey('ship', ship.id);
      const days = (this.sinceService.get(key) ?? 0) + 1;
      // Only serviced while at a stop: a ship mid-ocean cannot visit a depot,
      // and pretending otherwise would make the interval meaningless in the
      // other direction.
      // R5 (spec 103 §4): the real thing. `CheckIfShipNeedsService`
      // (ship_cmd.cpp:203) issues `MakeGoToDepot(depot, OrderDepotTypeFlag::
      // Service)` toward the nearest depot; arrival at that depot is what
      // services the ship. Q4's stopgap serviced it wherever it stood, and said
      // so — this replaces that with a routed order.
      if (days >= ship.serviceInterval) {
        const depot = this.nearestShipDepot(ship);
        if (depot !== null) {
          ship.depotOrderTile = depot;
          // Arrival is what completes it (see `arriveAtDepot`); until then the
          // counter keeps running, as upstream's does.
          this.sinceService.set(key, days);
          continue;
        }
        // No depot reachable: upstream drops the order rather than leaving a
        // dangling one, and a ship with nowhere to go is serviced where it is —
        // which is the Q4 behaviour, now the documented fallback.
        ship.depotOrderTile = null;
        if (ship.state === VState.AtStop) {
          this.serviceShip(ship.id);
          this.sinceService.set(key, 0);
          continue;
        }
      }
      this.sinceService.set(key, days);
    }

    for (const plane of this.aircraft.values()) {
      if (plane.serviceInterval <= 0) continue;
      const key = this.serviceKey('air', plane.id);
      const days = (this.sinceService.get(key) ?? 0) + 1;
      if (days >= plane.serviceInterval) {
        // `CheckIfAircraftNeedsService` (aircraft_cmd.cpp:428) will only send a
        // plane to an airport that **has a hangar** — a Heliport has none, and
        // a plane ordered there would have nowhere to be serviced.
        const hangar = this.nearestHangar(plane);
        if (hangar !== null) {
          plane.depotOrderStation = hangar;
          this.sinceService.set(key, days);
          continue;
        }
        plane.depotOrderStation = null;
        if (plane.state === VState.AtStop) {
          this.serviceAircraft(plane.id);
          this.sinceService.set(key, 0);
          continue;
        }
      }
      this.sinceService.set(key, days);
    }
  }

  /**
   * `FindClosestShipDepot` (ship_cmd.cpp:212) — the nearest ship-depot tile,
   * by Manhattan distance from the ship's current tile.
   *
   * Upstream measures a pathfinder distance capped by
   * `maximum_go_to_depot_penalty`; ours has no ship pathfinder cost model, so
   * this is straight-line with no cap. A ship that cannot actually reach the
   * depot will simply never arrive, and the fallback above services it in
   * place — the same outcome upstream reaches by returning `nullptr`.
   */
  private nearestShipDepot(ship: { path: number[]; pathIdx: number }): number | null {
    const from = ship.path[ship.pathIdx] ?? ship.path[0];
    if (from === undefined) return null;
    let best: number | null = null;
    let bestD = Infinity;
    for (const t of this.shipDepotTiles) {
      const d = Math.abs(this.map.tileX(t) - this.map.tileX(from))
        + Math.abs(this.map.tileY(t) - this.map.tileY(from));
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  /** The nearest airport station that has a hangar (aircraft_cmd.cpp:428). */
  private nearestHangar(plane: { destStation?: number | undefined }): number | null {
    for (const [station, type] of this.airportType) {
      if (!airportHasHangar(type)) continue;
      // With one airport the nearest is the only one; with several, prefer the
      // plane's own destination, which is where it is already heading.
      if (plane.destStation === station) return station;
    }
    for (const [station, type] of this.airportType) {
      if (airportHasHangar(type)) return station;
    }
    return null;
  }

  /**
   * R5: the ship-depot tiles on the map, rebuilt on demand.
   *
   * Kept as a lazily-filled list rather than a map scan per service check —
   * `advanceServiceDay` runs per vehicle per day, and a full map walk there
   * would be the most expensive thing in the tick for a feature that is off by
   * default.
   */
  private shipDepotTilesCache: number[] | null = null;
  private get shipDepotTiles(): number[] {
    if (this.shipDepotTilesCache === null) {
      const out: number[] = [];
      for (let t = 0; t < this.map.size; t++) {
        if (isShipDepotTile(this.map, t)) out.push(t);
      }
      this.shipDepotTilesCache = out;
    }
    return this.shipDepotTilesCache;
  }

  /** Invalidate the depot cache — called when a ship depot is built or removed. */
  invalidateShipDepots(): void {
    this.shipDepotTilesCache = null;
  }

  /**
   * A vehicle carrying a depot order has arrived. Services it and clears the
   * order, which is upstream's `VehicleEnterDepot` for these two types.
   */
  arriveAtDepot(kind: 'ship' | 'air', id: number): void {
    if (kind === 'ship') {
      const ship = this.ships.get(id);
      if (!ship || ship.depotOrderTile === null) return;
      ship.depotOrderTile = null;
      this.serviceShip(id);
    } else {
      const plane = this.aircraft.get(id);
      if (!plane || plane.depotOrderStation === null) return;
      plane.depotOrderStation = null;
      this.serviceAircraft(id);
    }
    this.sinceService.set(this.serviceKey(kind, id), 0);
  }

  serializeState(): WaterAirManagerState {
    return {
      breakdownsEnabled: this.breakdownsEnabled,
      breakdownSeed: this.breakdownSeed,
      bdTick: this.bdTick,
      gameMonths: this.gameMonths,
      bdRngState: this._bdRng ? [this._bdRng.state[0], this._bdRng.state[1]] : null,
      crashesEnabled: this.crashesEnabled,
      crashSeed: this.crashSeed,
      crashRngState: this._crashRng ? [this._crashRng.state[0], this._crashRng.state[1]] : null,
      airportType: [...this.airportType.entries()],
      airportFsmDepthEnabled: this.airportFsmDepthEnabled,
      airportFtaEnabled: this.airportFtaEnabled,
      timetablesEnabled: this.timetablesEnabled,
    };
  }
  /**
   * `saveVersion` is the version the file was written at. It exists for one
   * reason: Q1 renumbered airport type ids to upstream's `AirportTypes`
   * (spec 93 §4), and `airportType` is a *saved* map of station → type. Below
   * `SAVE_VERSION_AIRPORT_RENUMBER` the stored ids are B7's order and must be
   * remapped, or a saved Metropolitan loads as a 1×1 Heliport.
   */
  restoreState(st: WaterAirManagerState, saveVersion = Number.MAX_SAFE_INTEGER): void {
    this.breakdownsEnabled = st.breakdownsEnabled ?? false;
    this.breakdownSeed = st.breakdownSeed ?? 0;
    this.bdTick = st.bdTick ?? 0;
    this.gameMonths = st.gameMonths ?? 0;
    if (st.bdRngState) {
      this._bdRng = new Randomizer();
      this._bdRng.state = [st.bdRngState[0] >>> 0, st.bdRngState[1] >>> 0];
    } else {
      this._bdRng = null;
    }
    this.crashesEnabled = st.crashesEnabled ?? false;
    this.crashSeed = st.crashSeed ?? 0;
    if (st.crashRngState) {
      this._crashRng = new Randomizer();
      this._crashRng.state = [st.crashRngState[0] >>> 0, st.crashRngState[1] >>> 0];
    } else {
      this._crashRng = null;
    }
    // E1: airport layout types + FSM-depth flag (?? defaults for pre-v6 saves).
    // Q1: pre-renumber saves carry B7's type ids — remap them (spec 93 §4).
    this.airportType = new Map(
      saveVersion < SAVE_VERSION_AIRPORT_RENUMBER
        ? (st.airportType ?? []).map(([station, type]) => [station, remapLegacyAirportId(type)] as [number, number])
        : (st.airportType ?? []),
    );
    this.airportFsmDepthEnabled = st.airportFsmDepthEnabled ?? false;
    this.airportFtaEnabled = st.airportFtaEnabled ?? false;
    this.timetablesEnabled = st.timetablesEnabled ?? false;
  }

  // --- Build ---------------------------------------------------------------

  /** Dock on a coast tile (water, shore slope). Cost PR_BUILD_STATION_DOCK. */
  buildDock(t: number): { ok: boolean; cost: number; stationId?: number } {
    const map = this.map;
    if (map.getTileType(t) !== TileType.Water) return { ok: false, cost: 0 };
    const st = this.stations.register([t], CA_DOCK); // V6b: dock catchment 5
    makeDockTile(map, t, st.id);
    return { ok: true, cost: this.prices.computeBase(PR_BUILD_STATION_DOCK), stationId: st.id };
  }

  /**
   * Build an airport of the given layout type (B7) on a flat clear W×H area.
   * type defaults to 0 (Small 4×3 — the original behaviour). Cost per tile
   * PR_BUILD_STATION_AIRPORT.
   */
  buildAirport(
    x: number,
    y: number,
    type = 0,
  ): { ok: boolean; cost: number; stationId?: number } {
    const map = this.map;
    const spec = AIRPORT_SPECS[type] ?? AIRPORT_SPECS[0]!;
    const tiles: number[] = [];
    for (let dy = 0; dy < spec.h; dy++) {
      for (let dx = 0; dx < spec.w; dx++) {
        if (!map.isValidXY(x + dx, y + dy)) return { ok: false, cost: 0 };
        const t = map.tileXY(x + dx, y + dy);
        if (map.getTileType(t) !== TileType.Clear || map.tileSlope(t).slope !== Slope.Flat) {
          return { ok: false, cost: 0 };
        }
        tiles.push(t);
      }
    }
    const st = this.stations.register(tiles, airportCatchment(spec.id)); // V6b: per-spec air catchment
    tiles.forEach((t, i) => makeAirportTile(map, t, st.id, i));
    this.airportType.set(st.id, spec.id);
    return { ok: true, cost: tiles.length * this.prices.computeBase(PR_BUILD_STATION_AIRPORT), stationId: st.id };
  }

  /** Aircraft currently parked (AtStop) at an airport station (B7 hangar view). */
  aircraftAt(stationId: number): Aircraft[] {
    return [...this.aircraft.values()].filter((p) => p.atStation === stationId);
  }

  // --- Vehicles ------------------------------------------------------------

  buyShip(dockStation: number, engineId: number): { ok: boolean; cost: number; shipId?: number } {
    const spec = SHIP_ENGINES.find((s) => s.id === engineId);
    const st = this.stations.stations.get(dockStation);
    if (!spec || !st) return { ok: false, cost: 0 };
    const ship = new Ship(spec, st.signTile);
    if (this.breakdownsEnabled) this.initShipBreakdown(ship);
    this.ships.set(ship.id, ship);
    return { ok: true, cost: shipBuyCost(spec, (b) => this.prices.computeBase(b)), shipId: ship.id };
  }

  buyAircraft(airportStation: number, engineId: number): { ok: boolean; cost: number; planeId?: number } {
    const spec = AIRCRAFT_ENGINES.find((s) => s.id === engineId);
    const st = this.stations.stations.get(airportStation);
    if (!spec || !st) return { ok: false, cost: 0 };
    const plane = new Aircraft(spec, airportStation);
    if (this.breakdownsEnabled) this.initAircraftBreakdown(plane);
    this.aircraft.set(plane.id, plane);
    return { ok: true, cost: aircraftBuyCost(spec, (b) => this.prices.computeBase(b)), planeId: plane.id };
  }

  setShipStops(shipId: number, stops: number[]): boolean {
    const ship = this.ships.get(shipId);
    if (!ship || stops.length === 0) return false;
    ship.stops = stops;
    ship.currentStop = 0;
    return this.routeShip(ship);
  }

  /** UI-I5 cont: toggle VS_STOPPED on a ship (halt/resume). */
  startStopShip(shipId: number): boolean {
    const s = this.ships.get(shipId);
    if (!s) return false;
    s.stopped = !s.stopped;
    if (s.stopped) { s.curSpeed = 0; s.subspeed = 0; }
    return true;
  }

  /** UI-I5 cont: toggle VS_STOPPED on an aircraft (halt/resume). */
  startStopAircraft(planeId: number): boolean {
    const p = this.aircraft.get(planeId);
    if (!p) return false;
    p.stopped = !p.stopped;
    return true;
  }

  /* ------------------------------------------------ pV vehicle management */

  /** CmdRenameVehicle (vehicle_cmd.cpp:1078) — spec 35 §1, ships. */
  renameShip(shipId: number, name: string): boolean {
    const ship = this.ships.get(shipId);
    if (!ship) return false;
    const others: string[] = [];
    for (const s of this.ships.values()) if (s !== ship && s.name !== '') others.push(s.name);
    if (!isValidVehicleName(name, others)) return false;
    ship.name = name;
    return true;
  }

  /** CmdRenameVehicle (vehicle_cmd.cpp:1078) — spec 35 §1, aircraft. */
  renameAircraft(planeId: number, name: string): boolean {
    const plane = this.aircraft.get(planeId);
    if (!plane) return false;
    const others: string[] = [];
    for (const p of this.aircraft.values()) if (p !== plane && p.name !== '') others.push(p.name);
    if (!isValidVehicleName(name, others)) return false;
    plane.name = name;
    return true;
  }

  /** CmdChangeServiceInt (vehicle_cmd.cpp:1116) — spec 35 §2, ships (def 360 d). */
  setShipServiceInterval(shipId: number, interval: number, isCustom: boolean, isPercent: boolean): boolean {
    const ship = this.ships.get(shipId);
    if (!ship) return false;
    const st = changeServiceInterval('ship', interval, isCustom, isPercent);
    if (!st) return false;
    ship.serviceInterval = st.interval;
    ship.servintIsCustom = st.isCustom;
    ship.servintIsPercent = st.isPercent;
    return true;
  }

  /** CmdChangeServiceInt (vehicle_cmd.cpp:1116) — spec 35 §2, aircraft (def 100 d). */
  setAircraftServiceInterval(planeId: number, interval: number, isCustom: boolean, isPercent: boolean): boolean {
    const plane = this.aircraft.get(planeId);
    if (!plane) return false;
    const st = changeServiceInterval('air', interval, isCustom, isPercent);
    if (!st) return false;
    plane.serviceInterval = st.interval;
    plane.servintIsCustom = st.isCustom;
    plane.servintIsPercent = st.isPercent;
    return true;
  }

  /**
   * CmdRefitVehicle for a ship (vehicle_cmd.cpp:493, `only_this` forced true for
   * ships at :527) — spec 35 §7. The ship must be at a stop (our equivalent of
   * "stopped in a depot": ships have no depots yet — documented refinement), and
   * the target cargo must be in the ferry/tanker/cargo-ship class mask.
   */
  refitShip(shipId: number, cargo: string): { ok: boolean; cost: number; capacity: number } {
    const ship = this.ships.get(shipId);
    if (!ship) return { ok: false, cost: 0, capacity: 0 };
    if (ship.state !== VState.AtStop) return { ok: false, cost: 0, capacity: 0 };
    const mask = refitMask({ kind: 'ship', defaultCargo: ship.spec.cargo });
    if (!mask.includes(cargo)) return { ok: false, cost: 0, capacity: 0 };
    const base = this.prices.computeBase(PR_BUILD_VEHICLE_SHIP);
    // refit_cost is 0 for every original ship engine (table/engines.h:80 MS).
    const cost = refitCost(base, refitCostFactor(0, ship.cargoType, cargo), false);
    ship.refitCargo = cargo;
    ship.cargoAmount = 0; // refitting empties the vehicle
    return { ok: true, cost, capacity: ship.spec.capacity };
  }

  /** CmdMassStartStopVehicle (vehicle_cmd.cpp:666) — spec 35 §3, ships. */
  massStartStopShips(start: boolean): number {
    let n = 0;
    for (const s of this.ships.values()) {
      if (s.stopped !== start) continue;
      if (this.startStopShip(s.id)) n++;
    }
    return n;
  }

  /** CmdMassStartStopVehicle (vehicle_cmd.cpp:666) — spec 35 §3, aircraft. */
  massStartStopAircraft(start: boolean): number {
    let n = 0;
    for (const p of this.aircraft.values()) {
      if (p.crashed) continue;
      if (p.stopped !== start) continue;
      if (this.startStopAircraft(p.id)) n++;
    }
    return n;
  }

  setAircraftStops(planeId: number, stops: number[]): boolean {
    const plane = this.aircraft.get(planeId);
    if (!plane || stops.length === 0) return false;
    plane.stops = stops;
    plane.currentStop = 0;
    return true;
  }

  /** BFS over water tiles from ship position to dock of target station. */
  private routeShip(ship: Ship): boolean {
    const map = this.map;
    const target = ship.stops[ship.currentStop]!;
    const from = ship.path[ship.pathIdx] ?? ship.path[0]!;
    const prev = new Map<number, number>();
    const queue = [from];
    prev.set(from, -1);

    const passable = (t: number): boolean =>
      map.getTileType(t) === TileType.Water || stationTypeAt(map, t) === STATION_TYPE_DOCK || stationTypeAt(map, t) === STATION_TYPE_BUOY;

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (stationTypeAt(map, cur) === STATION_TYPE_DOCK && this.hooks.stationIdAt?.(cur) === target) {
        const path: number[] = [];
        let c = cur;
        while (c !== -1) {
          path.push(c);
          c = prev.get(c)!;
        }
        path.reverse();
        ship.path = path;
        ship.pathIdx = 0;
        ship.progress = 0;
        ship.state = VState.Moving;
        return true;
      }
      const x = map.tileX(cur);
      const y = map.tileY(cur);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.isValidXY(nx, ny)) continue;
        const nt = map.tileXY(nx, ny);
        if (prev.has(nt) || !passable(nt)) continue;
        prev.set(nt, cur);
        queue.push(nt);
      }
    }
    return false;
  }

  private static readonly LOAD_CYCLE = 40;

  tick(): void {
    const tick = this.hooks.currentTick?.() ?? 0;
    const newDay = this.breakdownsEnabled && this.bdTick % DAY_TICKS === 0;

    for (const ship of this.ships.values()) {
      if (ship.stopped) continue; // UI-I5 cont: VS_STOPPED halts the ship
      if (this.timetablesEnabled) ship.currentOrderTime++;
      if (ship.state === VState.Moving) {
        // P4f: a broken ship holds until its breakdown delay expires.
        if (this.breakdownsEnabled && ship.breakdown && this.stepBreakdown(ship.breakdown, ship.curSpeed, newDay)) {
          ship.curSpeed = 0;
          ship.subspeed = 0;
          ship.breakdownFlag = true;
          continue;
        }
        ship.breakdownFlag = false;
        this.moveShip(ship);
        // Arrival: a travel leg just finished (Moving → AtStop this tick).
        if (this.timetablesEnabled && (ship.state as VState) === VState.AtStop) ttUpdate(ship, true, tick);
      } else if (ship.state === VState.AtStop && ship.stops.length > 0) {
        ship.loadCycle++;
        if (ship.loadCycle >= WaterAirManager.LOAD_CYCLE) {
          ship.loadCycle = 0;
          this.shipLoadUnload(ship, tick);
        }
      }
    }

    for (const plane of this.aircraft.values()) {
      this.tickAircraft(plane, tick, newDay);
    }
    if (this.breakdownsEnabled) this.bdTick++;
  }

  private moveShip(ship: Ship): void {
    const spd = ship.subspeed + 256;
    ship.subspeed = spd & 0xff;
    ship.curSpeed = Math.min(ship.curSpeed + (spd >> 8), ship.spec.maxSpeed);
    let advance = Math.trunc((ship.curSpeed * 3) / 4) + ship.progress;
    const TILE_COST = 192 * 16;
    while (advance >= TILE_COST) {
      advance -= TILE_COST;
      ship.pathIdx++;
      if (ship.pathIdx >= ship.path.length - 1) {
        ship.state = VState.AtStop;
        ship.curSpeed = 0;
        ship.progress = 0;
        ship.loadCycle = 0;
        return;
      }
    }
    ship.progress = advance;
  }

  private shipLoadUnload(ship: Ship, tick: number): void {
    const stationId = ship.stops[ship.currentStop]!;
    if (ship.cargoAmount > 0 && ship.cargoSource !== stationId) {
      const income = this.hooks.deliver?.(ship.cargoType, ship.cargoAmount, ship.cargoSource, stationId, ship.cargoLoadTick, tick) ?? 0;
      this.hooks.onIncome?.(income);
      ship.cargoAmount = 0;
      return;
    }
    if (ship.cargoAmount < ship.spec.capacity) {
      const res = this.hooks.takeCargo?.(stationId, ship.cargoType, ship.spec.capacity - ship.cargoAmount, tick);
      if (res && res.amount > 0) {
        if (ship.cargoAmount === 0) ship.cargoLoadTick = res.enqueueTick;
        ship.cargoAmount += res.amount;
        ship.cargoSource = stationId;
        return;
      }
    }
    // Depart — hold at the stop until the timetabled wait elapses.
    if (this.timetablesEnabled) {
      if (ship.currentOrderTime < ttWaitRemaining(ship)) return;
      ttUpdate(ship, false, tick);
    }
    ship.currentStop = (ship.currentStop + 1) % ship.stops.length;
    this.routeShip(ship);
  }

  /** V6a: reserve the shared runway block for `plane` at `station` (idempotent). */
  private acquireRunway(plane: Aircraft, station: number): boolean {
    if (plane.ftaHeld === BLOCK_AIRPORT_BUSY) return true; // already holding it
    const blocks = this.blocksFor(station);
    if (!blocks.isFree(BLOCK_AIRPORT_BUSY)) return false; // another plane holds it
    blocks.reserve(BLOCK_AIRPORT_BUSY);
    plane.ftaHeld = BLOCK_AIRPORT_BUSY;
    return true;
  }

  /** V6a: release the shared runway block held by `plane` at `station`. */
  private releaseRunway(plane: Aircraft, station: number): void {
    if (plane.ftaHeld !== BLOCK_NONE) {
      this.blocksFor(station).release(plane.ftaHeld);
      plane.ftaHeld = BLOCK_NONE;
    }
  }

  /** Release the runway via whichever lock model is active (FTA block or map). */
  private releaseRunwayEither(plane: Aircraft, station: number): void {
    if (this.airportFtaEnabled) this.releaseRunway(plane, station);
    else this.runwayBusy.delete(station);
  }

  /**
   * S3 (spec 57 §2): taxi one node toward a TAKEOFF node. Returns true once the
   * plane has arrived and may begin its roll; false while it is still moving or
   * waiting on a contended block.
   */
  private ftaTaxiToTakeoff(plane: Aircraft): boolean {
    const fta = ftaFor(this.airportType.get(plane.atStation) ?? 0);
    const blocks = this.blocksFor(plane.atStation);
    plane.ftaHeading = AHeading.TAKEOFF;
    const cursor = { pos: plane.ftaPos, heading: plane.ftaHeading, held: plane.ftaHeld };
    const r = airportMove(fta, cursor, blocks);
    plane.ftaPos = cursor.pos;
    plane.ftaHeld = cursor.held;
    if (r.kind === 'blocked') {
      plane.ftaWaited++;
      return false;
    }
    plane.ftaWaited = 0;
    // `arrived` at a TAKEOFF node, or a graph with nowhere further to go, means
    // the roll can start. A `moved` plane keeps taxiing next tick.
    return r.kind === 'arrived' || r.kind === 'stuck';
  }

  /**
   * S3: a plane that has just landed enters the destination graph and claims a
   * terminal. With every terminal occupied it holds its node and retries, which
   * is upstream's queueing (aircraft_cmd.cpp:2020-2080).
   */
  private ftaEnterAirport(plane: Aircraft): void {
    const fta = ftaFor(this.airportType.get(plane.atStation) ?? 0);
    const blocks = this.blocksFor(plane.atStation);
    const heading = findFreeTerminal(fta, blocks) ?? findFreeHelipad(fta, blocks);
    plane.ftaHeading = heading ?? AHeading.TERM1;
    plane.ftaPos = 0;
    plane.ftaWaited = 0;
  }

  /**
   * S3: taxi from the runway toward the claimed terminal. Called while parked so
   * a just-landed plane crosses the graph over several ticks; returns true once
   * it is at its terminal.
   */
  private ftaTaxiToTerminal(plane: Aircraft): boolean {
    if (isTerminalHeading(plane.ftaHeading) === false) return true;
    const fta = ftaFor(this.airportType.get(plane.atStation) ?? 0);
    const blocks = this.blocksFor(plane.atStation);
    const cursor = { pos: plane.ftaPos, heading: plane.ftaHeading, held: plane.ftaHeld };
    const r = airportMove(fta, cursor, blocks);
    plane.ftaPos = cursor.pos;
    plane.ftaHeld = cursor.held;
    if (r.kind === 'blocked') {
      plane.ftaWaited++;
      return false;
    }
    plane.ftaWaited = 0;
    return r.kind === 'arrived' || r.kind === 'stuck';
  }

  private tickAircraft(plane: Aircraft, tick: number, newDay: boolean): void {
    // P4g: a crashed plane runs its rubble timer, then is removed.
    if (plane.crashed) {
      if (this.handleCrashedAircraft(plane)) this.aircraft.delete(plane.id);
      return;
    }
    if (plane.stopped) return; // UI-I5 cont: VS_STOPPED holds the aircraft
    if (this.timetablesEnabled) plane.currentOrderTime++;
    switch (plane.state) {
      case VState.AtStop: {
        // S3 (spec 57): finish taxiing to the claimed terminal before loading —
        // a plane still crossing the apron is not at its gate yet.
        if (this.airportFtaEnabled && !this.ftaTaxiToTerminal(plane)) return;
        if (plane.stops.length === 0) return;
        plane.loadCycle++;
        if (plane.loadCycle < WaterAirManager.LOAD_CYCLE) return;
        plane.loadCycle = 0;
        this.planeLoadUnload(plane, tick);
        return;
      }
      case VState.TakingOff: {
        // S3 (spec 57): under the FTA flag the plane first taxis to the runway
        // through the graph — one node per tick, waiting where a block is held
        // by another plane. Only once it reaches a TAKEOFF node does the 60-tick
        // roll begin. This is what replaces "acquire one lock and go".
        if (this.airportFtaEnabled && !this.ftaTaxiToTakeoff(plane)) return;
        if (this.airportFtaEnabled) {
          if (!this.acquireRunway(plane, plane.atStation)) return; // runway busy → wait
        } else {
          const holder = this.runwayBusy.get(plane.atStation);
          if (holder !== undefined && holder !== plane.id) return; // wait
          this.runwayBusy.set(plane.atStation, plane.id);
        }
        plane.cruiseProgress++;
        if (plane.cruiseProgress >= 60) {
          if (this.airportFtaEnabled) this.releaseRunway(plane, plane.atStation);
          else this.runwayBusy.delete(plane.atStation);
          plane.state = VState.Cruising;
          const a = this.hooks.stationSign?.(plane.atStation);
          const b = this.hooks.stationSign?.(plane.destStation);
          const dist =
            a !== undefined && b !== undefined
              ? Math.abs(this.map.tileX(a) - this.map.tileX(b)) + Math.abs(this.map.tileY(a) - this.map.tileY(b))
              : 64;
          plane.cruiseLength = Math.max(1, dist * 16);
          plane.cruiseProgress = 0;
        }
        return;
      }
      case VState.Cruising: {
        // K5: aircraft never stop for a breakdown (vehicle.cpp:1330) — the flag
        // only caps their speed (SPEED_LIMIT_BROKEN) until it clears on landing.
        if (this.breakdownsEnabled && plane.breakdown) {
          if (newDay) checkVehicleBreakdown(plane.breakdown, this.breakdownRng(), plane.spec.maxSpeedUnits, false);
          plane.breakdownFlag = handleAircraftBreakdown(plane.breakdown);
        }
        // speed: maxSpeedUnits × ~1 progress/tick scale, capped while broken.
        const speedUnits = plane.breakdownFlag
          ? Math.min(plane.spec.maxSpeedUnits, SPEED_LIMIT_BROKEN)
          : plane.spec.maxSpeedUnits;
        plane.cruiseProgress += Math.max(1, speedUnits >> 3);
        if (plane.cruiseProgress >= plane.cruiseLength) {
          plane.state = VState.Landing;
          plane.cruiseProgress = 0;
        }
        return;
      }
      case VState.Landing: {
        // V6a: acquire the shared runway (AIRPORT_BUSY block) under the FTA flag,
        // else the runwayBusy single-holder lock; a busy runway keeps circling.
        if (this.airportFtaEnabled) {
          if (!this.acquireRunway(plane, plane.destStation)) return; // circle
        } else {
          const holder = this.runwayBusy.get(plane.destStation);
          if (holder !== undefined && holder !== plane.id) return; // circle
          this.runwayBusy.set(plane.destStation, plane.id);
        }
        plane.cruiseProgress++;
        if (plane.cruiseProgress >= 60) {
          // B7: terminal-capacity gate (opt-in). If every terminal is taken, keep
          // circling — free the runway so departures/other arrivals can proceed.
          if (this.airportFsmDepthEnabled) {
            const cap = airportCapacity(this.airportType.get(plane.destStation) ?? 0);
            const parked = [...this.aircraft.values()].filter(
              (p) => p.id !== plane.id && p.atStation === plane.destStation && p.state === VState.AtStop,
            ).length;
            if (parked >= cap) {
              this.releaseRunwayEither(plane, plane.destStation);
              plane.cruiseProgress = 40; // partial circle, retry shortly
              return;
            }
          }
          this.releaseRunwayEither(plane, plane.destStation);
          plane.atStation = plane.destStation;
          // S3: entering the destination graph — the plane taxis from the
          // runway to a free terminal over the following ticks.
          if (this.airportFtaEnabled) this.ftaEnterAirport(plane);
          // P4g: MaybeCrashAirplane is rolled on the landing (aircraft_cmd.cpp:1017).
          if (this.crashesEnabled) {
            this.maybeCrashAircraft(plane);
            if (plane.crashed) return;
          }
          plane.state = VState.AtStop;
          plane.loadCycle = 0;
          plane.cruiseProgress = 0;
          // K5: "stop smoking when landed" (aircraft_cmd.cpp:1265-1271) clears the
          // broken flag directly on arrival — aircraft never use the delay countdown.
          if (plane.breakdown) clearAircraftBreakdown(plane.breakdown);
          plane.breakdownFlag = false;
          // Arrival: the travel (flight) leg just finished.
          if (this.timetablesEnabled) ttUpdate(plane, true, tick);
        }
        return;
      }
      default:
        return;
    }
  }

  private planeLoadUnload(plane: Aircraft, tick: number): void {
    const stationId = plane.stops[plane.currentStop]!;
    if (plane.atStation !== stationId) {
      // Depart toward the ordered stop
      plane.destStation = stationId;
      plane.state = VState.TakingOff;
      plane.cruiseProgress = 0;
      return;
    }

    // Unload
    if (plane.paxAboard > 0 && plane.cargoSource !== stationId) {
      const income = this.hooks.deliver?.('passengers', plane.paxAboard, plane.cargoSource, stationId, plane.cargoLoadTick, tick) ?? 0;
      const mailIncome = plane.mailAboard > 0
        ? this.hooks.deliver?.('mail', plane.mailAboard, plane.cargoSource, stationId, plane.cargoLoadTick, tick) ?? 0
        : 0;
      this.hooks.onIncome?.(income + mailIncome);
      plane.paxAboard = 0;
      plane.mailAboard = 0;
      return;
    }

    // Load
    if (plane.paxAboard < plane.spec.passengerCapacity) {
      const res = this.hooks.takeCargo?.(stationId, 'passengers', plane.spec.passengerCapacity - plane.paxAboard, tick);
      if (res && res.amount > 0) {
        if (plane.paxAboard === 0) plane.cargoLoadTick = res.enqueueTick;
        plane.paxAboard += res.amount;
        plane.cargoSource = stationId;
        const mail = this.hooks.takeCargo?.(stationId, 'mail', plane.spec.mailCapacity - plane.mailAboard, tick);
        if (mail && mail.amount > 0) plane.mailAboard += mail.amount;
        return;
      }
    }

    // Next stop — hold at the gate until the timetabled wait elapses.
    if (this.timetablesEnabled) {
      if (plane.currentOrderTime < ttWaitRemaining(plane)) return;
      ttUpdate(plane, false, tick);
    }
    plane.currentStop = (plane.currentStop + 1) % plane.stops.length;
    const next = plane.stops[plane.currentStop]!;
    if (next !== plane.atStation) {
      plane.destStation = next;
      plane.state = VState.TakingOff;
      plane.cruiseProgress = 0;
    }
  }
}
