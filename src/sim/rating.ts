/**
 * Company performance rating + company value — P12b (deterministic core).
 *
 * Exact port of the scoring formulas as pure integer functions; assembling the
 * live per-quarter stats (economy history + per-vehicle profit) is the follow-up
 * wiring (P12c — needs a quarterly income/expense/delivery ledger).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/economy.cpp:91-102  (_score_info[needed, score] table)
 *   src/economy.cpp:202-315 (UpdateCompanyRatingAndValue — component accumulation)
 *   src/economy.cpp:115-159 (CalculateCompanyAssetValue + CalculateCompanyValue)
 *   src/economy_type.h:61-83 (ScoreID enum, SCORE_MAX)
 */

/** Max total performance score (economy_type.h:83). */
export const SCORE_MAX = 1000;

/** Per-component `{ needed, score }` from _score_info[] (economy.cpp:91-102). */
export const SCORE_INFO = {
  vehicles: { needed: 120, score: 100 },
  stations: { needed: 80, score: 100 },
  minProfit: { needed: 10000, score: 100 },
  minIncome: { needed: 50000, score: 50 },
  maxIncome: { needed: 100000, score: 100 },
  delivered: { needed: 40000, score: 400 },
  cargo: { needed: 8, score: 50 },
  money: { needed: 10000000, score: 50 },
  loan: { needed: 250000, score: 50 },
} as const;

export type ScoreKey = keyof typeof SCORE_INFO;

/** Raw component inputs for a company (see upstream _score_part[]). */
export interface ScoreStats {
  /** Primary vehicles with profit_last_year > 0. */
  vehicles: number;
  /** Station facilities loaded/unloaded within the last 20 days. */
  stations: number;
  /** Min profit among vehicles older than 2 years (already >>8). */
  minProfit: number;
  /** Min quarterly (income + expenses) over the last ≤12 quarters. */
  minIncome: number;
  /** Max quarterly (income + expenses) over the last ≤12 quarters. */
  maxIncome: number;
  /** Sum of delivered cargo over the last ≤4 quarters. */
  delivered: number;
  /** Distinct cargo types delivered this quarter. */
  cargoTypes: number;
  /** Current money. */
  money: number;
  /** Current loan. */
  loan: number;
}

export interface RatingResult {
  /** Normalised 0..1000 performance score. */
  total: number;
  /** Points earned per component. */
  parts: Record<ScoreKey, number>;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** One component's points: Clamp(value, 0, needed) × score / needed (truncated). */
function componentScore(value: number, def: { needed: number; score: number }): number {
  return Math.trunc((clamp(value, 0, def.needed) * def.score) / def.needed);
}

/**
 * UpdateCompanyRatingAndValue (economy.cpp:287-305): score each component and sum.
 * The loan component uses `needed - loan`; money counts only when positive. The
 * upstream normalisation `score * SCORE_MAX / total_score` is a no-op here because
 * the component weights already sum to 1000.
 */
export function performanceRating(s: ScoreStats): RatingResult {
  const parts: Record<ScoreKey, number> = {
    vehicles: componentScore(s.vehicles, SCORE_INFO.vehicles),
    stations: componentScore(s.stations, SCORE_INFO.stations),
    minProfit: componentScore(s.minProfit, SCORE_INFO.minProfit),
    minIncome: componentScore(s.minIncome, SCORE_INFO.minIncome),
    maxIncome: componentScore(s.maxIncome, SCORE_INFO.maxIncome),
    delivered: componentScore(s.delivered, SCORE_INFO.delivered),
    cargo: componentScore(s.cargoTypes, SCORE_INFO.cargo),
    money: componentScore(s.money > 0 ? s.money : 0, SCORE_INFO.money),
    loan: componentScore(SCORE_INFO.loan.needed - s.loan, SCORE_INFO.loan),
  };

  let score = 0;
  let totalScore = 0;
  for (const k of Object.keys(parts) as ScoreKey[]) {
    score += parts[k];
    totalScore += SCORE_INFO[k].score;
  }
  if (totalScore !== SCORE_MAX) score = Math.trunc((score * SCORE_MAX) / totalScore);
  return { total: score, parts };
}

/**
 * CalculateCompanyAssetValue (economy.cpp:115-139): station facilities +
 * depreciated vehicle values. `stationValuePrice` = price(PR_STATION_VALUE);
 * `vehicleValues` = each owned primary vehicle's current value.
 */
export function companyAssetValue(
  numStations: number,
  stationValuePrice: number,
  vehicleValues: readonly number[],
): number {
  let value = numStations * stationValuePrice * 25;
  for (const v of vehicleValues) value += (v * 3) >> 1;
  return value;
}

/**
 * CalculateCompanyValue (economy.cpp:150-159): asset value − loan + money, min 1.
 */
export function companyValue(assetValue: number, money: number, loan: number): number {
  return Math.max(assetValue - loan + money, 1);
}
