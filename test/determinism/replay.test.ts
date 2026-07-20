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
