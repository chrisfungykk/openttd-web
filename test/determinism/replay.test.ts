/**
 * Determinism suite — the core invariant of the whole project:
 * same seed + same command log ⇒ byte-identical state, forever.
 *
 * Runs the sim twice from the same seed and compares state hashes at
 * checkpoints. Grows with every phase; CI runs it on every push.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { registerCommand } from '../../src/sim/command';

// A P0 test command that mutates deterministic state (draws from the RNG).
registerCommand('test:poke', (state, cmd) => {
  const n = Number(cmd.payload['count'] ?? 1);
  for (let i = 0; i < n; i++) state.rng.random.next();
});

const CHECKPOINTS = [1, 74, 740, 7400]; // 1 tick, 1 day, 10 days, 100 days

function runWithCommands(seed: number, ticks: number): string[] {
  const sim = new Simulation(seed);
  sim.commands.submit({ tick: 10, type: 'test:poke', payload: { count: 3 } });
  sim.commands.submit({ tick: 100, type: 'test:poke', payload: { count: 7 } });
  sim.commands.submit({ tick: 5000, type: 'test:poke', payload: { count: 1 } });
  const hashes: string[] = [];
  for (let t = 0; t < ticks; t++) {
    sim.tick();
    if (CHECKPOINTS.includes(sim.state.tick)) hashes.push(sim.hash());
  }
  return hashes;
}

describe('determinism', () => {
  it('two runs from the same seed+commands produce identical hashes', () => {
    const a = runWithCommands(0x12345678, 7400);
    const b = runWithCommands(0x12345678, 7400);
    expect(a).toEqual(b);
    expect(a).toHaveLength(CHECKPOINTS.length);
  });

  it('different seeds produce different hashes', () => {
    const a = runWithCommands(0x12345678, 740);
    const b = runWithCommands(0x87654321, 740);
    expect(a).not.toEqual(b);
  });

  it('hash is stable across process runs (pinned snapshot)', () => {
    // If this snapshot breaks, either the hash or the sim changed —
    // both are determinism-relevant and must be intentional.
    const sim = new Simulation(0xdeadbeef);
    sim.run(74);
    expect(sim.hash()).toMatchSnapshot();
  });
});

/**
 * R3: the suite above never generated a town, so no amount of change to town
 * growth could move any hash in it — and the phase that rewrote house selection
 * end to end passed it untouched. That is the wrong kind of green.
 *
 * Growth is the most RNG-dense thing in the sim: every step draws, the house
 * pick draws again per candidate, and the candidate list itself depends on the
 * calendar, the tile, the climate and the town's own radius. It is exactly what
 * a determinism suite is for.
 */
describe('determinism — town growth (R3)', () => {
  function grownWorld(seed: number, ticks: number): Simulation {
    const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
    sim.generateWorld();
    sim.state.townManager.generateTowns(8);
    sim.run(ticks);
    return sim;
  }

  it('two runs of worldgen + growth agree byte for byte', () => {
    // The rebaseline rule: prove agreement across two fresh runs *before*
    // trusting any pinned value. A changed hash that is also nondeterministic
    // looks exactly like a changed hash that is not, and only one is allowed.
    const a = grownWorld(0xc0ffee, 20000);
    const b = grownWorld(0xc0ffee, 20000);
    expect(a.hash()).toBe(b.hash());

    const towns = (s: Simulation): string => [...s.state.townManager.towns.values()]
      .map((t) => `${t.id}:${t.numHouses}:${t.population}:${t.hasChurch}:${t.hasStadium}`)
      .join('|');
    expect(towns(a)).toBe(towns(b));
  });

  it('the grown map is identical tile for tile, including construction stages', () => {
    // `m5` carries the building stage while a house is going up and its age
    // afterwards, and `m1` the random-bits byte — both new in R3, both fed by
    // the RNG, and neither visible to a hash that only reads town totals.
    const a = grownWorld(0xbadbeef, 12000);
    const b = grownWorld(0xbadbeef, 12000);
    for (const field of ['m1', 'm2', 'm3', 'm4', 'm5'] as const) {
      expect(a.state.map[field]).toEqual(b.state.map[field]);
    }
  });

  it('a different seed grows a different town', () => {
    // Guards the reverse failure: a hash that agrees because nothing happened.
    const a = grownWorld(0xc0ffee, 8000);
    const b = grownWorld(0x1337, 8000);
    expect(a.hash()).not.toBe(b.hash());
  });

  it('growth is stable across process runs (pinned snapshot)', () => {
    const sim = grownWorld(0xc0ffee, 8000);
    expect(sim.hash()).toMatchSnapshot();
  });
});
