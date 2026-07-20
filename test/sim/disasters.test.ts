/**
 * Disasters (P17c): deterministic scheduler, year-gated type selection, subsidence.
 */

import { describe, expect, it } from 'vitest';
import { Randomizer } from '../../src/sim/random';
import {
  DISASTER_DELAY_BASE,
  DisasterManager,
  availableDisasters,
  pickSubsidence,
} from '../../src/sim/disasters';

function rng(seed: number): Randomizer {
  const r = new Randomizer();
  r.setSeed(seed);
  return r;
}

describe('disaster availability by year', () => {
  it('gates types to their year window', () => {
    expect(availableDisasters(1900)).toEqual([]);
    expect(availableDisasters(1935).map((d) => d.name)).toEqual(['zeppeliner']);
    expect(availableDisasters(1980).map((d) => d.name)).toEqual(['airplane', 'helicopter', 'bigSubmarine', 'coalMine']);
  });
});

describe('disaster scheduler', () => {
  it('rolls a delay in [730, 1241] and is deterministic per seed', () => {
    const d = new DisasterManager(rng(7)).delay;
    expect(d).toBeGreaterThanOrEqual(DISASTER_DELAY_BASE);
    expect(d).toBeLessThanOrEqual(DISASTER_DELAY_BASE + 0x1ff);
    expect(new DisasterManager(rng(7)).delay).toBe(d);
  });

  it('counts down and fires only when the delay expires', () => {
    const m = new DisasterManager(rng(3));
    m.delay = 3;
    expect(m.dailyLoop(1980, true)).toBeNull();
    expect(m.delay).toBe(2);
    m.delay = 1;
    const fired = m.dailyLoop(1935, true); // only zeppeliner available
    expect(fired?.name).toBe('zeppeliner');
    expect(m.delay).toBeGreaterThanOrEqual(DISASTER_DELAY_BASE); // rerolled
  });

  it('does not fire when disabled or when no type is available', () => {
    const m = new DisasterManager(rng(9));
    m.delay = 1;
    expect(m.dailyLoop(1980, false)).toBeNull(); // disabled
    m.delay = 1;
    expect(m.dailyLoop(1900, true)).toBeNull(); // before any disaster year
  });

  it('every fired type is available in that year, and runs are replay-deterministic', () => {
    const collect = (seed: number): string[] => {
      const m = new DisasterManager(rng(seed));
      const fired: string[] = [];
      for (let day = 0; day < 5000; day++) {
        const d = m.dailyLoop(1980, true);
        if (d) fired.push(d.name);
      }
      return fired;
    };
    const a = collect(0x55);
    expect(a.length).toBeGreaterThan(0);
    const allowed = new Set(availableDisasters(1980).map((d) => d.name));
    for (const name of a) expect(allowed.has(name)).toBe(true);
    expect(collect(0x55)).toEqual(a); // deterministic
  });
});

describe('coal-mine subsidence', () => {
  it('picks a candidate industry + direction deterministically', () => {
    const a = pickSubsidence([5, 7, 9], rng(0x22));
    expect(a).not.toBeNull();
    expect([5, 7, 9]).toContain(a!.industryId);
    expect(a!.dir).toBeGreaterThanOrEqual(0);
    expect(a!.dir).toBeLessThanOrEqual(3);
    expect(pickSubsidence([5, 7, 9], rng(0x22))).toEqual(a); // deterministic
  });

  it('returns null with no candidates', () => {
    expect(pickSubsidence([], rng(1))).toBeNull();
  });
});
