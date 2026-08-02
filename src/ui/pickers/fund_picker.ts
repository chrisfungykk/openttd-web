/**
 * Fund-industry + found-town picker models (U3, spec 49 §6-§7) — pure.
 *
 * Fund industry: `industry_gui.cpp:520-600` (the list + info panel + FUND
 * button) with the cost from `industry_cmd.cpp:3203-3208`.
 * Found town: `town_gui.cpp:1090-1290` (size / city / layout) with the initial
 * size from `town_cmd.cpp:2090-2093` and the price from `:2232-2240`.
 */

// N1 (spec 79 §1): a spec's cargo may be named by role and resolved per climate.
import { resolveCargo, type Landscape } from '../../sim/data/cargo';

/**
 * The climate the info panel resolves against. Re-exported so `pix/` can name
 * it without importing a sim internal (the pix layer is presentation-only).
 */
export type FundClimate = Landscape;

// ---- fund industry (spec 49 §6) ----------------------------------------

/** The industry facts the window needs (a projection of `INDUSTRY_SPECS`). */
export interface FundableSpec {
  id: string;
  name: string;
  /** `cost_multiplier`. */
  costMultiplier: number;
  /** `appearCreation[landscape]` — 0 means it cannot exist in this climate. */
  appearCreation: readonly number[];
  accepts: readonly string[];
  produces: readonly { cargo: string }[];
}

export interface FundCandidate {
  id: string;
  name: string;
  /** Construction cost in money units. */
  cost: number;
}

/**
 * `IndustrySpec::GetConstructionCost` (industry_cmd.cpp:3203-3208):
 * `(_price[PR_BUILD_INDUSTRY] * cost_multiplier) >> 8`. The raw-industry price
 * base only applies under `raw_industry_construction == 1`, a setting we do not
 * model (spec 49 §8), so the one base is always used.
 */
export function industryConstructionCost(
  costMultiplier: number,
  buildIndustryPrice: number,
): number {
  return (buildIndustryPrice * costMultiplier) >> 8;
}

/**
 * The industries fundable in this climate, with their costs. An industry whose
 * `appearCreation` weight is 0 for the current landscape cannot appear there, so
 * it is not offered.
 */
export function fundCandidates(
  specs: readonly FundableSpec[],
  landscape: number,
  buildIndustryPrice: number,
): FundCandidate[] {
  return specs
    .filter((s) => (s.appearCreation[landscape] ?? 0) > 0)
    .map((s) => ({
      id: s.id,
      name: s.name,
      cost: industryConstructionCost(s.costMultiplier, buildIndustryPrice),
    }));
}

/**
 * Info-panel lines for the selected industry (industry_gui.cpp:555-575).
 *
 * N1 (spec 79 §1): a spec may name a cargo by role (`mixed:grain`), so the
 * lines resolve against the map's climate — the panel says "wheat" on an arctic
 * map, not the placeholder. A cargo the climate does not carry drops out.
 */
export function fundInfoLines(
  spec: FundableSpec | undefined,
  cost: number,
  money = (n: number): string => `£${n.toLocaleString()}`,
  climate: Landscape = 'temperate',
): string[] {
  if (!spec) return ['(select an industry)'];
  const resolve = (ids: readonly string[]): string[] =>
    ids.flatMap((id) => {
      const c = resolveCargo(id, climate);
      return c === null ? [] : [c];
    });
  const acceptList = resolve(spec.accepts);
  const produceList = resolve(spec.produces.map((p) => p.cargo));
  const accepts = acceptList.length > 0 ? acceptList.join(', ') : 'Nothing';
  const produces = produceList.length > 0 ? produceList.join(', ') : 'Nothing';
  return [
    spec.name,
    `Cost: ${money(cost)}`,
    `Requires: ${accepts}`,
    `Produces: ${produces}`,
  ];
}

// ---- found town (spec 49 §7) -------------------------------------------

/** `TownSize` (town_type.h:22-27). */
export enum TownSize {
  Small = 0,
  Medium = 1,
  Large = 2,
  Random = 3,
}

/** `TownLayout` (town_type.h:82-88). */
export enum TownLayout {
  Original = 0,
  BetterRoads = 1,
  Grid2x2 = 2,
  Grid3x3 = 3,
  Random = 4,
}

export const TOWN_SIZE_LABELS = ['Small', 'Medium', 'Large', 'Random'] as const;
export const TOWN_LAYOUT_LABELS = [
  'Original', 'Better roads', '2×2 grid', '3×3 grid', 'Random',
] as const;

export interface FoundTownState {
  size: TownSize;
  city: boolean;
  layout: TownLayout;
}

export function defaultFoundTown(): FoundTownState {
  return { size: TownSize.Medium, city: false, layout: TownLayout.Original };
}

/**
 * `price_mult[city][size]` (town_cmd.cpp:2232-2236). Cost is
 * `_price[PR_BUILD_TOWN] * mult`.
 */
export const TOWN_PRICE_MULT: readonly (readonly number[])[] = [
  [15, 25, 40, 25], // town
  [20, 35, 55, 35], // city
];

export function foundTownCost(s: FoundTownState, buildTownPrice: number): number {
  return buildTownPrice * (TOWN_PRICE_MULT[s.city ? 1 : 0]![s.size] ?? 25);
}

/**
 * Initial house count (town_cmd.cpp:2090-2093). `TSZ_RANDOM` draws
 * `(rand & 0xF) + 8`; a city multiplies by `initial_city_size`.
 */
export function initialHouses(
  size: TownSize,
  city: boolean,
  rand: number,
  initialCitySize: number,
): number {
  let x = size === TownSize.Random ? (rand & 0xf) + 8 : size * 16 + 3;
  if (city) x *= initialCitySize;
  return x;
}

/** Grow passes run after seeding: `x * 4` (town_cmd.cpp:2098-2101). */
export function initialGrowPasses(houses: number): number {
  return houses * 4;
}

/**
 * Player restrictions outside the editor (town_cmd.cpp:2205-2211): no LARGE
 * town, and no random location. Returns an error string, or null when allowed.
 */
export function foundTownError(s: FoundTownState, editor: boolean): string | null {
  if (editor) return null;
  if (s.size === TownSize.Large) return 'Cannot found a large town';
  return null;
}

/** Whether a size button is selectable for this player (see above). */
export function sizeAvailable(size: TownSize, editor: boolean): boolean {
  return editor || size !== TownSize.Large;
}
