/**
 * Stations — build, catchment, cargo waiting, ratings.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/station_map.h:717-748 (tile encoding)
 *   src/station_cmd.cpp:3969-4110 (UpdateStationRating — exact port)
 *   src/station_base.h:23-24 (INITIAL_STATION_RATING 175, MAX 255)
 *   src/station_type.h:117 (CA_TRAIN 4)
 *   src/timer/timer_game_tick.h:78 (STATION_RATING_TICKS 185)
 *   src/table/pricebase.h:20-21 (station price bases 200/180)
 * Spec: docs/spec/08-stations-cargo.md
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { clearTileClearCost } from './clear';
import { RailType, RailTileType, getRailTileType } from './rail';
import { makeRoadWaypoint } from './road';
import type { Randomizer } from './random';
import { cargoesForClimate, type Landscape } from './data/cargo';

export const INITIAL_STATION_RATING = 175;
export const MAX_STATION_RATING = 255;
export const STATION_RATING_TICKS = 185;
// Per-station-type catchment radii (station_cmd.cpp / station_type.h CA_*).
export const CA_TRAIN = 4;
export const CA_BUS = 3;
export const CA_TRUCK = 3;
export const CA_DOCK = 5;
export const CA_AIR = 5; // per-spec catchment simplified to a single value (V6b subset)

/** V6b: catchment radius for a station-tile type (STATION_TYPE_* numeric ids). */
export function catchmentRadiusForType(stationType: number): number {
  switch (stationType) {
    case 1: return CA_AIR; // STATION_TYPE_AIRPORT
    case 3: return CA_TRUCK; // STATION_TYPE_TRUCK
    case 4: return CA_BUS; // STATION_TYPE_BUS
    case 5: return CA_DOCK; // STATION_TYPE_DOCK
    default: return CA_TRAIN; // rail / default
  }
}

/** A re-queued transferred cargo batch (P6c) — keeps its original provenance. */
export interface TransferPacket {
  amount: number;
  /** Original source station id (for full-route distance at final delivery). */
  source: number;
  /** Feeder share credited so far across transfer legs. */
  feederShare: number;
  /** Original load tick (transit aging start for the whole journey). */
  loadTick: number;
}

export interface GoodsEntry {
  waiting: number;
  rating: number;
  /** 255-saturating counters (upstream byte_inc_sat semantics). */
  timeSincePickup: number;
  lastSpeed: number;
  lastAge: number;
  maxWaitingCargo: number;
  hasRating: boolean;
  /** Tick when the oldest waiting batch arrived (transit aging start). */
  enqueueTick: number;
  /** Transferred cargo waiting for onward carriage (P6c). Empty in normal play. */
  transferQueue: TransferPacket[];
}

export class Station {
  readonly id: number;
  /** North-most platform tile = station sign. */
  signTile: number;
  platformTiles: number[] = [];
  /** V6b: per-type catchment radius (CA_TRAIN default; set per station type). */
  catchmentRadius = CA_TRAIN;
  goods = new Map<string, GoodsEntry>();
  ratingCounter = 0;
  /** Custom name (CmdRenameStation, station_cmd.cpp:4468). '' = auto-generated. */
  name = '';
  /**
   * K1: CmdOpenCloseAirport (station_cmd.cpp:2836-2851) toggle. Only meaningful
   * for stations with an airport (WaterAirManager.airportType); a closed airport
   * refuses new aircraft orders but doesn't affect other facilities.
   */
  airportClosed = false;

  /**
   * N1 (spec 79): a station carries its *climate's* cargoes, not every cargo
   * the table declares.
   *
   * Before the non-temperate rosters existed these were the same set, so this
   * read `Object.keys(CARGO_SPECS)`. With 30 cargoes declared they are not: a
   * temperate station would gain 19 goods entries it can never receive, which
   * both wastes the map and — because the entries are hashed — changes every
   * replay. The climate roster is the correct set and restores the original
   * eleven on a temperate map.
   */
  constructor(id: number, signTile: number, climate: Landscape = 'temperate') {
    this.id = id;
    this.signTile = signTile;
    for (const key of cargoesForClimate(climate)) {
      this.goods.set(key, {
        waiting: 0,
        rating: INITIAL_STATION_RATING,
        timeSincePickup: 0,
        lastSpeed: 0,
        lastAge: 255,
        maxWaitingCargo: 0,
        hasRating: false,
        enqueueTick: 0,
        transferQueue: [],
      });
    }
  }
}

/** StationType — station_map.h m6 bits 3..6 (Rail = 0). */
export enum StationType {
  Rail = 0,
  RailWaypoint = 1, // B4: orderable rail marker (FACIL_WAYPOINT)
  Buoy = 2, // B4: orderable water marker
}

export function isStationTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Station;
}

/** _settings_game.station.station_spread default. */
export const STATION_SPREAD = 12;

/** All tiles must fit within a STATION_SPREAD × STATION_SPREAD bounding box. */
export function withinSpread(map: GameMap, tiles: number[]): boolean {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const t of tiles) {
    const x = map.tileX(t);
    const y = map.tileY(t);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return maxX - minX + 1 <= STATION_SPREAD && maxY - minY + 1 <= STATION_SPREAD;
}

/** Rail waypoint tile (B4) — a 1-tile orderable marker on rail. */
export function makeRailWaypoint(map: GameMap, t: number, wid: number, axis: number, owner = 1): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = wid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = axis & 1;
  map.m6[t] = StationType.RailWaypoint << 3;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/** Water buoy tile (B4) — an orderable water marker. */
export function makeBuoy(map: GameMap, t: number, wid: number, owner = 0): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = wid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 0;
  map.m6[t] = StationType.Buoy << 3;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

export function getStationType(map: GameMap, t: number): StationType {
  return ((map.m6[t]! >> 3) & 0xf) as StationType;
}

export function isRailWaypoint(map: GameMap, t: number): boolean {
  return isStationTile(map, t) && getStationType(map, t) === StationType.RailWaypoint;
}

export function isBuoy(map: GameMap, t: number): boolean {
  return isStationTile(map, t) && getStationType(map, t) === StationType.Buoy;
}

export function getStationId(map: GameMap, t: number): number {
  return map.m2[t]!;
}

export function getStationAxis(map: GameMap, t: number): number {
  return map.m5[t]! & 1;
}

/** MakeRailStation — station_map.h:743-748. */
export function makeRailStation(map: GameMap, t: number, sid: number, axis: number, rt: RailType, owner = 1): void {
  map.setTileType(t, TileType.Station);
  map.m1[t] = owner;
  map.m2[t] = sid;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = axis; // section 0 + axis
  map.m6[t] = StationType.Rail << 3;
  map.m7[t] = 0;
  map.m8[t] = rt;
}

export interface StationResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
  stationId?: number | undefined;
}

export interface Waypoint {
  id: number;
  tile: number;
  kind: 'rail' | 'buoy' | 'road';
  /** Custom name (CmdRenameWaypoint, waypoint_cmd.cpp:588). '' = auto-generated. */
  name: string;
}

/** MAX_LENGTH_STATION_NAME_CHARS / MAX_LENGTH_STATION_NAME_CHARS — both
 *  station_type.h:124, waypoint reuses the station cap (waypoint_cmd.cpp:571). */
export const MAX_LENGTH_STATION_NAME_CHARS = 32;

export type RenameResult = { ok: true } | { ok: false; error: 'too-long' | 'not-unique' };

/** Shared body for CmdRenameStation / CmdRenameWaypoint: empty text resets to
 *  the auto-generated name; otherwise cap length and require uniqueness within
 *  the same pool (station_cmd.cpp:4449-4493, waypoint_cmd.cpp:560-610). */
function renameNamed<T extends { id: number; name: string }>(
  entities: Map<number, T>, id: number, text: string,
): RenameResult {
  const e = entities.get(id);
  if (!e) return { ok: false, error: 'not-unique' };
  if (text === '') { e.name = ''; return { ok: true }; }
  if ([...text].length >= MAX_LENGTH_STATION_NAME_CHARS) return { ok: false, error: 'too-long' };
  for (const other of entities.values()) {
    if (other.id !== id && other.name !== '' && other.name === text) {
      return { ok: false, error: 'not-unique' };
    }
  }
  e.name = text;
  return { ok: true };
}

export class StationManager {
  stations = new Map<number, Station>();
  /** B4: orderable rail waypoints + water buoys (shared id pool with stations). */
  waypoints = new Map<number, Waypoint>();
  private nextId = 1;
  /**
   * V6b: use each station's per-type catchment radius instead of the flat
   * CA_TRAIN. Opt-in — off by default so the (hashed) industry-cargo path stays
   * byte-identical; when on, docks reach 5 tiles, bus/truck 3, etc.
   */
  perTypeCatchmentEnabled = false;
  enablePerTypeCatchment(): void { this.perTypeCatchmentEnabled = true; }

  /**
   * N1 (spec 79): the climate whose cargo roster new stations carry. Temperate
   * unless the game sets it, which reproduces every pre-N1 station exactly.
   */
  climate: Landscape = 'temperate';

  constructor(
    private map: GameMap,
    private prices: Prices,
    private rng: Randomizer,
  ) {}

  /**
   * CmdBuildRailStation (P6 subset): flat land, numPlatforms × length,
   * axis 0 = along X. Cost: per tile PR_BUILD_STATION_RAIL(200) +
   * PR_BUILD_STATION_RAIL_LENGTH(180) + clear.
   */
  build(
    x0: number,
    y0: number,
    axis: number,
    numPlatforms: number,
    length: number,
    rt: RailType,
    execute: boolean,
  ): StationResult {
    const map = this.map;
    let cost = 0;
    const tiles: number[] = [];

    for (let p = 0; p < numPlatforms; p++) {
      for (let l = 0; l < length; l++) {
        const x = axis === 0 ? x0 + l : x0 + p;
        const y = axis === 0 ? y0 + p : y0 + l;
        if (!map.isValidXY(x, y)) return { ok: false, cost: 0, error: 'out of map' };
        const t = map.tileXY(x, y);
        const { slope } = map.tileSlope(t);
        if (slope !== Slope.Flat) return { ok: false, cost: 0, error: 'flat land required' };
        const type = map.getTileType(t);
        if (type === TileType.Clear) {
          cost += clearTileClearCost(map, t, this.prices);
        } else if (type === TileType.Trees) {
          cost += this.prices.get('clearTrees');
        } else {
          return { ok: false, cost: 0, error: 'tile occupied' };
        }
        cost += this.prices.computeBase(200) + this.prices.computeBase(180);
        tiles.push(t);
      }
    }

    // B4: auto-join an adjacent same-owner rail station; enforce the spread limit
    // on the combined footprint.
    const owner = 1;
    const existing = this.findAdjacentRailStation(tiles, owner);
    const combined = existing ? [...existing.platformTiles, ...tiles] : tiles;
    if (!withinSpread(map, combined)) {
      return { ok: false, cost: 0, error: 'Station too spread out' };
    }

    if (!execute) return { ok: true, cost, stationId: existing?.id };

    if (existing) {
      existing.platformTiles.push(...tiles);
      for (const t of tiles) makeRailStation(map, t, existing.id, axis, rt);
      return { ok: true, cost, stationId: existing.id };
    }

    const sid = this.nextId++;
    const station = new Station(sid, tiles[0]!, this.climate);
    station.platformTiles = tiles;
    this.stations.set(sid, station);
    for (const t of tiles) {
      makeRailStation(map, t, sid, axis, rt);
    }
    return { ok: true, cost, stationId: sid };
  }

  /** An existing rail station of `owner` orthogonally adjacent to any new tile. */
  private findAdjacentRailStation(tiles: number[], owner: number): Station | undefined {
    const map = this.map;
    const set = new Set(tiles);
    for (const t of tiles) {
      const x = map.tileX(t);
      const y = map.tileY(t);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.isValidXY(nx, ny)) continue;
        const nt = map.tileXY(nx, ny);
        if (set.has(nt) || !isStationTile(map, nt)) continue;
        if (map.m1[nt] !== owner) continue;
        if (((map.m6[nt]! >> 3) & 0xf) !== StationType.Rail) continue;
        const st = this.stations.get(getStationId(map, nt));
        if (st) return st;
      }
    }
    return undefined;
  }

  /** Build an orderable rail waypoint on a rail tile (B4). */
  buildRailWaypoint(tile: number, axis: number, execute: boolean): StationResult {
    if (
      this.map.getTileType(tile) !== TileType.Railway ||
      getRailTileType(this.map, tile) === RailTileType.Depot
    ) {
      return { ok: false, cost: 0, error: 'Waypoint must be built on plain rail' };
    }
    const cost = this.prices.computeBase(200);
    if (!execute) return { ok: true, cost };
    const id = this.nextId++;
    makeRailWaypoint(this.map, tile, id, axis);
    this.waypoints.set(id, { id, tile, kind: 'rail', name: '' });
    return { ok: true, cost, stationId: id };
  }

  /**
   * `CmdBuildRoadWaypoint` (waypoint_cmd.cpp:342) — R5, spec 103 §1.
   *
   * A road waypoint is **a drive-through road stop that is a waypoint rather
   * than a station**, which is why it shares almost no body with the rail
   * version next to it: rail consumes existing track and writes
   * `MakeRailWaypoint`, road writes `MakeDriveThroughRoadStop` with
   * `StationType::RoadWaypoint` and lays its own road if the tile has none.
   *
   * One tile and unjoined, matching `buildRailWaypoint` above — the multi-tile
   * span, the join-to-adjacent search and the NewGRF road-stop spec are the
   * same deferrals that version already carries.
   */
  buildRoadWaypoint(tile: number, axis: number, execute: boolean): StationResult {
    const type = this.map.getTileType(tile);
    // A drive-through stop can occupy plain road or bare land (it lays its own
    // road, as CmdBuildRoadStop does). Rebuilding over an existing road
    // waypoint replaces it, as upstream's RemoveRoadWaypointStop path does.
    const existing = this.roadWaypointAt(tile);
    if (type !== TileType.Road && type !== TileType.Clear && existing === null) {
      return { ok: false, cost: 0, error: 'Road waypoint needs road or clear land' };
    }
    const cost = this.prices.computeBase(200);
    if (!execute) return { ok: true, cost };
    if (existing !== null) this.waypoints.delete(existing);
    const id = this.nextId++;
    makeRoadWaypoint(this.map, tile, id, axis);
    this.waypoints.set(id, { id, tile, kind: 'road', name: '' });
    return { ok: true, cost, stationId: id };
  }

  /** The road waypoint occupying `tile`, or null. */
  private roadWaypointAt(tile: number): number | null {
    for (const wp of this.waypoints.values()) {
      if (wp.kind === 'road' && wp.tile === tile) return wp.id;
    }
    return null;
  }

  /** Build an orderable water buoy on a water tile (B4). */
  buildBuoy(tile: number, execute: boolean): StationResult {
    if (this.map.getTileType(tile) !== TileType.Water) {
      return { ok: false, cost: 0, error: 'Buoys can only be built on water' };
    }
    const cost = this.prices.computeBase(200);
    if (!execute) return { ok: true, cost };
    const id = this.nextId++;
    makeBuoy(this.map, tile, id);
    this.waypoints.set(id, { id, tile, kind: 'buoy', name: '' });
    return { ok: true, cost, stationId: id };
  }

  /** CmdRenameStation (station_cmd.cpp:4449-4493). Uniqueness scoped to stations only. */
  renameStation(id: number, text: string): RenameResult {
    return renameNamed(this.stations, id, text);
  }

  /** CmdRenameWaypoint (waypoint_cmd.cpp:560-610). Uniqueness scoped to waypoints only
   *  (a separate pool from stations upstream too — IsUniqueWaypointName). */
  renameWaypoint(id: number, text: string): RenameResult {
    return renameNamed(this.waypoints, id, text);
  }

  stationAt(t: number): Station | undefined {
    if (!isStationTile(this.map, t)) return undefined;
    return this.stations.get(getStationId(this.map, t));
  }

  /** Register a station entity for externally-built tiles (bay stops etc.). */
  register(tiles: number[], catchmentRadius = CA_TRAIN): Station {
    const sid = this.nextId++;
    const st = new Station(sid, tiles[0]!, this.climate);
    st.platformTiles = tiles;
    st.catchmentRadius = catchmentRadius;
    this.stations.set(sid, st);
    return st;
  }

  /**
   * R5 (spec 103 §5): register a tile into an *adjacent* existing station when
   * there is one, instead of always making a new one.
   *
   * Upstream's `CmdBuildRoadStop` finds or creates the station once
   * (`BuildStationPart`, station_cmd.cpp:687) and then adds every tile of the
   * area to it, so two adjacent bay stops are one station with two stops. Ours
   * called `register([tile])` per stop, so they were two stations with two
   * names and two catchments — the gap was never the tile write, it was the
   * registration.
   *
   * Narrower than upstream in the ways we are narrower everywhere: adjacency
   * only (no `distant_join` setting, no station-spread rectangle), and no
   * reuse of recently-deleted stations. Both are the existing deferrals, not
   * new ones.
   */
  registerOrJoin(tile: number, catchmentRadius = CA_TRAIN): Station {
    const m = this.map;
    const x = m.tileX(tile);
    const y = m.tileY(tile);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (!m.isValidXY(nx, ny)) continue;
      const nt = m.tileXY(nx, ny);
      if (m.getTileType(nt) !== TileType.Station) continue;
      const st = this.stations.get(m.m2[nt] ?? -1);
      if (!st) continue;
      st.platformTiles = [...st.platformTiles, tile];
      // The catchment grows to the larger of the two: a bus stop joined to a
      // rail station is served by the rail station's radius, as upstream's
      // per-station `GetCatchmentRadius` returns the facility maximum.
      st.catchmentRadius = Math.max(st.catchmentRadius, catchmentRadius);
      return st;
    }
    return this.register([tile], catchmentRadius);
  }

  /**
   * ModifyStationRatingAround (station_cmd.cpp): bump the goods rating of every
   * rated cargo at each of `owner`'s stations within `radius` Manhattan of `tile`
   * (P10b — town-authority advertise / buy-rights). Rating clamps to uint8.
   */
  modifyStationRatingAround(tile: number, _owner: number, amount: number, radius: number): void {
    const m = this.map;
    const tx = m.tileX(tile);
    const ty = m.tileY(tile);
    for (const st of this.stations.values()) {
      const d = Math.abs(m.tileX(st.signTile) - tx) + Math.abs(m.tileY(st.signTile) - ty);
      if (d > radius) continue;
      for (const ge of st.goods.values()) {
        if (!ge.hasRating) continue;
        ge.rating = Math.max(0, Math.min(255, ge.rating + amount));
      }
    }
  }

  /** Manhattan distance between station signs (payment distance). */
  distance(a: Station, b: Station): number {
    const m = this.map;
    return (
      Math.abs(m.tileX(a.signTile) - m.tileX(b.signTile)) +
      Math.abs(m.tileY(a.signTile) - m.tileY(b.signTile))
    );
  }

  /**
   * Tiles within the station's catchment radius of any platform tile. V6b: uses
   * the per-type radius when `perTypeCatchmentEnabled`, else the flat CA_TRAIN
   * (so the default hashed cargo path is byte-identical).
   */
  catchmentContains(st: Station, tile: number): boolean {
    const m = this.map;
    const tx = m.tileX(tile);
    const ty = m.tileY(tile);
    const r = this.perTypeCatchmentEnabled ? st.catchmentRadius : CA_TRAIN;
    for (const pt of st.platformTiles) {
      if (Math.abs(m.tileX(pt) - tx) <= r && Math.abs(m.tileY(pt) - ty) <= r) {
        return true;
      }
    }
    return false;
  }

  /**
   * UpdateStationRating — station_cmd.cpp:3969-4110 exact port (default
   * path: no GRF callback, no cheat, no statue/town — those add later).
   * Runs per station every STATION_RATING_TICKS.
   */
  private updateRating(st: Station): void {
    for (const [key, ge] of st.goods) {
      void key;
      if (!ge.hasRating) {
        if (ge.rating < INITIAL_STATION_RATING) ge.rating++;
        continue;
      }

      ge.timeSincePickup = Math.min(ge.timeSincePickup + 1, 255);

      let rating = 0;
      let waiting = ge.waiting;
      const numDests = waiting > 0 ? 1 : 0; // manual distribution: Invalid dest only
      const waitingAvg = Math.trunc(waiting / (numDests + 1));

      // speed component
      const b = ge.lastSpeed - 85;
      if (b >= 0) rating += b >> 2;

      // wait time component
      const waittime = ge.timeSincePickup;
      if (waittime <= 21) rating += 25;
      if (waittime <= 12) rating += 25;
      if (waittime <= 6) rating += 45;
      if (waittime <= 3) rating += 35;

      rating -= 90;
      if (ge.maxWaitingCargo <= 1500) rating += 55;
      if (ge.maxWaitingCargo <= 1000) rating += 35;
      if (ge.maxWaitingCargo <= 600) rating += 10;
      if (ge.maxWaitingCargo <= 300) rating += 20;
      if (ge.maxWaitingCargo <= 100) rating += 10;

      const age = ge.lastAge;
      if (age < 3) rating += 10;
      if (age < 2) rating += 10;
      if (age < 1) rating += 13;

      const or_ = ge.rating;
      ge.rating = rating = Math.max(0, Math.min(255, or_ + Math.max(-2, Math.min(2, rating - or_))));

      if (rating <= 64 && waitingAvg >= 100) {
        let dec = this.rng.next() & 0x1f;
        if (waitingAvg < 200) dec &= 7;
        waiting -= (dec + 1) * numDests;
      }

      if (rating <= 127 && waiting !== 0) {
        const r = this.rng.next();
        if (rating <= (r & 0x7f)) {
          waiting = Math.max(waiting - (((r >>> 8) & 0x3) + 1) * numDests, 0);
        }
      }

      // Waiting cargo cap (station_cmd.cpp:4100-4110)
      const THRESHOLD = 1 << 12;
      const CUT = 1 << 6;
      const MAXW = 1 << 15;
      if (waiting > THRESHOLD) {
        waiting -= Math.trunc((waiting - THRESHOLD) / CUT);
        waiting = Math.min(waiting, MAXW);
      }

      ge.waiting = Math.max(0, waiting);
      ge.maxWaitingCargo = Math.max(ge.maxWaitingCargo, ge.waiting);
    }
  }

  /** Per-tick: staggered rating updates (STATION_RATING_TICKS cadence). */
  tick(tickCounter: number): void {
    for (const st of this.stations.values()) {
      st.ratingCounter++;
      if (st.ratingCounter >= STATION_RATING_TICKS) {
        st.ratingCounter = 0;
        this.updateRating(st);
      }
      void tickCounter;
    }
  }

  /** Add generated cargo to a station's waiting pool (share by rating). */
  addCargo(st: Station, cargo: string, amount: number, tick: number): void {
    const ge = st.goods.get(cargo);
    if (!ge) return;
    // Rating share: amount * (rating+1)/256 like upstream generation share
    const share = Math.trunc((amount * (ge.rating + 1)) / 256);
    if (share <= 0) return;
    if (ge.waiting === 0) ge.enqueueTick = tick;
    ge.waiting += share;
    ge.maxWaitingCargo = Math.max(ge.maxWaitingCargo, ge.waiting);
    ge.hasRating = true;
  }
}
