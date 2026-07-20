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
import { StationManager } from './station';
import {
  SHIP_ENGINES, AIRCRAFT_ENGINES, ShipSpec, AircraftSpec,
  shipBuyCost, aircraftBuyCost, PR_BUILD_STATION_DOCK, PR_BUILD_STATION_AIRPORT,
} from './data/water_air_engines';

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

export class Ship {
  readonly id: number;
  spec: ShipSpec;
  state = VState.AtStop;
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

  constructor(spec: AircraftSpec, station: number) {
    this.id = nextPlaneId++;
    this.spec = spec;
    this.atStation = station;
  }
}

export interface WAHooks {
  stationIdAt?: (tile: number) => number | undefined;
  takeCargo?: (stationId: number, type: string, maxAmount: number, tick: number) => { amount: number; enqueueTick: number };
  deliver?: (cargoType: string, amount: number, src: number, dst: number, loadTick: number, tick: number) => number;
  onIncome?: (income: number) => void;
  currentTick?: () => number;
  stationSign?: (stationId: number) => number | undefined;
}

export class WaterAirManager {
  ships = new Map<number, Ship>();
  aircraft = new Map<number, Aircraft>();
  /** Runway occupancy per airport station id (single-runway exclusion). */
  private runwayBusy = new Map<number, number>();
  hooks: WAHooks = {};

  constructor(
    private map: GameMap,
    private prices: Prices,
    private stations: StationManager,
  ) {}

  // --- Build ---------------------------------------------------------------

  /** Dock on a coast tile (water, shore slope). Cost PR_BUILD_STATION_DOCK. */
  buildDock(t: number): { ok: boolean; cost: number; stationId?: number } {
    const map = this.map;
    if (map.getTileType(t) !== TileType.Water) return { ok: false, cost: 0 };
    const st = this.stations.register([t]);
    makeDockTile(map, t, st.id);
    return { ok: true, cost: this.prices.computeBase(PR_BUILD_STATION_DOCK), stationId: st.id };
  }

  /** Small airport: 4x3 flat clear area. Cost per tile PR_BUILD_STATION_AIRPORT. */
  buildAirport(x: number, y: number): { ok: boolean; cost: number; stationId?: number } {
    const map = this.map;
    const tiles: number[] = [];
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        if (!map.isValidXY(x + dx, y + dy)) return { ok: false, cost: 0 };
        const t = map.tileXY(x + dx, y + dy);
        if (map.getTileType(t) !== TileType.Clear || map.tileSlope(t).slope !== Slope.Flat) {
          return { ok: false, cost: 0 };
        }
        tiles.push(t);
      }
    }
    const st = this.stations.register(tiles);
    tiles.forEach((t, i) => makeAirportTile(map, t, st.id, i));
    return { ok: true, cost: tiles.length * this.prices.computeBase(PR_BUILD_STATION_AIRPORT), stationId: st.id };
  }

  // --- Vehicles ------------------------------------------------------------

  buyShip(dockStation: number, engineId: number): { ok: boolean; cost: number; shipId?: number } {
    const spec = SHIP_ENGINES.find((s) => s.id === engineId);
    const st = this.stations.stations.get(dockStation);
    if (!spec || !st) return { ok: false, cost: 0 };
    const ship = new Ship(spec, st.signTile);
    this.ships.set(ship.id, ship);
    return { ok: true, cost: shipBuyCost(spec, (b) => this.prices.computeBase(b)), shipId: ship.id };
  }

  buyAircraft(airportStation: number, engineId: number): { ok: boolean; cost: number; planeId?: number } {
    const spec = AIRCRAFT_ENGINES.find((s) => s.id === engineId);
    const st = this.stations.stations.get(airportStation);
    if (!spec || !st) return { ok: false, cost: 0 };
    const plane = new Aircraft(spec, airportStation);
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

    for (const ship of this.ships.values()) {
      if (ship.state === VState.Moving) {
        this.moveShip(ship);
      } else if (ship.state === VState.AtStop && ship.stops.length > 0) {
        ship.loadCycle++;
        if (ship.loadCycle >= WaterAirManager.LOAD_CYCLE) {
          ship.loadCycle = 0;
          this.shipLoadUnload(ship, tick);
        }
      }
    }

    for (const plane of this.aircraft.values()) {
      this.tickAircraft(plane, tick);
    }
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
      const income = this.hooks.deliver?.(ship.spec.cargo, ship.cargoAmount, ship.cargoSource, stationId, ship.cargoLoadTick, tick) ?? 0;
      this.hooks.onIncome?.(income);
      ship.cargoAmount = 0;
      return;
    }
    if (ship.cargoAmount < ship.spec.capacity) {
      const res = this.hooks.takeCargo?.(stationId, ship.spec.cargo, ship.spec.capacity - ship.cargoAmount, tick);
      if (res && res.amount > 0) {
        if (ship.cargoAmount === 0) ship.cargoLoadTick = res.enqueueTick;
        ship.cargoAmount += res.amount;
        ship.cargoSource = stationId;
        return;
      }
    }
    ship.currentStop = (ship.currentStop + 1) % ship.stops.length;
    this.routeShip(ship);
  }

  private tickAircraft(plane: Aircraft, tick: number): void {
    switch (plane.state) {
      case VState.AtStop: {
        if (plane.stops.length === 0) return;
        plane.loadCycle++;
        if (plane.loadCycle < WaterAirManager.LOAD_CYCLE) return;
        plane.loadCycle = 0;
        this.planeLoadUnload(plane, tick);
        return;
      }
      case VState.TakingOff: {
        // Runway exclusive for 60 ticks
        const holder = this.runwayBusy.get(plane.atStation);
        if (holder !== undefined && holder !== plane.id) return; // wait
        this.runwayBusy.set(plane.atStation, plane.id);
        plane.cruiseProgress++;
        if (plane.cruiseProgress >= 60) {
          this.runwayBusy.delete(plane.atStation);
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
        // speed: maxSpeedUnits × ~1 progress/tick scale
        plane.cruiseProgress += Math.max(1, plane.spec.maxSpeedUnits >> 3);
        if (plane.cruiseProgress >= plane.cruiseLength) {
          plane.state = VState.Landing;
          plane.cruiseProgress = 0;
        }
        return;
      }
      case VState.Landing: {
        const holder = this.runwayBusy.get(plane.destStation);
        if (holder !== undefined && holder !== plane.id) return; // circle
        this.runwayBusy.set(plane.destStation, plane.id);
        plane.cruiseProgress++;
        if (plane.cruiseProgress >= 60) {
          this.runwayBusy.delete(plane.destStation);
          plane.atStation = plane.destStation;
          plane.state = VState.AtStop;
          plane.loadCycle = 0;
          plane.cruiseProgress = 0;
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

    // Next stop
    plane.currentStop = (plane.currentStop + 1) % plane.stops.length;
    const next = plane.stops[plane.currentStop]!;
    if (next !== plane.atStation) {
      plane.destStation = next;
      plane.state = VState.TakingOff;
      plane.cruiseProgress = 0;
    }
  }
}
