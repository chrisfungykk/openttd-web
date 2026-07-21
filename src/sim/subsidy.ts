/**
 * Subsidies — P9c. Offers a cargo route (source → destination) for a limited time;
 * the first company to run the route gets it awarded and earns a payment bonus for
 * a fixed period. Deterministic, opt-in, with its own RNG stream (like disasters)
 * so it never perturbs the shared game RNG / existing fixtures.
 *
 * Scope: industry→industry cargo subsidies (the town/passenger offer variants +
 * exact per-type monthly cadence are documented refinements). Award matching and
 * the payment multiplier are exact.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/subsidy_base.h:54-59 (lifecycle constants)
 *   src/subsidy.cpp:323-422 (industry cargo route + destination selection)
 *   src/subsidy.cpp:425-573 (monthly loop + CheckSubsidised award)
 *   src/economy.cpp:1125-1132 (payment multiplier)
 */

import { Randomizer } from './random';

/** How long an unclaimed offer stays open (subsidy_base.h:54). */
export const SUBSIDY_OFFER_MONTHS = 12;
/** Max Manhattan distance source↔destination (subsidy_base.h:58). */
export const SUBSIDY_MAX_DISTANCE = 70;
/** Awarded duration: subsidy_duration(1) × MONTHS_IN_YEAR (subsidy.cpp:74). */
export const SUBSIDY_AWARD_MONTHS = 12;
/** Payment multiplier for an awarded route (subsidy_multiplier default 2 → ×3; economy.cpp:1128). */
export const SUBSIDY_MULTIPLIER = 3;

const SUBSIDY_SEED_SALT = 0x0050b51d;

/** Minimal industry view the subsidy system needs. */
export interface SubsidyIndustry {
  id: number;
  tile: number;
  produces: readonly string[];
  accepts: readonly string[];
}

export interface Subsidy {
  cargo: string;
  srcIndustry: number;
  dstIndustry: number;
  /** Awarded to a company (true) or still an open offer (false). */
  awarded: boolean;
  /** Months remaining before the offer expires / the award ends. */
  remaining: number;
}

export class SubsidyManager {
  subsidies: Subsidy[] = [];
  private rng = new Randomizer();
  /** Optional news hook (P17e): offer created / awarded / expired. */
  onEvent: ((kind: 'offer' | 'award' | 'expire', s: Subsidy) => void) | null = null;

  constructor(gameSeed: number) {
    this.rng.setSeed((gameSeed ^ SUBSIDY_SEED_SALT) >>> 0);
  }

  /** Serialize offers/awards + the dedicated RNG state for save/load (P13b). */
  serialize(): { subsidies: Subsidy[]; rngState: [number, number] } {
    return {
      subsidies: this.subsidies.map((s) => ({ ...s })),
      rngState: [this.rng.state[0], this.rng.state[1]],
    };
  }
  restore(data: { subsidies: Subsidy[]; rngState: [number, number] }): void {
    this.subsidies = data.subsidies.map((s) => ({ ...s }));
    this.rng.state = [data.rngState[0] >>> 0, data.rngState[1] >>> 0];
  }

  private has(cargo: string, src: number, dst: number): boolean {
    return this.subsidies.some((s) => s.cargo === cargo && s.srcIndustry === src && s.dstIndustry === dst);
  }

  /**
   * Monthly tick: expire offers/awards, then (with the upstream ~1/8 industry-cargo
   * chance) try to create a new offer. `distance` is Manhattan tile distance.
   */
  monthlyLoop(industries: readonly SubsidyIndustry[], distance: (a: number, b: number) => number): void {
    for (const s of this.subsidies) s.remaining--;
    for (const s of this.subsidies) if (s.remaining <= 0) this.onEvent?.('expire', s);
    this.subsidies = this.subsidies.filter((s) => s.remaining > 0);

    // Upstream rolls passenger (1/8) + town-cargo (1/16) + industry-cargo (1/16);
    // we model the industry-cargo offer at the same ~1/8 cadence.
    if (this.rng.next() % 8 === 0) this.tryCreateIndustryRoute(industries, distance);
  }

  private tryCreateIndustryRoute(
    industries: readonly SubsidyIndustry[],
    distance: (a: number, b: number) => number,
  ): void {
    if (industries.length === 0) return;
    for (let attempt = 0; attempt < 16; attempt++) {
      const src = industries[this.rng.next() % industries.length]!;
      if (src.produces.length === 0) continue;
      const cargo = src.produces[this.rng.next() % src.produces.length]!;
      const dst = industries[this.rng.next() % industries.length]!;
      if (dst.id === src.id || !dst.accepts.includes(cargo)) continue;
      if (distance(src.tile, dst.tile) > SUBSIDY_MAX_DISTANCE) continue;
      if (this.has(cargo, src.id, dst.id)) continue;
      const s: Subsidy = { cargo, srcIndustry: src.id, dstIndustry: dst.id, awarded: false, remaining: SUBSIDY_OFFER_MONTHS };
      this.subsidies.push(s);
      this.onEvent?.('offer', s);
      return;
    }
  }

  /**
   * CheckSubsidised (subsidy.cpp:507-573): on a delivery, award any open subsidy
   * whose cargo + source + destination match (a source-side and destination-side
   * industry lie in the respective station catchments), then return the payment
   * multiplier for this delivery (×3 if the route is awarded, else ×1).
   */
  onDelivery(
    cargo: string,
    srcHasIndustry: (industryId: number) => boolean,
    dstHasIndustry: (industryId: number) => boolean,
  ): number {
    let multiplier = 1;
    for (const s of this.subsidies) {
      if (s.cargo !== cargo) continue;
      if (!srcHasIndustry(s.srcIndustry) || !dstHasIndustry(s.dstIndustry)) continue;
      if (!s.awarded) {
        s.awarded = true;
        s.remaining = SUBSIDY_AWARD_MONTHS;
        this.onEvent?.('award', s);
      }
      multiplier = SUBSIDY_MULTIPLIER;
    }
    return multiplier;
  }
}
