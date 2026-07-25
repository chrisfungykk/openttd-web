/**
 * Company infrastructure counts + maintenance costs (pW).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/rail.h:483-497          RailMaintenanceCost / SignalMaintenanceCost
 *   src/road_func.h:125-129     RoadMaintenanceCost
 *   src/water.h:53-56           CanalMaintenanceCost
 *   src/station_func.h:60-63    StationMaintenanceCost
 *   src/station.cpp:713-724     AirportMaintenanceCost
 *   src/core/math_func.cpp:42-62 IntSqrt (rounded integer square root)
 *   src/company_gui.cpp:1596-1682 the sectioned list the window renders
 *   src/table/pricebase.h:77-81 PR_INFRASTRUCTURE_* bases
 *   src/table/railtypes.h:85,187,285,383 + roadtypes.h:71,152 multipliers
 * Spec: docs/spec/36-depot-infrastructure-refit.md §2
 *
 * Read-only + integer-only: counts are derived from the map, costs are pure
 * functions of counts. Nothing here mutates state, so the hash is untouched.
 */

import { GameMap, TileType } from './map';
import { getRailType, getTrackBits, isPlainRail } from './rail';
import { getRoadBits, getTramBits, RoadTileType, getRoadTileType } from './road';
import { hasSignals } from './signals';

/** PR_INFRASTRUCTURE_* start prices (pricebase.h:77-81, PCAT_RUNNING). */
export const PR_INFRASTRUCTURE_RAIL = 10;
export const PR_INFRASTRUCTURE_ROAD = 10;
export const PR_INFRASTRUCTURE_WATER = 8;
export const PR_INFRASTRUCTURE_STATION = 100;
export const PR_INFRASTRUCTURE_AIRPORT = 5000;

/** Per-railtype maintenance multipliers (railtypes.h:85,187,285,383). */
export const RAIL_MAINTENANCE_MULTIPLIER: readonly number[] = [8, 12, 16, 24];
/** Road / tram maintenance multipliers (roadtypes.h:71,152). */
export const ROAD_MAINTENANCE_MULTIPLIER = 16;
export const TRAM_MAINTENANCE_MULTIPLIER = 24;

/**
 * IntSqrt (core/math_func.cpp:42-62): bitwise integer square root with
 * arithmetic rounding to the nearest integer (`if (num > res) res++`).
 */
export function intSqrt(num: number): number {
  let n = num >>> 0;
  let res = 0;
  let bit = 1 << 30; // second-to-top bit
  while (bit > n) bit >>>= 2;
  while (bit !== 0) {
    if (n >= res + bit) {
      n -= res + bit;
      res = (res >>> 1) + bit;
    } else {
      res >>>= 1;
    }
    bit >>>= 2;
  }
  if (n > res) res++; // round to nearest
  return res;
}

/**
 * RailMaintenanceCost (rail.h:483-487). `total` is the company's **total** rail
 * pieces across all types, so mixing railtypes raises every type's cost.
 */
export function railMaintenanceCost(price: number, railType: number, num: number, total: number): number {
  const mult = RAIL_MAINTENANCE_MULTIPLIER[railType] ?? 8;
  return Math.floor((price * mult * num * (1 + intSqrt(total))) / 2048); // >> 11
}

/** SignalMaintenanceCost (rail.h:494-497) — scales on its own count. */
export function signalMaintenanceCost(price: number, num: number): number {
  return Math.floor((price * 15 * num * (1 + intSqrt(num))) / 256); // >> 8
}

/** RoadMaintenanceCost (road_func.h:125-129) — `total` is that kind's total. */
export function roadMaintenanceCost(price: number, mult: number, num: number, total: number): number {
  return Math.floor((price * mult * num * (1 + intSqrt(total))) / 4096); // >> 12
}

/** CanalMaintenanceCost (water.h:53-56). */
export function canalMaintenanceCost(price: number, num: number): number {
  return Math.floor((price * num * (1 + intSqrt(num))) / 64); // >> 6
}

/** StationMaintenanceCost (station_func.h:60-63). */
export function stationMaintenanceCost(price: number, num: number): number {
  return Math.floor((price * num * (1 + intSqrt(num))) / 128); // >> 7
}

/**
 * AirportMaintenanceCost (station.cpp:713-724): the summed per-spec
 * maintenance_cost × the airport price base, then `>> 3` (3 fraction bits).
 */
export function airportMaintenanceCost(price: number, specCosts: readonly number[]): number {
  let total = 0;
  for (const c of specCosts) total += price * c;
  return Math.floor(total / 8); // >> 3
}

/** Per-kind infrastructure piece counts (Company::infrastructure). */
export interface InfrastructureCounts {
  /** Rail pieces per railtype index. */
  rail: number[];
  /** Signals. */
  signal: number;
  /** Road pieces (non-tram). */
  road: number;
  /** Tram pieces. */
  tram: number;
  /** Canal / lock tiles. */
  water: number;
  /** Station tiles (docks included; airports counted separately). */
  station: number;
  /** Airport tiles. */
  airport: number;
  /** Per-airport maintenance_cost factors, for AirportMaintenanceCost. */
  airportSpecCosts: number[];
}

/**
 * Walk the map and count the company's infrastructure. Upstream keeps running
 * counters on the Company struct; we derive them on demand (read-only, so the
 * hash is untouched — the window is the only consumer).
 *
 * Rail counts pieces (track bits), matching upstream's per-piece accounting;
 * road/tram likewise count road bits.
 */
export function countInfrastructure(map: GameMap): InfrastructureCounts {
  const counts: InfrastructureCounts = {
    rail: [0, 0, 0, 0], signal: 0, road: 0, tram: 0,
    water: 0, station: 0, airport: 0, airportSpecCosts: [],
  };
  const popcount = (v: number): number => {
    let n = 0;
    for (let b = v; b !== 0; b &= b - 1) n++;
    return n;
  };
  for (let t = 0; t < map.size; t++) {
    const type = map.getTileType(t);
    if (type === TileType.Railway) {
      const rt = getRailType(map, t);
      counts.rail[rt] = (counts.rail[rt] ?? 0) + (isPlainRail(map, t) ? popcount(getTrackBits(map, t)) : 1);
      if (hasSignals(map, t)) counts.signal += popcount(map.m3[t]! & 0xf);
    } else if (type === TileType.Road) {
      if (getRoadTileType(map, t) === RoadTileType.Normal) {
        counts.road += popcount(getRoadBits(map, t));
        counts.tram += popcount(getTramBits(map, t)); // P8b tram bits in m3[0:3]
      } else {
        counts.road += 1; // depot / level crossing
      }
    } else if (type === TileType.Station) {
      counts.station += 1;
    } else if (type === TileType.Water) {
      // Canals/locks carry an owner; natural sea does not (water.ts encoding).
      if ((map.m1[t]! & 0x1f) !== 0) counts.water += 1;
    }
  }
  return counts;
}

/** One rendered row of the infrastructure list (company_gui.cpp:1596-1682). */
export interface InfrastructureRow {
  kind: 'header' | 'value' | 'total';
  label: string;
  count?: number;
  cost?: number;
}

const RAIL_TYPE_NAMES = ['Rail', 'Electrified rail', 'Monorail', 'Maglev'];

/**
 * Build the window's sectioned row list in upstream's order, emitting a section
 * only when its total is non-zero (`company_gui.cpp:1602-1680`). `priceOf`
 * resolves an inflation-adjusted price base.
 */
export function infrastructureRows(
  counts: InfrastructureCounts,
  priceOf: (base: number) => number,
): InfrastructureRow[] {
  const rows: InfrastructureRow[] = [];
  let total = 0;

  const railPrice = priceOf(PR_INFRASTRUCTURE_RAIL);
  const railTotal = counts.rail.reduce((a, b) => a + b, 0);
  if (railTotal > 0) {
    rows.push({ kind: 'header', label: 'Rail' }); // :1604
    counts.rail.forEach((num, rt) => {
      if (num === 0) return; // :1607
      const cost = railMaintenanceCost(railPrice, rt, num, railTotal);
      total += cost;
      rows.push({ kind: 'value', label: RAIL_TYPE_NAMES[rt] ?? `Rail ${rt}`, count: num, cost });
    });
    if (counts.signal > 0) { // :1613
      const cost = signalMaintenanceCost(railPrice, counts.signal);
      total += cost;
      rows.push({ kind: 'value', label: 'Signals', count: counts.signal, cost });
    }
  }

  const roadPrice = priceOf(PR_INFRASTRUCTURE_ROAD);
  if (counts.road > 0) { // :1620
    rows.push({ kind: 'header', label: 'Road' });
    const cost = roadMaintenanceCost(roadPrice, ROAD_MAINTENANCE_MULTIPLIER, counts.road, counts.road);
    total += cost;
    rows.push({ kind: 'value', label: 'Road', count: counts.road, cost });
  }
  if (counts.tram > 0) { // :1634
    rows.push({ kind: 'header', label: 'Tram' });
    const cost = roadMaintenanceCost(roadPrice, TRAM_MAINTENANCE_MULTIPLIER, counts.tram, counts.tram);
    total += cost;
    rows.push({ kind: 'value', label: 'Tramway', count: counts.tram, cost });
  }

  if (counts.water > 0) { // :1648
    rows.push({ kind: 'header', label: 'Water' });
    const cost = canalMaintenanceCost(priceOf(PR_INFRASTRUCTURE_WATER), counts.water);
    total += cost;
    rows.push({ kind: 'value', label: 'Canals', count: counts.water, cost });
  }

  const airportCost = airportMaintenanceCost(priceOf(PR_INFRASTRUCTURE_AIRPORT), counts.airportSpecCosts);
  if (airportCost > 0 || counts.station > 0) { // :1658
    rows.push({ kind: 'header', label: 'Stations' });
    if (counts.station > 0) {
      const cost = stationMaintenanceCost(priceOf(PR_INFRASTRUCTURE_STATION), counts.station);
      total += cost;
      rows.push({ kind: 'value', label: 'Station tiles', count: counts.station, cost });
    }
    if (airportCost > 0) {
      total += airportCost;
      rows.push({ kind: 'value', label: 'Airports', count: counts.airport, cost: airportCost });
    }
  }

  rows.push({ kind: 'total', label: 'Total monthly maintenance', cost: total }); // :1677
  return rows;
}

/** Render the rows as display strings for the window body. */
export function infrastructureLines(rows: readonly InfrastructureRow[]): string[] {
  return rows.map((r) => {
    if (r.kind === 'header') return `— ${r.label} —`;
    if (r.kind === 'total') return `${r.label}: £${r.cost ?? 0}/mo`;
    return `  ${r.label}: ${r.count} · £${r.cost ?? 0}/mo`;
  });
}
