/**
 * Worldgen option model (U5, spec 51 §4) — pure.
 *
 * Ports the town/industry density tables and the map-size scaler:
 *   `_num_towns` / `_num_inds`      genworld_gui.cpp:389-390
 *   `num_initial_towns`             town_cmd.cpp:2434
 *   `numof_industry_table`          industry_cmd.cpp:2360-2368
 *   `Map::ScaleBySize`              map_func.h:340-345
 */

/** `_num_towns` (genworld_gui.cpp:389). */
export const TOWN_DENSITY_LABELS: readonly string[] = [
  'Very low', 'Low', 'Normal', 'High', 'Custom',
];

/** `_num_inds` (genworld_gui.cpp:390). */
export const INDUSTRY_DENSITY_LABELS: readonly string[] = [
  'Funding only', 'Minimal', 'Very low', 'Low', 'Normal', 'High', 'Custom',
];

/** `num_initial_towns[4]` (town_cmd.cpp:2434). */
export const NUM_INITIAL_TOWNS: readonly number[] = [5, 11, 23, 46];

/** `numof_industry_table` (industry_cmd.cpp:2360-2368). */
export const NUMOF_INDUSTRY_TABLE: readonly number[] = [0, 0, 10, 25, 55, 80, 0];

/** `ID_FUND_ONLY` — no industries are generated at all. */
export const ID_FUND_ONLY = 0;
/** `ID_CUSTOM` — a player-entered count (needs a text field; spec 51 §5). */
export const ID_CUSTOM = 6;
/** `CUSTOM_TOWN_NUMBER_DIFFICULTY` — likewise. */
export const TOWN_CUSTOM = 4;

const ceilDiv = (a: number, b: number): number => Math.ceil(a / b);

/**
 * `Map::ScaleBySize` (map_func.h:340-345):
 * `CeilDiv(n << (LogX + LogY - 12), 1 << 4)`.
 *
 * The `-12` keeps the shift from overflowing for large `n`, and is safe because
 * the minimum map is 64×64 (LogX+LogY = 12). At 64² that is `CeilDiv(n, 16)`,
 * at 256² it is `n`, at 512² it is `4n`.
 */
export function scaleBySize(n: number, logX: number, logY: number): number {
  const shift = logX + logY - 12;
  const scaled = shift >= 0 ? n * 2 ** shift : n / 2 ** -shift;
  return ceilDiv(scaled, 1 << 4);
}

/** log2 of a power-of-two map dimension. */
export function logOf(size: number): number {
  return Math.round(Math.log2(size));
}

/**
 * `GetDefaultTownsForMapSize` (town_cmd.cpp:2432-2439) for a preset density.
 * `GenerateTowns` adds `Random() & 7` and a land-proportion scale on top
 * (`:2457`); we generate from an explicit count, so the caller decides whether
 * to add the jitter — the landing shows (and requests) this exact number.
 */
export function townsForDensity(density: number, sizeX: number, sizeY: number): number {
  const base = NUM_INITIAL_TOWNS[density];
  if (base === undefined) return 0; // custom — needs a text field (spec 51 §5)
  return Math.max(1, scaleBySize(base, logOf(sizeX), logOf(sizeY)));
}

/**
 * `GetNumberOfIndustries` (industry_cmd.cpp:2360-2376). `ID_FUND_ONLY` and
 * `ID_MINIMAL` both table to 0 — the first means "none, ever", the second is
 * upstream's "a handful, placed by the rarer path" which our generator treats
 * as none as well.
 */
export function industriesForDensity(
  density: number, sizeX: number, sizeY: number,
): number {
  const base = NUMOF_INDUSTRY_TABLE[density];
  if (base === undefined || base === 0) return 0;
  return scaleBySize(base, logOf(sizeX), logOf(sizeY));
}

/** Our date model's usable range (spec 51 §4). */
export const MIN_START_YEAR = 1920;
export const MAX_START_YEAR = 2500;

/** The start-date stepper (genworld_gui.cpp:732), clamped. */
export function stepStartYear(year: number, delta: number): number {
  return Math.min(Math.max(year + delta, MIN_START_YEAR), MAX_START_YEAR);
}

/** Everything the landing collects beyond seed / size / landscape / tier. */
export interface WorldgenOptions {
  townDensity: number;
  industryDensity: number;
  startYear: number;
}

export function defaultWorldgenOptions(): WorldgenOptions {
  // Upstream's defaults: number_towns = normal (2), industry_density = normal
  // (4), starting_year = 1950 (table/settings/*.ini).
  return { townDensity: 2, industryDensity: 4, startYear: 1950 };
}

/** Summary line for the landing, e.g. `23 towns · 55 industries · 1950`. */
export function worldgenSummary(
  o: WorldgenOptions, sizeX: number, sizeY: number,
): string {
  const towns = townsForDensity(o.townDensity, sizeX, sizeY);
  const inds = industriesForDensity(o.industryDensity, sizeX, sizeY);
  return `${towns} towns · ${inds === 0 ? 'no' : inds} industries · ${o.startYear}`;
}
