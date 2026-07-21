/**
 * Vehicle reliability + breakdowns (P4b): oracle fixtures hand-computed from the
 * exact upstream formulas (engine.cpp / vehicle.cpp).
 */

import { describe, expect, it } from 'vitest';
import type { Randomizer } from '../../src/sim/random';
import {
  checkVehicleBreakdown,
  engineReliability,
  handleBreakdown,
  newBreakdownState,
  serviceVehicle,
  startupEngineReliability,
  type EngineReliability,
} from '../../src/sim/breakdown';

// Stub Randomizer returning queued 32-bit values.
function stub(...vals: number[]): Randomizer {
  let i = 0;
  return { next: () => vals[i++ % vals.length]! } as unknown as Randomizer;
}

// Params from r1=0xFFFF0000, r2=0x0000FFFF, baseLife=8, decaySpeed=20 (hand-derived).
const E: EngineReliability = {
  start: 47839, max: 49151, final: 16383,
  durationPhase1: 38, durationPhase2: 15, durationPhase3: 247, spdDec: 80,
};

describe('startupEngineReliability', () => {
  it('draws params via GB bit-extraction in upstream order', () => {
    const e = startupEngineReliability(stub(0xffff0000, 0x0000ffff), 8, 20);
    expect(e).toEqual(E);
  });

  it('duration_phase_2 floors at 0 for short-lived engines', () => {
    // baseLife=1 → 12 months; GB(r2,5,4) small → 12-96 < 0 → clamp 0.
    const e = startupEngineReliability(stub(0, 0), 1, 5);
    expect(e.durationPhase2).toBe(0);
    expect(e.spdDec).toBe(20); // 5 << 2
  });
});

describe('engineReliability (3-phase curve)', () => {
  it('climbs from start to max, plateaus, then decays to final', () => {
    expect(engineReliability(E, 0)).toBe(47839); // start
    expect(engineReliability(E, 19)).toBe(48495); // exact mid-phase-1: 19*1312/38 = 656
    expect(engineReliability(E, 38)).toBe(49151); // start of plateau = max
    expect(engineReliability(E, 52)).toBe(49151); // still plateau (offset 14 < 15)
    expect(engineReliability(E, 53)).toBe(49151); // phase-3 offset 0 → max
    expect(engineReliability(E, 300)).toBe(16383); // offset 247 not < 247 → final
  });

  it('decays monotonically through phase 3', () => {
    const a = engineReliability(E, 60);
    const b = engineReliability(E, 150);
    const c = engineReliability(E, 299);
    expect(a).toBeLessThan(49151);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
    expect(c).toBeGreaterThan(16383);
  });
});

describe('checkVehicleBreakdown', () => {
  it('decays reliability every call by spdDec (floored at 0)', () => {
    const v = newBreakdownState(100, 80);
    checkVehicleBreakdown(v, stub(0), 0, false); // curSpeed<5 → no roll
    expect(v.reliability).toBe(20);
    checkVehicleBreakdown(v, stub(0), 0, false);
    expect(v.reliability).toBe(0); // max(20-80,0)
  });

  it('does not roll when already broken, stopped, or crawling', () => {
    const v = newBreakdownState(50000, 0);
    v.breakdownCtr = 5;
    expect(checkVehicleBreakdown(v, stub(0), 100, false)).toBe(false); // ctr!=0
    expect(checkVehicleBreakdown(newBreakdownState(50000, 0), stub(0), 100, true)).toBe(false); // stopped
    expect(checkVehicleBreakdown(newBreakdownState(50000, 0), stub(0), 4, false)).toBe(false); // curSpeed<5
  });

  it('schedules a breakdown when the chance table threshold is met', () => {
    // reliability 0 → table[0]=3; r=0 → chance16(1,25,0) true → breakdownChance 26 ≥ 3.
    const v = newBreakdownState(0, 0);
    expect(checkVehicleBreakdown(v, stub(0), 10, false)).toBe(true);
    expect(v.breakdownCtr).toBe(0x3f); // GB(0,16,6)+0x3F
    expect(v.breakdownDelay).toBe(0x80); // GB(0,24,7)+0x80
    expect(v.breakdownChance).toBe(0); // reset
  });

  it('does not break a highly reliable vehicle at low accumulated chance', () => {
    const v = newBreakdownState(0xffff, 0); // table[63]=250
    expect(checkVehicleBreakdown(v, stub(0), 100, false)).toBe(false);
    expect(v.breakdownCtr).toBe(0);
  });
});

describe('handleBreakdown state machine', () => {
  it('ctr 0 = running', () => {
    const v = newBreakdownState(100, 0);
    expect(handleBreakdown(v, 0, true)).toEqual({ stopped: false, justBrokeDown: false });
  });

  it('counts down to the breakdown while running (frozen during loading)', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 5;
    handleBreakdown(v, 0, true, false);
    expect(v.breakdownCtr).toBe(4);
    handleBreakdown(v, 0, true, true); // loading freezes the countdown
    expect(v.breakdownCtr).toBe(4);
  });

  it('break-now (ctr 2) stops the vehicle + counts a service breakdown', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 2;
    v.breakdownDelay = 2;
    const step = handleBreakdown(v, 0, true); // train, tick%4==0 → delay 2→1
    expect(step).toEqual({ stopped: true, justBrokeDown: true });
    expect(v.breakdownCtr).toBe(1);
    expect(v.breakdownsSinceService).toBe(1);
    expect(v.breakdownDelay).toBe(1);
  });

  it('broken (ctr 1) ends when the delay reaches 0, quarter-rate for trains', () => {
    const v = newBreakdownState(100, 0);
    v.breakdownCtr = 1;
    v.breakdownDelay = 5;
    handleBreakdown(v, 1, true); // tick%4 != 0 → no decrement
    expect(v.breakdownDelay).toBe(5);
    expect(v.breakdownCtr).toBe(1);
    v.breakdownDelay = 1;
    const step = handleBreakdown(v, 0, true); // tick%4==0 → delay 1→0 → recover
    expect(step.stopped).toBe(true);
    expect(v.breakdownCtr).toBe(0);
  });
});

describe('serviceVehicle', () => {
  it('resets reliability to the engine value and quarters the chance', () => {
    const v = newBreakdownState(1000, 80);
    v.breakdownChance = 40;
    v.breakdownsSinceService = 3;
    serviceVehicle(v, 50000);
    expect(v.reliability).toBe(50000);
    expect(v.breakdownChance).toBe(10);
    expect(v.breakdownsSinceService).toBe(0);
  });
});
