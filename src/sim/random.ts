/**
 * Exact port of OpenTTD's pseudo random number generator.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   src/core/random_func.cpp:42-68 (Next, SetSeed, SetRandomSeed)
 *   src/core/random_func.hpp:19-22 (ScaleToLimit), 118-122 (Chance16I)
 *
 * All arithmetic is unsigned 32-bit, emulated with `>>> 0` / `Math.imul`.
 * Identical seeds must produce identical sequences to native OpenTTD.
 */

/** Rotate a 32-bit value right by n bits (std::rotr equivalent). */
function rotr32(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

/**
 * Scale a uint32 to the range [0, limit).
 * Upstream: ((uint64_t)value * (uint64_t)limit) >> 32 — random_func.hpp:19-22.
 *
 * Computed via 16-bit split so every intermediate stays below 2^49
 * (exactly representable in f64); no BigInt needed.
 */
export function scaleToLimit(value: number, limit: number): number {
  const vLo = value & 0xffff;
  const vHi = value >>> 16;
  // floor(value * limit / 2^16), then floor(again / 2^16) = floor(value*limit / 2^32)
  const t = vHi * limit + Math.floor((vLo * limit) / 0x10000);
  return Math.floor(t / 0x10000);
}

/**
 * True when the low 16 bits of r fall below probability a/b.
 * Upstream: (((uint16_t)r * b + b / 2) >> 16) < a — random_func.hpp:118-122.
 * The uint32 wrap of the C++ expression is reproduced by `>>> 16`
 * (ToUint32 reduces the exact f64 integer mod 2^32 before shifting).
 */
export function chance16I(a: number, b: number, r: number): boolean {
  if (b === 0) throw new Error('chance16I: b must not be 0');
  return (((r & 0xffff) * (b >>> 0) + Math.floor((b >>> 0) / 2)) >>> 16) < a >>> 0;
}

/**
 * The randomizer state machine — upstream struct Randomizer.
 * state[0]/state[1] are uint32.
 */
export class Randomizer {
  state: [number, number] = [0, 0];

  /** Upstream random_func.cpp:42-49. */
  next(): number {
    const s = this.state[0];
    const t = this.state[1];
    this.state[0] = (s + rotr32((t ^ 0x1234567f) >>> 0, 7) + 1) >>> 0;
    this.state[1] = (rotr32(s, 3) - 1) >>> 0;
    return this.state[1];
  }

  /** Random number in [0, limit) — upstream random_func.hpp:40. */
  nextRange(limit: number): number {
    return scaleToLimit(this.next(), limit);
  }

  /** Upstream random_func.cpp:55-59. */
  setSeed(seed: number): void {
    this.state[0] = seed >>> 0;
    this.state[1] = seed >>> 0;
  }
}

/**
 * Container for the two game randomizers, mirroring upstream globals
 * `_random` (game-state affecting) and `_interactive_random` (UI-only).
 * Instance-scoped instead of global so multiple sims can coexist (tests, MP server).
 */
export class SimRandom {
  /** Random used in game state calculations — must stay deterministic. */
  readonly random = new Randomizer();
  /** Random used where it does not influence game state. */
  readonly interactiveRandom = new Randomizer();

  /** Upstream SetRandomSeed — random_func.cpp:65-69. */
  setSeed(seed: number): void {
    this.random.setSeed(seed);
    // Upstream: seed * 0x1234567 wraps at uint32 — Math.imul reproduces that.
    this.interactiveRandom.setSeed(Math.imul(seed, 0x1234567) >>> 0);
  }

  /** Chance16 — true with probability a/b, consuming one random number. */
  chance16(a: number, b: number): boolean {
    return chance16I(a, b, this.random.next());
  }

  /** Save both randomizer states (upstream SaveRandomSeeds). */
  saveSeeds(): { random: [number, number]; interactive: [number, number] } {
    return {
      random: [this.random.state[0], this.random.state[1]],
      interactive: [this.interactiveRandom.state[0], this.interactiveRandom.state[1]],
    };
  }

  /** Restore both randomizer states (upstream RestoreRandomSeeds). */
  restoreSeeds(saved: { random: [number, number]; interactive: [number, number] }): void {
    this.random.state = [saved.random[0], saved.random[1]];
    this.interactiveRandom.state = [saved.interactive[0], saved.interactive[1]];
  }
}
