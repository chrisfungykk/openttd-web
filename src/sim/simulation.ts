/**
 * Simulation — ties GameState + CommandQueue into a tick loop.
 *
 * The loop itself is trivial in P0 (command execution + tick counter);
 * per-subsystem tick handlers (vehicles, towns, industries…) register here
 * in later phases in a fixed order, mirroring upstream GameLoop ordering.
 */

import { CommandQueue } from './command';
import { StateHasher } from './hash';
import { GameState } from './state';

export class Simulation {
  readonly state: GameState;
  readonly commands = new CommandQueue();

  constructor(seed: number) {
    this.state = new GameState(seed);
  }

  /** Advance the simulation by one tick. */
  tick(): void {
    const s = this.state;
    this.commands.runTick(s, s.tick);
    s.tick++;
  }

  /** Advance by n ticks. */
  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** Hash all deterministic state (grows as state grows). */
  hash(): string {
    const h = new StateHasher();
    const s = this.state;
    h.u32(s.tick);
    h.u32(s.seed);
    h.u32(s.rng.random.state[0]).u32(s.rng.random.state[1]);
    h.u32(s.rng.interactiveRandom.state[0]).u32(s.rng.interactiveRandom.state[1]);
    return h.digestHex();
  }
}
