/**
 * NewGRF specs into live gameplay — Q3, spec 95. Pure, deterministic.
 *
 * N4 parsed feature 0x07 and N5 parsed 0x0A/0x09, and both recorded the same
 * deferral: nothing consults the result, so a GRF that redefines every house
 * in the game changes nothing. Q1 made those specs loadable, translated and
 * named; Q2 gave their tiles an animation frame. This is the layer that lets
 * them take effect — the weighted house pick, the override registry, and the
 * industry behaviours and multipliers our model flattened.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/town_cmd.cpp:2814-2936            (TryBuildTownHouse — the weighted pick)
 *   src/town_cmd.cpp:805-864              (AddAcceptedCargoOfHouse)
 *   src/house.h:140-144                   (GetTranslatedHouseID)
 *   src/newgrf_house.cpp:368-375,436-445  (house vars 0x61, 0x67)
 *   src/newgrf/newgrf_act0_houses.cpp:227-238 (prop 0x15, the override)
 *   src/industrytype.h:59-82              (IndustryBehaviour)
 *   src/industrytype.h:92-98,118          (tile layouts, input_cargo_multiplier)
 *   src/industry_cmd.cpp:1048-1141        (PlantFarmField, ChopLumberMillTrees)
 *   src/industry_cmd.cpp:1160-1231        (ProduceIndustryGoods)
 *   src/economy.cpp:1161                  (the multiplier applied)
 */

import { HouseZone, HZ_CLIMATE_MASK, HZ_ZONE_MASK } from './newgrf_houses';
import { OverrideManager } from './newgrf_load';

/* ================================================================== *
 * §1 — House selection
 * ================================================================== */

/**
 * Our `HOUSE_SPECS` climate letters ↔ upstream's `HouseZones` climate bits
 * (house.h:51-66, bits 11-15).
 *
 * The two representations have to meet somewhere, because one candidate list
 * now holds both original specs (letters) and GRF specs (a packed word). Note
 * arctic is **two** letters for one climate: `Aa` above the snow line and `Ab`
 * below, which is upstream's split and the reason `houseClimateBit` needs the
 * altitude, not just the landscape.
 */
export const CLIMATE_LETTER_BIT: Readonly<Record<string, number>> = {
  Aa: HouseZone.ClimateSubarcticAboveSnow, // 11
  T: HouseZone.ClimateTemperate, // 12
  Ab: HouseZone.ClimateSubarcticBelowSnow, // 13
  S: HouseZone.ClimateSubtropic, // 14
  Y: HouseZone.ClimateToyland, // 15
};

/**
 * The climate bit a candidate list is built against
 * (`TryBuildTownHouse`, town_cmd.cpp:2829-2834).
 *
 * `aboveSnowLine` only matters for arctic, and there it is decisive: an arctic
 * map has two different house rosters by altitude.
 */
export function houseClimateBit(landscape: string, aboveSnowLine = false): number {
  switch (landscape) {
    case 'arctic':
      return aboveSnowLine
        ? HouseZone.ClimateSubarcticAboveSnow
        : HouseZone.ClimateSubarcticBelowSnow;
    case 'tropic': return HouseZone.ClimateSubtropic;
    case 'toyland': return HouseZone.ClimateToyland;
    default: return HouseZone.ClimateTemperate;
  }
}

/** Does an original spec's climate-letter list cover this climate bit? */
export function lettersCoverClimate(letters: readonly string[], climateBit: number): boolean {
  return letters.some((l) => CLIMATE_LETTER_BIT[l] === climateBit);
}

/**
 * `hs.building_availability.All(zones)` (town_cmd.cpp:2846) — a spec is a
 * candidate only if it covers **both** the tile's zone and the map's climate.
 *
 * `All`, not `Any`: the test is that the spec's mask is a superset of the two
 * bits being asked about, which is why a spec listing every zone but the wrong
 * climate is excluded rather than accepted.
 */
export function availabilityCovers(availability: number, zone: number, climateBit: number): boolean {
  const zoneOk = (availability & HZ_ZONE_MASK & (1 << zone)) !== 0;
  const climateOk = (availability & HZ_CLIMATE_MASK & (1 << climateBit)) !== 0;
  return zoneOk && climateOk;
}

/** One entry of the candidate list — an id and the weight it contributes. */
export interface HouseCandidate {
  houseId: number;
  probability: number;
}

/**
 * `RandomRange(probability_max)` then the accumulate-and-subtract walk
 * (town_cmd.cpp:2866-2873):
 *
 *     uint r = RandomRange(probability_max);
 *     for (i = 0; i < probs.size(); i++) {
 *         if (probs[i].second > r) break;
 *         r -= probs[i].second;
 *     }
 *
 * Returns the index, not the id, because the caller has to remove that entry
 * (see `takeCandidate`). A `r` past the end returns the last index, matching
 * the C++ loop falling out with `i == size()` — which upstream then indexes,
 * relying on `probability_max` being the exact sum.
 */
export function pickWeighted(candidates: readonly HouseCandidate[], r: number): number {
  let acc = r;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i]!.probability > acc) return i;
    acc -= candidates[i]!.probability;
  }
  return candidates.length - 1;
}

/**
 * Remove a tested candidate the way upstream does (town_cmd.cpp:2876-2877):
 *
 *     probs[i] = probs.back(); probs.pop_back();
 *
 * **Swap-with-back, not splice.** The order of the remaining candidates
 * changes, and since the next `pickWeighted` walks that order, using a
 * stable removal here would draw a different house from the same random
 * value. Mutates in place and returns the new weight total.
 */
export function takeCandidate(
  candidates: HouseCandidate[], index: number, probabilityMax: number,
): number {
  const taken = candidates[index]!;
  candidates[index] = candidates[candidates.length - 1]!;
  candidates.pop();
  return probabilityMax - taken.probability;
}

/** The total weight of a candidate list — upstream's `probability_max`. */
export function totalProbability(candidates: readonly HouseCandidate[]): number {
  let sum = 0;
  for (const c of candidates) sum += c.probability;
  return sum;
}

/* ================================================================== *
 * §2 — The house override registry
 * ================================================================== */

/** `NEW_HOUSE_OFFSET` (house.h:27) — ids below this are the originals. */
export const NEW_HOUSE_OFFSET = 110;

/** `INVALID_HOUSE_ID` (house.h) — the "no override" sentinel. */
export const INVALID_HOUSE_ID = 0xffff;

/**
 * `NUM_HOUSES` is 4096 upstream, but **our tile encoding caps house ids at
 * 511**: `makeHouseTile` packs the id into `m3` bit 0 plus `m4`
 * (town.ts:130-140). That leaves 110 originals plus 401 GRF houses, which is
 * more than any real house set uses — but it is a real limit, and a spec
 * allocated above it could not be stored on a tile. Recorded here rather than
 * discovered later.
 */
export const MAX_STORABLE_HOUSE_ID = 511;

/**
 * `HouseOverrideManager` (newgrf_house.cpp:31):
 *
 *     HouseOverrideManager _house_mngr(NEW_HOUSE_OFFSET, NUM_HOUSES, INVALID_HOUSE_ID);
 *
 * Capped at what we can store on a tile rather than upstream's 4096, for the
 * reason above.
 */
export function newHouseOverrideManager(): OverrideManager {
  return new OverrideManager(NEW_HOUSE_OFFSET, MAX_STORABLE_HOUSE_ID + 1, INVALID_HOUSE_ID);
}

/**
 * `GetTranslatedHouseID` (house.h:140-144).
 *
 * The translation is on **read**, not on write: `GetHouseType(Tile)`
 * (town_map.h:60-63) runs every map read through this, so an existing house
 * tile whose original was overridden becomes the new house without the map
 * being rewritten. That is why an override can be applied to a game already in
 * progress.
 */
export function translatedHouseId(
  houseId: number, overrideFor: (id: number) => number,
): number {
  const o = overrideFor(houseId);
  return o === INVALID_HOUSE_ID ? houseId : o;
}

/**
 * House variable 0x61 (newgrf_house.cpp:368-375) — how many houses of a
 * *GRF-local* id this town has.
 *
 * The translation through `GetID` is the whole point: the GRF names its own id
 * and the answer counts the game id that was allocated for it. A spec with no
 * GRF file, or a local id this GRF never defined, is 0.
 */
export function houseVar61(
  hasGrfFile: boolean, grfId: string, localId: number,
  mngr: OverrideManager, countOf: (gameId: number) => number,
): number {
  if (!hasGrfFile) return 0;
  const gameId = mngr.getId(localId, grfId);
  return gameId === mngr.invalidId ? 0 : countOf(gameId);
}

/**
 * House variable 0x67 (newgrf_house.cpp:436-445) — the GRF id of a nearby
 * house tile, as a number.
 *
 * **Three different answers**, and they are not interchangeable:
 * `0xFFFFFFFF` for a tile that is not a house at all, `0` for an *original*
 * house (which has no GRF), and the owning GRF's id otherwise.
 */
export function houseVar67(
  isHouseTile: boolean, houseId: number, mngr: OverrideManager,
  grfIdToNumber: (grfId: string) => number,
): number {
  if (!isHouseTile) return 0xffffffff;
  if (houseId < NEW_HOUSE_OFFSET) return 0;
  return grfIdToNumber(mngr.getGrfId(houseId));
}

/* ================================================================== *
 * §3 — House cargo acceptance
 * ================================================================== */

/** `HOUSE_NUM_ACCEPTS` (house.h) — the acceptance slots per house. */
export const HOUSE_NUM_ACCEPTS = 3;

/** One house's resolved acceptance: a cargo per slot and an amount per slot. */
export interface HouseAcceptance {
  cargoes: (string | null)[];
  amounts: number[];
}

/**
 * `AddAcceptedCargoOfHouse` (town_cmd.cpp:805-846) with both callbacks.
 *
 * Two things here are easy to get backwards:
 *
 * 1. `CBID_HOUSE_ACCEPT_CARGO` supplies **5-bit cargo ids** and only replaces
 *    the cargo *types*; the amounts still come from the table.
 * 2. `CBID_HOUSE_CARGO_ACCEPTANCE` supplies **4-bit amounts** and **returns
 *    early** — its answer replaces the table entirely rather than layering.
 *
 * Bit 12 is a non-temperate special case: set, slot 2's amount goes to food
 * instead of to whatever `accepts[2]` names.
 */
export function resolveHouseAcceptance(
  tableCargoes: readonly (string | null)[],
  tableAmounts: readonly number[],
  landscape: string,
  opts: {
    acceptCargoCallback?: number | null;
    cargoAcceptanceCallback?: number | null;
    translateCargo?: (id: number) => string | null;
    foodCargo?: string;
  } = {},
): HouseAcceptance {
  const translate = opts.translateCargo ?? (() => null);
  const cargoes: (string | null)[] = [...tableCargoes];
  const amounts: number[] = [...tableAmounts];

  // :814-822 — types only, 5 bits each.
  const accept = opts.acceptCargoCallback;
  if (accept !== undefined && accept !== null) {
    for (let i = 0; i < HOUSE_NUM_ACCEPTS; i++) {
      cargoes[i] = translate((accept >> (i * 5)) & 0x1f);
    }
  }

  // :826-840 — amounts, 4 bits each, and this one is authoritative.
  const acceptance = opts.cargoAcceptanceCallback;
  if (acceptance !== undefined && acceptance !== null) {
    amounts[0] = (acceptance >> 0) & 0xf;
    amounts[1] = (acceptance >> 4) & 0xf;
    amounts[2] = (acceptance >> 8) & 0xf;
    if (landscape !== 'temperate' && (acceptance & (1 << 12)) !== 0) {
      cargoes[2] = opts.foodCargo ?? 'food';
    }
  }

  return { cargoes, amounts };
}

/* ================================================================== *
 * §4 — IndustryBehaviour
 * ================================================================== */

/**
 * `IndustryBehaviour` (industrytype.h:59-82) as a bitmask.
 *
 * These are the *current* names. `BuiltOnDesert`, `BuiltOnSnow`,
 * `AiCreatesAirSupply`, `AiCreatesShipSupply`, `DontIncrTwice` and
 * `NoProduceGrowth` do not exist at this pin — desert/snow siting is a
 * `check_proc` dispatch table rather than a flag (industry_cmd.cpp:1258-1400),
 * air and ship AI routing merged into `AIAirShipRoutes`, and "don't increase
 * production" is `DontIncrProd`.
 */
export enum IndustryBehaviour {
  PlantFields = 1 << 0,
  CutTrees = 1 << 1,
  BuiltOnWater = 1 << 2,
  Town1200More = 1 << 3,
  OnlyInTown = 1 << 4,
  OnlyNearTown = 1 << 5,
  PlantOnBuild = 1 << 6,
  DontIncrProd = 1 << 7,
  Before1950 = 1 << 8,
  After1960 = 1 << 9,
  AIAirShipRoutes = 1 << 10,
  AirplaneAttacks = 1 << 11,
  ChopperAttacks = 1 << 12,
  CanSubsidence = 1 << 13,
  ProdMultiHandling = 1 << 14,
  ProdCallbackRandom = 1 << 15,
  NoBuildMapCreation = 1 << 16,
  CanCloseLastInstance = 1 << 17,
  CargoTypesUnlimited = 1 << 18,
  NoPaxProdClamp = 1 << 19,
}

/** `INDUSTRY_PRODUCE_TICKS` (timer_game_tick.h:82). */
export const INDUSTRY_PRODUCE_TICKS = 256;

/**
 * `INDUSTRY_CUT_TREE_TICKS` (timer_game_tick.h:84) — `PRODUCE_TICKS * 2`, so
 * trees are chopped at *half* the production cadence, not at the same one.
 */
export const INDUSTRY_CUT_TREE_TICKS = INDUSTRY_PRODUCE_TICKS * 2;

/** How many units one chopped tree yields (industry_cmd.cpp:1137). */
export const LUMBER_MILL_CARGO_PER_TREE = 45;

/** The spiral search radius for a grown tree (industry_cmd.cpp:1124). */
export const LUMBER_MILL_SEARCH_RADIUS = 40;

/**
 * The farm-field size roll (industry_cmd.cpp:1053-1056):
 *
 *     uint32_t r = (Random() & 0x303) + 0x404;
 *     if (landscape == Arctic) r += 0x404;
 *     size_x = GB(r, 0, 8); size_y = GB(r, 8, 8);
 *
 * Each axis lands in 4..7, and arctic shifts that to 8..11 — the mask picks
 * two bits per byte and the constant floors it at 4.
 */
export function farmFieldSize(random: number, landscape: string): { sizeX: number; sizeY: number } {
  let r = ((random & 0x303) + 0x404) >>> 0;
  if (landscape === 'arctic') r = (r + 0x404) >>> 0;
  return { sizeX: r & 0xff, sizeY: (r >> 8) & 0xff };
}

/**
 * The suitability gate (industry_cmd.cpp:1063):
 *
 *     if (count * 2 < ta.w * ta.h) return;
 *
 * Over **half** the area must be suitable or the whole field is abandoned —
 * upstream does not plant a sparse one.
 */
export function farmFieldViable(suitableCount: number, w: number, h: number): boolean {
  return suitableCount * 2 >= w * h;
}

/**
 * The field type roll (industry_cmd.cpp:1067): `GB(r, 8, 8) * 9 >> 8`, i.e.
 * a byte scaled into 0..8 — nine field types, not sixteen.
 */
export function farmFieldType(random: number): number {
  return (((random >> 8) & 0xff) * 9) >> 8;
}

/* ================================================================== *
 * §5 — Input multiplier and tile layouts
 * ================================================================== */

/**
 * `input_cargo_multiplier[input][output]` (industrytype.h:118), applied at
 * economy.cpp:1161:
 *
 *     itp->waiting += ita->waiting * multiplier[in][out] / 256
 *
 * A matrix, not a constant: a factory turning two inputs into one output need
 * not convert both at the same rate. The temperate rows are all 256, which is
 * why our flat `DEFAULT_INPUT_MULTIPLIER` has been indistinguishable — and why
 * a default-256 matrix changes nothing until a GRF says otherwise.
 */
export type InputCargoMultiplier = readonly (readonly number[])[];

/** A full-256 matrix: exactly today's arithmetic, in the general shape. */
export function defaultInputMultiplier(numInputs: number, numOutputs: number): number[][] {
  return Array.from({ length: numInputs }, () => new Array<number>(numOutputs).fill(256));
}

/** The converted amount for one (input, output) pair. */
export function multiplyInput(amount: number, multiplier: number): number {
  return Math.floor((amount * multiplier) / 256);
}

/** `IndustryTileLayoutTile` (industrytype.h:92-95). */
export interface IndustryLayoutTile {
  dx: number;
  dy: number;
  gfx: number;
}

/** `IndustryTileLayout` — an explicit tile list, not a rectangle. */
export type IndustryLayout = readonly IndustryLayoutTile[];

/**
 * The bounding box of a layout, for the placement check.
 *
 * A layout is **not** its bounding box: `_tile_table_coal_mine_0`
 * (build_industry.h:23-32) is six tiles inside a 3×3 box, so a rectangle-based
 * placement both over-reserves and mis-shapes it. The box is only used to
 * bound the scan; occupancy is per tile.
 */
export function layoutBounds(layout: IndustryLayout): { w: number; h: number } {
  let maxX = 0;
  let maxY = 0;
  for (const t of layout) {
    if (t.dx > maxX) maxX = t.dx;
    if (t.dy > maxY) maxY = t.dy;
  }
  return { w: maxX + 1, h: maxY + 1 };
}

/**
 * The layout-choice walk (industry_cmd.cpp:2106-2114):
 *
 *     size_t layout = RandomRange(num_layouts);
 *     for (size_t j = 0; j < num_layouts; j++) {
 *         layout = (layout + 1) % num_layouts;
 *         ... try it ...
 *     }
 *
 * Two details: a layout that does not fit is **not** a failure (the next is
 * tried), and `layout` is incremented *before* first use — so the initial
 * random value is the **last** one tried, not the first.
 */
export function layoutOrder(numLayouts: number, random: number): number[] {
  if (numLayouts <= 0) return [];
  const start = random % numLayouts;
  const order: number[] = [];
  let cur = start;
  for (let j = 0; j < numLayouts; j++) {
    cur = (cur + 1) % numLayouts;
    order.push(cur);
  }
  return order;
}
