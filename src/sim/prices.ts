/**
 * Price bases + RecomputePrices port.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/table/pricebase.h (base values)
 *   src/economy.cpp:742-800 (RecomputePrices)
 * Spec: docs/spec/03-terraform.md
 *
 * Money is plain number ≤2^53 (ADR-0003). Inflation is 16.16 fixed point,
 * initial 1<<16 (economy.cpp:936).
 */

/** Price indices (subset; grows per phase). Values = base start_price. */
export const PRICE_BASE = {
  terraform: 250, // pricebase.h:32
  clearGrass: 20, // :33
  clearRough: 40, // :34
  clearRocks: 200, // :35
  clearFields: 500, // :36
  clearTrees: 20, // :37
  clearWater: 10000, // :45
  buildTrees: 20, // :31
  buildRail: 100, // :12
  clearRail: -70, // :38
  buildBridge: 275, // :15
  buildDepotTrain: 600, // :16
  buildTunnel: 450, // :19
  buildFoundation: 250, // :68
  buildRoad: 95, // :13
  clearRoadPiece: 40, // :52 PR_CLEAR_ROAD
  buildDepotRoad: 500, // :17
  // U3 (spec 49 §6-§7): the fund-industry / found-town bases.
  buildIndustry: 1000000, // :59 PR_BUILD_INDUSTRY
  buildTown: 1000000, // :70 PR_BUILD_TOWN
} as const;

export type PriceKey = keyof typeof PRICE_BASE;

export class Prices {
  /** 16.16 fixed-point inflation factor (economy.cpp:936). */
  inflationPrices = 1 << 16;
  /** difficulty.construction_cost: 0=low(def) 1=medium 2=high. */
  constructionCost = 0;

  private computed = new Map<PriceKey, number>();

  constructor() {
    this.recompute();
  }

  /** economy.cpp:742-800. */
  recompute(): void {
    const mod = [6, 8, 9][this.constructionCost]!;
    for (const key of Object.keys(PRICE_BASE) as PriceKey[]) {
      const base = PRICE_BASE[key];
      let price = base * mod;
      price = price * this.inflationPrices;
      // shift = price_base_multiplier(0) - 16 - 3 = -19 → price >>= 19.
      // C++ >> on int64 is arithmetic (floors); result exceeds 32-bit range
      // so emulate with floor division (exact for |price| < 2^53).
      price = Math.floor(price / (1 << 19));
      if (price === 0) price = Math.min(Math.max(base, -1), 1);
      this.computed.set(key, price);
    }
  }

  get(key: PriceKey): number {
    return this.computed.get(key)!;
  }

  /**
   * Compute a price from a raw base value (for bases not in PRICE_BASE,
   * e.g. vehicle purchase/running bases). Same pipeline as recompute().
   * @param category 'construction' (difficulty ×6/8/9) or 'running'
   *   (vehicle_costs ×6/8/9 — same default table).
   */
  computeBase(base: number, _category: 'construction' | 'running' = 'construction'): number {
    const mod = [6, 8, 9][this.constructionCost]!;
    let price = base * mod;
    price = price * this.inflationPrices;
    price = Math.floor(price / (1 << 19));
    if (price === 0) price = Math.min(Math.max(base, -1), 1);
    return price;
  }
}
