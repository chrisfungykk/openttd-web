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
import { RailType } from './rail';
import type { Randomizer } from './random';
import { CARGO_SPECS } from './data/cargo';

export const INITIAL_STATION_RATING = 175;
export const MAX_STATION_RATING = 255;
export const STATION_RATING_TICKS = 185;
export const CA_TRAIN = 4;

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
  goods = new Map<string, GoodsEntry>();
  ratingCounter = 0;

  constructor(id: number, signTile: number) {
    this.id = id;
    this.signTile = signTile;
    for (const key of Object.keys(CARGO_SPECS)) {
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
}

export function isStationTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Station;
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
  stationId?: number;
}

export class StationManager {
  stations = new Map<number, Station>();
  private nextId = 1;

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

    if (!execute) return { ok: true, cost };

    const sid = this.nextId++;
    const station = new Station(sid, tiles[0]!);
    station.platformTiles = tiles;
    this.stations.set(sid, station);
    for (const t of tiles) {
      makeRailStation(map, t, sid, axis, rt);
    }
    return { ok: true, cost, stationId: sid };
  }

  stationAt(t: number): Station | undefined {
    if (!isStationTile(this.map, t)) return undefined;
    return this.stations.get(getStationId(this.map, t));
  }

  /** Register a station entity for externally-built tiles (bay stops etc.). */
  register(tiles: number[]): Station {
    const sid = this.nextId++;
    const st = new Station(sid, tiles[0]!);
    st.platformTiles = tiles;
    this.stations.set(sid, st);
    return st;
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

  /** Tiles within CA_TRAIN of any platform tile (catchment). */
  catchmentContains(st: Station, tile: number): boolean {
    const m = this.map;
    const tx = m.tileX(tile);
    const ty = m.tileY(tile);
    for (const pt of st.platformTiles) {
      if (
        Math.abs(m.tileX(pt) - tx) <= CA_TRAIN &&
        Math.abs(m.tileY(pt) - ty) <= CA_TRAIN
      ) {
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
