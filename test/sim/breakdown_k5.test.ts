/**
 * K5 (breakdown parity audit) oracles.
 *
 * The audit found RV/ship/aircraft breakdowns already wired (P4e/P4f) — the
 * "train-only" survey claim was wrong — but surfaced two real fidelity bugs
 * against ref/openttd @ 15.3 (14ec60f2):
 *
 *  1. Ships baked their +0x6666 breakdown-roll bonus (vehicle.cpp:1313) into
 *     the *stored* reliability instead of the roll comparison only, inflating
 *     the value the vehicle-details pane displays and the value later decay
 *     starts from. `isShip` was never actually passed to checkVehicleBreakdown.
 *  2. Aircraft were made to fully stop (freeze cruise progress) while broken,
 *     contradicting vehicle.cpp:1330's explicit "aircraft never stop for a
 *     breakdown" — upstream instead caps their speed at SPEED_LIMIT_BROKEN
 *     (aircraft_cmd.cpp:633, =320) and clears the flag on landing
 *     (aircraft_cmd.cpp:1265-1271), not via the shared delay countdown.
 *
 * This file pins both fixes: the isShip roll-only bonus at the breakdown.ts
 * unit level, and the aircraft never-stops / clears-on-landing behaviour at
 * the wired (Simulation) level, contrasted against a ship that does stop.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { Randomizer } from '../../src/sim/random';
import {
  checkVehicleBreakdown,
  clearAircraftBreakdown,
  handleAircraftBreakdown,
  newBreakdownState,
} from '../../src/sim/breakdown';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds, VState } from '../../src/sim/watervehicles';

function stub(...vals: number[]): Randomizer {
  let i = 0;
  return { next: () => vals[i++ % vals.length]! } as unknown as Randomizer;
}

describe('checkVehicleBreakdown isShip bonus (vehicle.cpp:1313)', () => {
  it('widens the roll comparison only — stored reliability is untouched', () => {
    // reliability 0: non-ship table[0]=3 breaks on r=0 (chance16(1,25,0) true → 26≥3).
    const plain = newBreakdownState(0, 0);
    expect(checkVehicleBreakdown(plain, stub(0), 10, false, false)).toBe(true);

    // Same roll, isShip=true: rel=0+0x6666=26214 → table[26214>>10=25]=13, 26≥13 → still
    // breaks (chance jumped +25 on this roll), but the stored reliability stays 0 either
    // way — the bonus must never leak into v.reliability itself.
    const ship = newBreakdownState(0, 0);
    checkVehicleBreakdown(ship, stub(0), 10, false, true);
    expect(ship.reliability).toBe(0);
  });

  it('a ship survives a roll that would break a non-ship at borderline reliability', () => {
    // r=0 → chance16(1,25,0) true → breakdown_chance = 0+1+25 = 26 for both vehicles.
    // rel=0x5c00 (23552, >>10=23 → BREAKDOWN_CHANCE[23]=11): 26≥11 → non-ship breaks.
    // isShip: rel=0x5c00+0x6666=49766, >>10=48 → BREAKDOWN_CHANCE[48]=72: 26<72 →
    // survives. Same roll, opposite outcome — proves the bonus is applied and roll-only.
    const nonShip = newBreakdownState(0x5c00, 0);
    expect(checkVehicleBreakdown(nonShip, stub(0), 10, false, false)).toBe(true);
    expect(nonShip.reliability).toBe(0x5c00);

    const ship = newBreakdownState(0x5c00, 0);
    expect(checkVehicleBreakdown(ship, stub(0), 10, false, true)).toBe(false);
    expect(ship.reliability).toBe(0x5c00); // decay-only change, no bonus baked in
  });
});

describe('handleAircraftBreakdown (vehicle.cpp:1339-1391, aircraft branch)', () => {
  it('ctr 0 = running, never broken', () => {
    const v = newBreakdownState(100, 0);
    expect(handleAircraftBreakdown(v)).toBe(false);
  });

  it('break-now (ctr 2) flags broken + counts a service breakdown, no speed/delay touch', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 2;
    v.breakdownDelay = 0x80;
    expect(handleAircraftBreakdown(v)).toBe(true);
    expect(v.breakdownCtr).toBe(1);
    expect(v.breakdownsSinceService).toBe(1);
    expect(v.breakdownDelay).toBe(0x80); // untouched — aircraft never consult the delay
  });

  it('broken (ctr 1) stays broken indefinitely — no delay countdown ever runs', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 1;
    v.breakdownDelay = 1;
    for (let tick = 0; tick < 50; tick++) {
      expect(handleAircraftBreakdown(v, false)).toBe(true);
    }
    expect(v.breakdownCtr).toBe(1); // still broken — only clearAircraftBreakdown ends it
    expect(v.breakdownDelay).toBe(1); // never decremented
  });

  it('pre-breakdown countdown (>2) still respects the loading freeze', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 5;
    expect(handleAircraftBreakdown(v, false)).toBe(false);
    expect(v.breakdownCtr).toBe(4);
    expect(handleAircraftBreakdown(v, true)).toBe(false); // loading freezes it
    expect(v.breakdownCtr).toBe(4);
  });
});

describe('clearAircraftBreakdown (aircraft_cmd.cpp:1265-1271, "stop smoking when landed")', () => {
  it('resets breakdownCtr to 0 directly, regardless of state', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 1;
    clearAircraftBreakdown(v);
    expect(v.breakdownCtr).toBe(0);
    expect(handleAircraftBreakdown(v)).toBe(false);
  });
});

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

/** A ship route on a lake + an aircraft route between two airports (mirrors P4f's harness). */
function waterAirSim(): Simulation {
  resetWaterAirIds();
  const sim = new Simulation(0x2468, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  const m = s.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);

  for (let y = 40; y <= 60; y++) for (let x = 20; x <= 60; x++) {
    const t = m.tileXY(x, y);
    m.setTileHeight(t, 0);
    m.setTileType(t, TileType.Water);
    m.m5[t] = 0;
  }
  const d1 = s.waterAir.buildDock(m.tileXY(25, 50));
  const d2 = s.waterAir.buildDock(m.tileXY(55, 50));
  s.cargoGenerators.push({ stationId: d1.stationId!, cargo: 'oil', amountPerDay: 60 });

  const a1 = s.waterAir.buildAirport(20, 90);
  const a2 = s.waterAir.buildAirport(90, 20);
  s.cargoGenerators.push({ stationId: a1.stationId!, cargo: 'passengers', amountPerDay: 120 });

  s.waterAir.enableBreakdowns(s.seed);

  const ship = s.waterAir.buyShip(d1.stationId!, 0);
  s.waterAir.setShipStops(ship.shipId!, [d1.stationId!, d2.stationId!]);
  const plane = s.waterAir.buyAircraft(a1.stationId!, 0);
  s.waterAir.setAircraftStops(plane.planeId!, [a1.stationId!, a2.stationId!]);
  return sim;
}

describe('K5 wiring: ship reliability is not inflated by the roll-only bonus', () => {
  it('a freshly bought ship\'s stored reliability sits in the raw engine-curve range', () => {
    const sim = waterAirSim();
    const ship = [...sim.state.waterAir.ships.values()][0]!;
    // Raw StartupOneEngine curve range at age 0: RELIABILITY_START (0x7ae0=31456) up to
    // +16383 = 47839. The old (buggy) code baked in +0x6666=26214, landing in
    // [57670, 65535] — well outside this bound. Fixed code must stay under it.
    expect(ship.breakdown!.reliability).toBeGreaterThanOrEqual(0x7ae0);
    expect(ship.breakdown!.reliability).toBeLessThan(50000);
  });
});

describe('K5 wiring: aircraft never stop for a breakdown; ships do', () => {
  it('a broken aircraft keeps advancing through cruise (never freezes)', () => {
    const sim = waterAirSim();
    const plane = [...sim.state.waterAir.aircraft.values()][0]!;
    // Force an immediate, long-lived breakdown once cruising starts.
    sim.run(1);
    plane.breakdown!.reliability = 0;

    let sawBroken = false;
    let progressWhileBroken = 0;
    let lastProgress = -1;
    for (let i = 0; i < 4000; i++) {
      sim.run(1);
      if (plane.state !== VState.Cruising) continue;
      if (plane.breakdownFlag) {
        sawBroken = true;
        if (lastProgress >= 0 && plane.cruiseProgress > lastProgress) progressWhileBroken++;
      }
      lastProgress = plane.state === VState.Cruising ? plane.cruiseProgress : -1;
    }
    expect(sawBroken).toBe(true);
    // Progress must have advanced on at least some broken ticks — a full freeze (the old
    // bug) would leave this at 0 for the whole broken stretch.
    expect(progressWhileBroken).toBeGreaterThan(0);
  });

  it('a low-reliability ship still stops (contrast: only aircraft are exempt)', () => {
    const sim = waterAirSim();
    const ship = [...sim.state.waterAir.ships.values()][0]!;
    sim.run(300);
    ship.breakdown!.reliability = 0;
    let sawStopped = false;
    for (let i = 0; i < 8000 && !sawStopped; i++) {
      sim.run(1);
      if (ship.breakdownFlag && ship.curSpeed === 0 && ship.state === VState.Moving) sawStopped = true;
    }
    expect(sawStopped).toBe(true);
  });

  it('the aircraft breakdown flag clears on landing, not via a delay countdown', () => {
    const sim = waterAirSim();
    const plane = [...sim.state.waterAir.aircraft.values()][0]!;
    sim.run(1);
    plane.breakdown!.reliability = 0;

    let sawBrokenThenLanded = false;
    for (let i = 0; i < 6000; i++) {
      sim.run(1);
      if (plane.breakdownFlag && plane.state === VState.Cruising) {
        // Keep running until it lands; the flag (and breakdownCtr) must clear exactly then.
        for (let j = 0; j < 6000 && (plane.state as VState) !== VState.AtStop; j++) sim.run(1);
        expect(plane.state).toBe(VState.AtStop);
        expect(plane.breakdownFlag).toBe(false);
        expect(plane.breakdown!.breakdownCtr).toBe(0);
        sawBrokenThenLanded = true;
        break;
      }
    }
    expect(sawBrokenThenLanded).toBe(true);
  });
});
