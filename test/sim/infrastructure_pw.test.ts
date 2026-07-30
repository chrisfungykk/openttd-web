/**
 * pW — company infrastructure counts + maintenance costs (spec 36 §2,
 * GAP_SCREENS v2 backlog row 9). Read-only derivations ⇒ no hash impact.
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { RailType, Track, makeRailDepot, makeRailNormal } from '../../src/sim/rail';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  intSqrt, railMaintenanceCost, signalMaintenanceCost, roadMaintenanceCost,
  canalMaintenanceCost, stationMaintenanceCost, airportMaintenanceCost,
  countInfrastructure, infrastructureRows, infrastructureLines,
  RAIL_MAINTENANCE_MULTIPLIER, ROAD_MAINTENANCE_MULTIPLIER, TRAM_MAINTENANCE_MULTIPLIER,
  PR_INFRASTRUCTURE_RAIL, PR_INFRASTRUCTURE_STATION,
  type InfrastructureCounts,
} from '../../src/sim/infrastructure';

describe('pW IntSqrt (core/math_func.cpp:42-62)', () => {
  it('is exact on perfect squares', () => {
    for (const n of [0, 1, 4, 9, 16, 25, 100, 10000]) {
      expect(intSqrt(n)).toBe(Math.sqrt(n));
    }
  });

  it('rounds to the nearest integer, not toward zero (:61)', () => {
    // 2 → 1.414 rounds to 1; 3 → 1.732 rounds to 2; 8 → 2.828 rounds to 3.
    expect(intSqrt(2)).toBe(1);
    expect(intSqrt(3)).toBe(2);
    expect(intSqrt(8)).toBe(3);
    expect(intSqrt(15)).toBe(4);
    expect(intSqrt(24)).toBe(5);
  });

  it('matches Math.round(Math.sqrt(n)) across a sweep', () => {
    for (let n = 0; n < 2000; n++) {
      expect(intSqrt(n)).toBe(Math.round(Math.sqrt(n)));
    }
  });
});

describe('pW maintenance formulas', () => {
  it('rail: (price * mult * num * (1 + IntSqrt(total))) >> 11 (rail.h:486)', () => {
    // price 60, plain rail (mult 8), 100 pieces, total 100 → sqrt 10.
    // 60*8*100*(1+10) = 528000; >> 11 = 257.
    expect(railMaintenanceCost(60, 0, 100, 100)).toBe(257);
    // A higher railtype multiplier costs proportionally more.
    expect(RAIL_MAINTENANCE_MULTIPLIER).toEqual([8, 12, 16, 24]);
    expect(railMaintenanceCost(60, 3, 100, 100)).toBe(Math.floor((60 * 24 * 100 * 11) / 2048));
  });

  it('rail scales on the company total, so mixing types raises each type', () => {
    const alone = railMaintenanceCost(60, 0, 100, 100);
    const mixed = railMaintenanceCost(60, 0, 100, 400); // same 100 pieces, bigger network
    expect(mixed).toBeGreaterThan(alone);
  });

  it('signals: (price * 15 * num * (1 + IntSqrt(num))) >> 8 (rail.h:496)', () => {
    // 60*15*10*(1+3) = 36000; >> 8 = 140.
    expect(signalMaintenanceCost(60, 10)).toBe(140);
    expect(signalMaintenanceCost(60, 0)).toBe(0);
  });

  it('road/tram: (price * mult * num * (1 + IntSqrt(total))) >> 12 (road_func.h:128)', () => {
    expect(ROAD_MAINTENANCE_MULTIPLIER).toBe(16);
    expect(TRAM_MAINTENANCE_MULTIPLIER).toBe(24);
    expect(roadMaintenanceCost(60, 16, 100, 100)).toBe(Math.floor((60 * 16 * 100 * 11) / 4096));
    // Trams cost 1.5× road for the same count (24 vs 16).
    expect(roadMaintenanceCost(60, 24, 100, 100))
      .toBe(Math.floor((60 * 24 * 100 * 11) / 4096));
  });

  it('water: (price * num * (1 + IntSqrt(num))) >> 6 (water.h:55)', () => {
    expect(canalMaintenanceCost(48, 50)).toBe(Math.floor((48 * 50 * (1 + 7)) / 64));
  });

  it('stations: (price * num * (1 + IntSqrt(num))) >> 7 (station_func.h:62)', () => {
    expect(stationMaintenanceCost(600, 16)).toBe(Math.floor((600 * 16 * 5) / 128));
  });

  it('airports: sum(price * spec cost) >> 3 (station.cpp:719-723)', () => {
    expect(airportMaintenanceCost(30000, [])).toBe(0);
    expect(airportMaintenanceCost(30000, [1, 2])).toBe(Math.floor((30000 * 3) / 8));
  });

  it('every formula returns 0 for 0 pieces', () => {
    expect(railMaintenanceCost(60, 0, 0, 0)).toBe(0);
    expect(roadMaintenanceCost(60, 16, 0, 0)).toBe(0);
    expect(canalMaintenanceCost(48, 0)).toBe(0);
    expect(stationMaintenanceCost(600, 0)).toBe(0);
  });
});

describe('pW infrastructure counting', () => {
  it('counts rail pieces per railtype, one per track bit', () => {
    const map = new GameMap(64, 64);
    for (let x = 5; x < 10; x++) {
      makeClear(map, map.tileXY(x, 5), ClearGround.Grass, 3);
      makeRailNormal(map, map.tileXY(x, 5), 1 << Track.X, RailType.Rail);
    }
    // A crossing tile carries two pieces (X + Y), as upstream counts track bits.
    makeRailNormal(map, map.tileXY(20, 20), (1 << Track.X) | (1 << Track.Y), RailType.Electric);
    const counts = countInfrastructure(map);
    expect(counts.rail[0]).toBe(5);
    expect(counts.rail[1]).toBe(2);
  });

  it('counts a rail depot as one piece', () => {
    const map = new GameMap(64, 64);
    makeRailDepot(map, map.tileXY(4, 4), 1, 0, RailType.Rail);
    expect(countInfrastructure(map).rail[0]).toBe(1);
  });

  it('an empty map has nothing to maintain', () => {
    const counts = countInfrastructure(new GameMap(64, 64));
    expect(counts.rail).toEqual([0, 0, 0, 0]);
    expect(counts.road).toBe(0);
    expect(counts.station).toBe(0);
  });
});

describe('pW infrastructure rows (company_gui.cpp:1596-1682)', () => {
  const priceOf = (base: number): number => base * 6; // a fixed stand-in

  function counts(over: Partial<InfrastructureCounts> = {}): InfrastructureCounts {
    return {
      rail: [0, 0, 0, 0], signal: 0, road: 0, tram: 0,
      water: 0, station: 0, airport: 0, airportSpecCosts: [], ...over,
    };
  }

  it('emits only the sections that have something in them', () => {
    const rows = infrastructureRows(counts({ rail: [40, 0, 0, 0] }), priceOf);
    const headers = rows.filter((r) => r.kind === 'header').map((r) => r.label);
    expect(headers).toEqual(['Rail']);
    expect(rows.some((r) => r.label === 'Signals')).toBe(false); // no signals
  });

  it('skips railtypes with a zero count (:1607) but keeps the rest', () => {
    const rows = infrastructureRows(counts({ rail: [10, 0, 5, 0] }), priceOf);
    const values = rows.filter((r) => r.kind === 'value').map((r) => r.label);
    expect(values).toEqual(['Rail', 'Monorail']);
  });

  it('orders sections rail → road → tram → water → stations (:1602-1674)', () => {
    const rows = infrastructureRows(
      counts({ rail: [10, 0, 0, 0], signal: 4, road: 20, tram: 6, water: 3, station: 8 }),
      priceOf,
    );
    expect(rows.filter((r) => r.kind === 'header').map((r) => r.label))
      .toEqual(['Rail', 'Road', 'Tram', 'Water', 'Stations']);
  });

  it('the total row sums every section cost (:1677)', () => {
    const c = counts({ rail: [10, 0, 0, 0], signal: 4, station: 8 });
    const rows = infrastructureRows(c, priceOf);
    const total = rows.find((r) => r.kind === 'total')!;
    const sum = rows.filter((r) => r.kind === 'value').reduce((a, r) => a + (r.cost ?? 0), 0);
    expect(total.cost).toBe(sum);
    // and it agrees with the standalone formulas
    const railPrice = priceOf(PR_INFRASTRUCTURE_RAIL);
    expect(sum).toBe(
      railMaintenanceCost(railPrice, 0, 10, 10) +
      signalMaintenanceCost(railPrice, 4) +
      stationMaintenanceCost(priceOf(PR_INFRASTRUCTURE_STATION), 8),
    );
  });

  it('an empty company still renders a zero total', () => {
    const rows = infrastructureRows(counts(), priceOf);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('total');
    expect(rows[0]!.cost).toBe(0);
  });

  it('renders headers, values and the total as display lines', () => {
    const lines = infrastructureLines(
      infrastructureRows(counts({ rail: [10, 0, 0, 0] }), priceOf),
    );
    expect(lines[0]).toBe('— Rail —');
    expect(lines[1]).toMatch(/^ {2}Rail: 10 · £\d+\/mo$/);
    expect(lines[2]).toMatch(/^Total monthly maintenance: £\d+\/mo$/);
  });
});
