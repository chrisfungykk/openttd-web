/**
 * Disasters — P17c. Deterministic scheduler + year-gated type selection + coal-mine
 * subsidence draws. Spec: docs/spec/21-disasters.md.
 * Upstream: ref/openttd @ 15.3, src/disaster_vehicle.cpp:883-954.
 *
 * Owns a dedicated Randomizer (seeded from the game seed) and is opt-in — not run in
 * Simulation.tick — so it does not perturb the shared game RNG / existing fixtures.
 * Per-disaster moving-vehicle FSMs + live wiring are follow-ups.
 */

import { Randomizer } from './random';

export interface DisasterType {
  name: string;
  minYear: number;
  maxYear: number;
}

/** disaster_vehicle.cpp:915-924. */
export const DISASTER_TYPES: readonly DisasterType[] = [
  { name: 'zeppeliner', minYear: 1930, maxYear: 1955 },
  { name: 'smallUfo', minYear: 1940, maxYear: 1970 },
  { name: 'airplane', minYear: 1960, maxYear: 1990 },
  { name: 'helicopter', minYear: 1970, maxYear: 2000 },
  { name: 'bigUfo', minYear: 2000, maxYear: 2100 },
  { name: 'smallSubmarine', minYear: 1940, maxYear: 1965 },
  { name: 'bigSubmarine', minYear: 1975, maxYear: 2010 },
  { name: 'coalMine', minYear: 1950, maxYear: 1985 },
];

/** Base of the disaster delay (disaster_vehicle.cpp:944). */
export const DISASTER_DELAY_BASE = 730;

/** Types available in a given year (minYear ≤ year < maxYear). */
export function availableDisasters(year: number): DisasterType[] {
  return DISASTER_TYPES.filter((d) => year >= d.minYear && year < d.maxYear);
}

export class DisasterManager {
  /** Days until the next disaster check. */
  delay: number;

  constructor(private readonly rng: Randomizer) {
    this.delay = this.rollDelay();
  }

  /** (Random() & 0x1FF) + 730 (disaster_vehicle.cpp:944). */
  rollDelay(): number {
    return (this.rng.next() & 0x1ff) + DISASTER_DELAY_BASE;
  }

  /**
   * Advance one game day. When the delay expires it is rerolled and — if enabled —
   * a year-appropriate disaster is chosen and returned (else null).
   */
  dailyLoop(year: number, enabled: boolean): DisasterType | null {
    if (--this.delay > 0) return null;
    this.delay = this.rollDelay();
    if (!enabled) return null;
    const avail = availableDisasters(year);
    if (avail.length === 0) return null;
    return avail[this.rng.nextRange(avail.length)] ?? null;
  }
}

/**
 * Coal-mine subsidence selection (disaster_vehicle.cpp:885-895): pick a subsidence-capable
 * industry + a diagonal direction. The 30-tile crater clear is applied by the caller.
 */
export function pickSubsidence(
  candidates: readonly number[],
  rng: Randomizer,
): { industryId: number; dir: number } | null {
  const index = rng.next() & 0xf; // GB(Random(), 0, 4)
  const dir = rng.next() & 0x3; // GB(Random(), 0, 2)
  if (candidates.length === 0) return null;
  return { industryId: candidates[index % candidates.length]!, dir };
}
