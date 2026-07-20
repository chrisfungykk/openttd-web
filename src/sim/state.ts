/**
 * GameState — the single container for all deterministic simulation state.
 *
 * P0 skeleton: tick counter + RNG. The tile array (upstream landscape
 * encoding), vehicles, towns, etc. attach here in later phases. Everything
 * in this object must be integer-only and serializable; the determinism
 * hash walks all of it.
 */

import { SimRandom } from './random';

export class GameState {
  /** Monotonic game tick (upstream TimerGameTick::counter). */
  tick = 0;

  /** Seed the state was created from (recorded for replay). */
  readonly seed: number;

  readonly rng = new SimRandom();

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.rng.setSeed(this.seed);
  }
}
