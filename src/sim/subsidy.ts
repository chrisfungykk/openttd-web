/**
 * Subsidies — P9c (+ K4 town/passenger variants). Offers a cargo route
 * (source → destination) for a limited time; the first company to run the
 * route gets it awarded and earns a payment bonus for a fixed period.
 * Deterministic, opt-in, with its own RNG stream (like disasters) so it
 * never perturbs the shared game RNG / existing fixtures.
 *
 * Scope: industry→industry cargo subsidies were the P9c baseline. K4 adds
 * the town→town passenger variant and the town-as-source cargo variant,
 * gated behind `subsidyVariantsEnabled` (off ⇒ byte-identical to the P9c
 * industry-only cadence). Award matching and the payment multiplier are
 * exact; the town-cargo-radius house scan and per-cargo percent-transported
 * throttle (subsidy.cpp:245-246/276/314/354) are not modelled — callers
 * supply produced/accepted cargo lists directly, same simplification the
 * P9c industry variant already made.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/subsidy_base.h:54-59 (lifecycle + population/pct constants)
 *   src/subsidy.cpp:236-261 (FindSubsidyPassengerRoute — town↔town)
 *   src/subsidy.cpp:270-317 (FindSubsidyTownCargoRoute — town source)
 *   src/subsidy.cpp:323-361 (FindSubsidyIndustryCargoRoute — industry source)
 *   src/subsidy.cpp:369-422 (FindSubsidyCargoDestination — 50/50 town/industry dest)
 *   src/subsidy.cpp:425-573 (monthly loop cadence + CheckSubsidised award)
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
/** Minimum town population for either end of a passenger subsidy (subsidy_base.h:55). */
export const SUBSIDY_PAX_MIN_POPULATION = 400;
/** Minimum town population to be a cargo-subsidy source (subsidy_base.h:56). */
export const SUBSIDY_CARGO_MIN_POPULATION = 900;
/** Above this already-served percentage, a route is not offered again (subsidy_base.h:57). */
export const SUBSIDY_MAX_PCT_TRANSPORTED = 42;

const SUBSIDY_SEED_SALT = 0x0050b51d;

/** Minimal industry view the subsidy system needs. */
export interface SubsidyIndustry {
  id: number;
  tile: number;
  produces: readonly string[];
  accepts: readonly string[];
}

/** Minimal town view the K4 subsidy variants need (subsidy.cpp:270-317/379-389). */
export interface SubsidyTown {
  id: number;
  tile: number;
  population: number;
  /** Cargo the town's houses produce, passenger cargo excluded (subsidy.cpp:288-290). */
  produces: readonly string[];
  /** Cargo the town's houses accept in meaningful quantity (subsidy.cpp:389: >= 8 units). */
  accepts: readonly string[];
}

export interface Subsidy {
  cargo: string;
  srcIndustry: number;
  dstIndustry: number;
  /** True when `srcIndustry`/`dstIndustry` above is actually a town id (K4). Absent/false = industry, the P9c shape. */
  srcIsTown?: boolean;
  dstIsTown?: boolean;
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
  /**
   * K4 opt-in guard: off by default, the monthly loop below is byte-identical
   * to the original P9c industry-only cadence (same `% 8` roll, same call).
   * Same shape as `IndustryManager.enableDynamicOpen` (industry.ts).
   */
  subsidyVariantsEnabled = false;

  constructor(gameSeed: number) {
    this.rng.setSeed((gameSeed ^ SUBSIDY_SEED_SALT) >>> 0);
  }

  enableSubsidyVariants(): void {
    this.subsidyVariantsEnabled = true;
  }

  /** Serialize offers/awards + the dedicated RNG state for save/load (P13b). */
  serialize(): { subsidies: Subsidy[]; rngState: [number, number]; variantsEnabled?: boolean | undefined } {
    return {
      subsidies: this.subsidies.map((s) => ({ ...s })),
      rngState: [this.rng.state[0], this.rng.state[1]],
      // Omit when false so a flag-off save is byte-identical to a pre-K4 save
      // (JSON.stringify drops undefined-valued properties).
      variantsEnabled: this.subsidyVariantsEnabled || undefined,
    };
  }
  restore(data: { subsidies: Subsidy[]; rngState: [number, number]; variantsEnabled?: boolean | undefined }): void {
    this.subsidies = data.subsidies.map((s) => ({ ...s }));
    this.rng.state = [data.rngState[0] >>> 0, data.rngState[1] >>> 0];
    this.subsidyVariantsEnabled = data.variantsEnabled ?? false;
  }

  private has(cargo: string, src: number, dst: number, srcIsTown = false, dstIsTown = false): boolean {
    return this.subsidies.some((s) => s.cargo === cargo && s.srcIndustry === src && s.dstIndustry === dst
      && !!s.srcIsTown === srcIsTown && !!s.dstIsTown === dstIsTown);
  }

  /**
   * Monthly tick: expire offers/awards, then try to create a new offer.
   * `distance` is Manhattan tile distance. With variants off this is the
   * original P9c industry-only ~1/8 roll, untouched. With variants on, it's
   * upstream's real 3-way split (subsidy.cpp:469-492): `RandomRange(16)` —
   * <2 (1/8) passenger, ==2 (1/16) town-cargo, ==3 (1/16) industry-cargo.
   */
  monthlyLoop(
    industries: readonly SubsidyIndustry[],
    distance: (a: number, b: number) => number,
    towns: readonly SubsidyTown[] = [],
    passengerCargoes: readonly string[] = [],
  ): void {
    for (const s of this.subsidies) s.remaining--;
    for (const s of this.subsidies) if (s.remaining <= 0) this.onEvent?.('expire', s);
    this.subsidies = this.subsidies.filter((s) => s.remaining > 0);

    if (!this.subsidyVariantsEnabled) {
      // Upstream rolls passenger (1/8) + town-cargo (1/16) + industry-cargo (1/16);
      // we model the industry-cargo offer at the same ~1/8 cadence.
      if (this.rng.next() % 8 === 0) this.tryCreateIndustryRoute(industries, distance);
      return;
    }

    const roll = this.rng.next() % 16;
    if (roll < 2) {
      if (passengerCargoes.length > 0) this.tryCreatePassengerRoute(towns, distance, passengerCargoes);
    } else if (roll === 2) {
      this.tryCreateTownCargoRoute(industries, towns, distance);
    } else if (roll === 3) {
      this.tryCreateIndustryRoute(industries, distance);
    }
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

  /** FindSubsidyPassengerRoute (subsidy.cpp:236-261): town↔town, passenger cargo only. */
  private tryCreatePassengerRoute(
    towns: readonly SubsidyTown[],
    distance: (a: number, b: number) => number,
    passengerCargoes: readonly string[],
  ): void {
    if (towns.length === 0) return;
    const cargo = passengerCargoes[this.rng.next() % passengerCargoes.length]!;
    for (let attempt = 0; attempt < 16; attempt++) {
      const src = towns[this.rng.next() % towns.length]!;
      if (src.population < SUBSIDY_PAX_MIN_POPULATION) continue;
      const dst = towns[this.rng.next() % towns.length]!;
      if (dst.id === src.id || dst.population < SUBSIDY_PAX_MIN_POPULATION) continue;
      if (distance(src.tile, dst.tile) > SUBSIDY_MAX_DISTANCE) continue;
      if (this.has(cargo, src.id, dst.id, true, true)) continue;
      const s: Subsidy = {
        cargo, srcIndustry: src.id, dstIndustry: dst.id, srcIsTown: true, dstIsTown: true,
        awarded: false, remaining: SUBSIDY_OFFER_MONTHS,
      };
      this.subsidies.push(s);
      this.onEvent?.('offer', s);
      return;
    }
  }

  /** FindSubsidyTownCargoRoute (subsidy.cpp:270-317): town source, town-or-industry destination. */
  private tryCreateTownCargoRoute(
    industries: readonly SubsidyIndustry[],
    towns: readonly SubsidyTown[],
    distance: (a: number, b: number) => number,
  ): void {
    if (towns.length === 0) return;
    for (let attempt = 0; attempt < 16; attempt++) {
      const src = towns[this.rng.next() % towns.length]!;
      if (src.population < SUBSIDY_CARGO_MIN_POPULATION) continue;
      if (src.produces.length === 0) continue;
      const cargo = src.produces[this.rng.next() % src.produces.length]!;
      if (this.findDestination(cargo, src.id, src.tile, true, industries, towns, distance)) return;
    }
  }

  /**
   * FindSubsidyCargoDestination (subsidy.cpp:369-422): a coin-flip decides
   * whether the destination is a town or an industry (`Chance16(1, 2)`).
   */
  private findDestination(
    cargo: string,
    srcId: number,
    srcTile: number,
    srcIsTown: boolean,
    industries: readonly SubsidyIndustry[],
    towns: readonly SubsidyTown[],
    distance: (a: number, b: number) => number,
  ): boolean {
    const wantTown = this.rng.next() % 2 === 0; // Chance16(1, 2) (subsidy.cpp:372)
    let dstId: number;
    let dstTile: number;
    const dstIsTown = wantTown;
    if (wantTown) {
      if (towns.length === 0) return false;
      const dst = towns[this.rng.next() % towns.length]!;
      if (!dst.accepts.includes(cargo)) return false;
      dstId = dst.id;
      dstTile = dst.tile;
    } else {
      if (industries.length === 0) return false;
      const dst = industries[this.rng.next() % industries.length]!;
      if (!dst.accepts.includes(cargo)) return false;
      dstId = dst.id;
      dstTile = dst.tile;
    }
    if (srcIsTown === dstIsTown && srcId === dstId) return false;
    if (distance(srcTile, dstTile) > SUBSIDY_MAX_DISTANCE) return false;
    if (this.has(cargo, srcId, dstId, srcIsTown, dstIsTown)) return false;
    const s: Subsidy = {
      cargo, srcIndustry: srcId, dstIndustry: dstId, srcIsTown, dstIsTown,
      awarded: false, remaining: SUBSIDY_OFFER_MONTHS,
    };
    this.subsidies.push(s);
    this.onEvent?.('offer', s);
    return true;
  }

  /**
   * CheckSubsidised (subsidy.cpp:507-573): on a delivery, award any open subsidy
   * whose cargo + source + destination match (a source-side and destination-side
   * industry/town lie in the respective station catchments), then return the
   * payment multiplier for this delivery (×3 if the route is awarded, else ×1).
   */
  onDelivery(
    cargo: string,
    srcHasIndustry: (industryId: number) => boolean,
    dstHasIndustry: (industryId: number) => boolean,
    srcHasTown: (townId: number) => boolean = () => false,
    dstHasTown: (townId: number) => boolean = () => false,
  ): number {
    let multiplier = 1;
    for (const s of this.subsidies) {
      if (s.cargo !== cargo) continue;
      const srcMatch = s.srcIsTown ? srcHasTown(s.srcIndustry) : srcHasIndustry(s.srcIndustry);
      const dstMatch = s.dstIsTown ? dstHasTown(s.dstIndustry) : dstHasIndustry(s.dstIndustry);
      if (!srcMatch || !dstMatch) continue;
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
