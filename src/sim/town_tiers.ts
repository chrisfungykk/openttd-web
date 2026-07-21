/**
 * "New Towns" tier + service-growth model (T2).
 *
 * NON-UPSTREAM fan design. Adapted from the energetic2 "New Towns" wiki essay —
 * an alpha proposal (2010) that was never implemented in OpenTTD. Opt-in and
 * kept strictly separate from the vanilla-faithful T1 town model: this file adds
 * a population→tier label and a growth bonus tied to how much of a town's cargo
 * actually gets transported. Pure integer functions; **zero RNG** (counters only).
 *
 * Essay: https://wiki.openttd.org/en/Archive/Community/New%20Towns
 */

export enum TownTier {
  Settlement = 0,
  Village = 1,
  Town = 2,
  City = 3,
  Metropolis = 4,
}

export const TIER_NAMES: readonly string[] = ['Settlement', 'Village', 'Town', 'City', 'Metropolis'];

/** Population → tier (essay thresholds). */
export function townTier(pop: number): TownTier {
  if (pop < 250) return TownTier.Settlement;
  if (pop < 750) return TownTier.Village;
  if (pop < 1500) return TownTier.Town;
  if (pop < 5000) return TownTier.City;
  return TownTier.Metropolis;
}

export function tierName(pop: number): string {
  return TIER_NAMES[townTier(pop)]!;
}

/**
 * Growth-rate multiplier as a percent, from the cargo units the town's houses
 * had transported away last month. Fewer growth-rate ticks = faster growth, so a
 * well-served town returns a smaller percent (down to 50% = double pace). Staged
 * table (fan design — tune freely; not upstream).
 */
export function serviceGrowthBonus(servedLastMonth: number): number {
  if (servedLastMonth <= 0) return 100; // unserved → vanilla pace
  if (servedLastMonth < 10) return 90;
  if (servedLastMonth < 50) return 75;
  if (servedLastMonth < 200) return 60;
  return 50; // well-served → 2× pace
}

/** Apply the service bonus to a growth-rate counter (integer percent scale). */
export function applyServiceBonus(growthRate: number, servedLastMonth: number): number {
  return Math.trunc((growthRate * serviceGrowthBonus(servedLastMonth)) / 100);
}
