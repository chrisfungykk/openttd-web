/**
 * Towns — generation, houses, growth, cargo production.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/town_cmd.cpp:915-947 (tick handler), 1793+ (GrowTown),
 *   1956-1996 (UpdateTownRadius — table verbatim), 3843-3857
 *   (growth rate values)
 *   src/timer/timer_game_tick.h:83 (TOWN_GROWTH_TICKS 70)
 *   src/table/town_land.h (houses — see data/houses.ts)
 *   src/townname.cpp (names — see data/townnames.ts)
 * Spec: docs/spec/10-towns.md
 *
 * P8 scope: temperate towns, 2x2/1x2/2x1 houses, road-growing along the
 * "original" layout (random walk), house cargo generation into station
 * catchments, growth rate by active stations. Authority actions P9.
 */

import { GameMap, Slope, TileType } from './map';
import { Randomizer, chance16I } from './random';
import { ClearGround, getClearGround, makeClear } from './clear';
import { RoadBits, RoadBuilder, isRoadTile, makeRoadNormal } from './road';
import { isWaterTile } from './water';
import { DEF_SNOWLINE_HEIGHT } from './climate';
import { TunnelBridgeBuilder } from './tunnelbridge';
import { Terraformer } from './terraform';
import {
  HOUSE_BY_ID, HouseSpec,
  // R3 (spec 102): the merged table plus the flag/zone bit names.
  HOUSE_SPECS_FULL, HOUSE_FULL_BY_ID, HouseSpecFull,
  BuildingFlag, BUILDING_HAS_1_TILE, HouseZone,
} from './data/houses';
import {
  pickWeighted, takeCandidate, totalProbability, type HouseCandidate,
} from './newgrf_gameplay';
import { applyServiceBonus } from './town_tiers';
import { englishOriginalTownName } from './data/townnames';
import { StationManager } from './station';
import { Prices } from './prices';
import {
  RATING_INITIAL, RATING_BRIBE_UP_STEP, RATING_BRIBE_MAXIMUM, RATING_BRIBE_DOWN_TO,
  TownAction, TOWN_ACTION_COSTS, PR_TOWN_ACTION_BASE, ADVERTISE_PARAMS,
  isActionAvailable, clampTownRating, DIST_LOCAL_AUTHORITY,
  HOUSE_REMOVE_RATING_DECREASE, RATING_MINIMUM,
} from './town_authority';

export const TOWN_GROWTH_TICKS = 70;
/** `HISTORY_RECORDS` (misc/history_type.hpp:43) — this month plus 24 back. */
export const TOWN_HISTORY_RECORDS = 25;

/**
 * R7 (spec 106 §1): one month of one cargo, as upstream stores it.
 *
 * Two numbers, not one. `production` is what the houses generated; `transported`
 * is what a station actually took. Upstream increments them at the same site
 * (town_cmd.cpp:547-549) precisely so the graph can draw the gap between them —
 * that gap *is* the window's content. A single "supplied" total would draw one
 * line and answer nothing.
 */
export interface TownSupply {
  production: number;
  transported: number;
}
/** Representative house demolition cost (upstream: per-house GetRemovalCost). */
const HOUSE_CLEAR_COST = 40;

/** Salt for the dedicated vanilla-town RNG stream (T1) — keeps it off the shared
 *  game RNG so flag-off play stays byte-identical (pattern: subsidy.ts). */
const TOWN_EXT_SEED_SALT = 0x704e5f43;

/** UpdateTownRadius data — town_cmd.cpp:1958-1982, verbatim. */
const ZONE_RADIUS_TABLE: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [4, 0, 0, 0, 0], [16, 0, 0, 0, 0], [25, 0, 0, 0, 0], [36, 0, 0, 0, 0],
  [49, 0, 4, 0, 0], [64, 0, 4, 0, 0], [64, 0, 9, 0, 1], [64, 0, 9, 0, 4],
  [64, 0, 16, 0, 4], [81, 0, 16, 0, 4], [81, 0, 16, 0, 4], [81, 0, 25, 0, 9],
  [81, 36, 25, 0, 9], [81, 36, 25, 16, 9], [81, 49, 0, 25, 9], [81, 64, 0, 25, 9],
  [81, 64, 0, 36, 9], [81, 64, 0, 36, 16], [100, 81, 0, 49, 16], [100, 81, 0, 49, 25],
  [121, 81, 0, 49, 25], [121, 81, 0, 49, 25], [121, 81, 0, 49, 36],
];

/** _grow_count_values — town_cmd.cpp:3843-3846. */
const GROW_COUNT_VALUES = [
  [120, 120, 120, 100, 80, 60], // funded
  [320, 420, 300, 220, 160, 100], // normal
] as const;

// --- Vanilla-towns (T1) upstream constants --------------------------------
/** economy.larger_towns default (economy_settings.ini) — 1-in-N towns is a city. */
const LARGER_TOWNS: number = 4;
/** economy.initial_city_size default — a city's initial size ×2 (town_cmd.cpp:2092). */
const INITIAL_CITY_SIZE = 2;
/** House rebuild countdown base: GB(r,16,8) + 192 → 192..447 (town_cmd.cpp:676). */
const HOUSE_REBUILD_BASE = 192;
/** Rebuild-after-demolish gate: GB(r,24,8) >= 12 → ~95.3% (town_cmd.cpp:681). */
const HOUSE_REBUILD_CHANCE_MIN = 12;

/** TownTicksToGameTicks — town.h:348. */
function townTicksToGameTicks(ticks: number): number {
  return (Math.min(ticks, 930) + 1) * TOWN_GROWTH_TICKS - 1;
}

/** MAX_LENGTH_TOWN_NAME_CHARS — town_type.h:119. */
export const MAX_LENGTH_TOWN_NAME_CHARS = 32;

export class Town {
  readonly id: number;
  name: string;
  /** Auto-generated name (englishOriginalTownName at founding) — the reset target
   *  for CmdRenameTown's empty-string case. Deterministic: same pure function
   *  output as at founding, no fresh RNG draw needed. */
  readonly generatedName: string;
  /** Center tile. */
  xy: number;
  numHouses = 0;
  population = 0;
  growCounter = 0;
  growthRate = 0;
  growing = true;
  fundBuildingsMonths = 0;
  zoneRadius: readonly number[] = ZONE_RADIUS_TABLE[0]!;
  /** T5 road layout: 0 original · 1 better · 2 2×2 grid · 3 3×3 grid.
   *  Only affects growth when townBuildsEnabled. */
  layout = 0;

  /** Vanilla-towns "city" flag (T1, town.h:150 larger_town) — only set when
   *  vanillaTownsEnabled; guarded out of the hash otherwise. */
  isCity = false;
  /** Per-town house-rebuild countdown (T1, town.h time_until_rebuild) — reaches
   *  0 → one house modernized. Only advanced when vanillaTownsEnabled. */
  timeUntilRebuild = 0;
  /** New Towns (T2, non-upstream): cargo units the town's houses got transported
   *  away this / last month. Only touched when newTownsEnabled; drives the
   *  service growth bonus. No RNG. */
  cargoServedThisMonth = 0;
  cargoServedLastMonth = 0;

  /**
   * R7 (spec 106 §1): per-cargo monthly supply history — what this town's
   * houses actually handed to stations.
   *
   * Upstream's `WC_TOWN_CARGO_GRAPH` plots `Town::supplied`, a per-cargo
   * history. We had `cargoServedThisMonth`, a single *total* used by the T2
   * service-growth bonus — enough to say "this town is well served", not enough
   * to draw a graph of what it supplies. Keyed by cargo so passengers and mail
   * are separate series, which is the whole point of the window.
   */
  suppliedThisMonth = new Map<string, TownSupply>();
  /** Newest first; `[0]` is last month. Bounded at `TOWN_HISTORY_RECORDS`. */
  suppliedHistory: Map<string, TownSupply>[] = [];

  /** Local-authority state (P10b, town.h:82-86). Lazily populated — empty in
   *  normal play, so guarded out of the hash until used. */
  /**
   * R3 (spec 102 §2): upstream's `TownFlag::HasChurch` / `HasStadium` — a town
   * gets one of each, and a candidate carrying the flag is skipped once it has
   * (town_cmd.cpp:2890-2898). Absent before, which is another reason the
   * skyline repeated: nothing was one-of, so nothing was special.
   */
  hasChurch = false;
  hasStadium = false;

  ratings = new Map<number, number>();
  unwanted = new Map<number, number>();
  statues = new Set<number>();
  exclusiveCounter = 0;
  exclusivity = 0;
  roadBuildMonths = 0;

  constructor(id: number, xy: number, name: string, generatedName: string = name) {
    this.id = id;
    this.xy = xy;
    this.name = name;
    this.generatedName = generatedName;
  }
}

// --- House tile encoding (town_map.h) ------------------------------------

/**
 * `TOWN_HOUSE_COMPLETED` (town_map.h) — the terminal building stage.
 *
 * R3 (spec 102 §3): while a house is under construction `m5` is
 * `stage << 3 | counter` (bits 3-4 stage, bits 0-2 tick counter). Once the
 * stage reaches 3 the completed bit goes up in `m3` and **`m5` is reused as the
 * house age**, so the stage bits stop meaning that. `houseBuildingStage` reads
 * the completed flag first for exactly this reason.
 */
export const TOWN_HOUSE_COMPLETED = 3;

/** `IsHouseCompleted` (town_map.h:167) — `m3` bit 7. */
export function isHouseCompleted(map: GameMap, t: number): boolean {
  return (map.m3[t]! & 0x80) !== 0;
}

function setHouseCompleted(map: GameMap, t: number, done: boolean): void {
  map.m3[t] = done ? (map.m3[t]! | 0x80) : (map.m3[t]! & ~0x80);
}

/** `GetHouseBuildingStage` (town_map.h:205). Completed houses answer 3. */
export function houseBuildingStage(map: GameMap, t: number): number {
  return isHouseCompleted(map, t) ? TOWN_HOUSE_COMPLETED : (map.m5[t]! >> 3) & 0x3;
}

/** `GetHouseConstructionTick` (town_map.h:217). */
export function houseConstructionTick(map: GameMap, t: number): number {
  return isHouseCompleted(map, t) ? 0 : map.m5[t]! & 0x7;
}

/**
 * `IncHouseConstructionTick` (town_map.h:230).
 *
 * Upstream is `AB(m5, 0, 5, 1)` — add one to the **combined five-bit field**,
 * so the three tick bits roll over into the two stage bits on their own; there
 * is no separate "advance the stage" step, and looking for one is how this gets
 * ported wrong. Reaching `TOWN_HOUSE_COMPLETED` sets the completed flag, after
 * which `m5` is the house age instead.
 *
 * @returns true when this tick completed the house.
 */
export function incHouseConstructionTick(map: GameMap, t: number): boolean {
  map.m5[t] = ((map.m5[t]! & 0x1f) + 1) & 0x1f;
  if (((map.m5[t]! >> 3) & 0x3) === TOWN_HOUSE_COMPLETED) {
    setHouseCompleted(map, t, true);
    return true;
  }
  return false;
}

/** `ResetHouseAge` (town_map.h:249) — m5 becomes the age counter at 0. */
export function resetHouseAge(map: GameMap, t: number): void {
  map.m5[t] = 0;
}

/** `IncrementHouseAge` (town_map.h:257), capped at 0xFF. */
export function incrementHouseAge(map: GameMap, t: number): void {
  if (isHouseCompleted(map, t) && map.m5[t]! < 0xff) map.m5[t]! += 1;
}

/** `GetHouseAge` (town_map.h:265) — 0 while still building. */
export function houseAge(map: GameMap, t: number): number {
  return isHouseCompleted(map, t) ? map.m5[t]! : 0;
}

/**
 * `MakeHouseTile` (town_map.h:375).
 *
 * R3 (spec 102 §3/§5.3): gains the construction stage, its tick counter and the
 * random-bits byte. `m1` is upstream's `random_bits` and was written as a hard
 * zero before, which is why every house of a type looked identical — the retro
 * tier picks its variant from a tile hash rather than this byte, but the 3D
 * tier's per-instance colour (R4) reads it, and NewGRF house callbacks already
 * expect it.
 */
export function makeHouseTile(
  map: GameMap, t: number, townId: number, houseId: number,
  stage: number = TOWN_HOUSE_COMPLETED, counter = 0, randomBits = 0,
): void {
  map.setTileType(t, TileType.House);
  map.m1[t] = randomBits & 0xff;
  map.m2[t] = townId;
  map.m3[t] = (houseId >> 8) & 0x1; // high bit
  map.m4[t] = houseId & 0xff;
  const done = stage >= TOWN_HOUSE_COMPLETED;
  setHouseCompleted(map, t, done);
  map.m5[t] = done ? 0 : ((stage & 0x3) << 3) | (counter & 0x7);
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/** Tiles of a house's W×H footprint from its north tile (T6). null if off-map. */
export function houseFootprintTiles(map: GameMap, tile: number, size: string): number[] | null {
  const w = Number(size[0]);
  const h = Number(size[2]);
  const x0 = map.tileX(tile);
  const y0 = map.tileY(tile);
  const out: number[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (!map.isValidXY(x0 + dx, y0 + dy)) return null;
      out.push(map.tileXY(x0 + dx, y0 + dy));
    }
  }
  return out;
}

export function isHouseTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.House;
}

export function getHouseType(map: GameMap, t: number): number {
  return ((map.m3[t]! & 0x1) << 8) | map.m4[t]!;
}

export function getHouseTownId(map: GameMap, t: number): number {
  return map.m2[t]!;
}

/**
 * U3 (spec 49 §7): the player-chosen founding options from the found-town
 * window (`CmdFoundTown`'s `size` / `city` / `layout` parameters). Omitted by
 * worldgen and by the pre-U3 `place_town` payload; when absent `foundTown`
 * keeps its previous seeding exactly, so the default path stays byte-identical.
 */
export interface FoundTownOptions {
  /** `TownSize` 0..3 — small / medium / large / random. */
  size: number;
  city: boolean;
  /** `TownLayout` 0..4. */
  layout: number;
}

export class TownManager {
  towns = new Map<number, Town>();
  private nextId = 1;
  private roadBuilder: RoadBuilder;
  /** T7: lazily-built road-bridge builder for town growth bridges (only used on
   *  the opt-in `townBuildsEnabled` path). */
  private _tunnelBridge: TunnelBridgeBuilder | null = null;
  /**
   * Render dirty-counter (R1.1): bumped whenever town growth changes a house or
   * road tile, so the renderer rebuilds houses/roads only on actual change
   * instead of every game day. Purely observational — never hashed or saved,
   * so determinism + save/load are unaffected.
   */
  buildVersion = 0;

  /**
   * Vanilla-towns completeness (T1) — opt-in; default OFF so every determinism
   * fixture is byte-identical. boot() enables it for new games before
   * generateTowns. When on: cities (larger, faster towns), a configurable growth
   * speed, and house modernization. All extra RNG draws use `townExtRng`, a
   * dedicated salted stream off the shared game RNG.
   */
  vanillaTownsEnabled = false;
  /** T5-T7 town builds: road layouts, multi-tile houses, growth bridges. Opt-in
   *  — off by default so growth (and the determinism snapshot) is byte-identical.
   *  The off path leaves growTown/tryBuildHouse exactly as before. */
  townBuildsEnabled = false;
  enableTownBuilds(): void {
    this.townBuildsEnabled = true;
  }

  /**
   * Q3 (spec 95 §1): upstream's weighted, sample-without-replacement house
   * pick, and the GRF house registry behind it.
   *
   * Opt-in for a specific reason rather than habit: the weighted walk consumes
   * a *different number of random values* than our uniform pick, so turning it
   * on unconditionally would move every worldgen hash even on a map with no
   * GRF loaded at all.
   */
  grfHousesEnabled = false;
  enableGrfHouses(): void {
    this.grfHousesEnabled = true;
  }

  /**
   * `probability` per original house. Upstream stores this on `HouseSpec`;
   * `HOUSE_SPECS` has no such column, and inventing per-house numbers would be
   * porting from imagination. So every original weighs the same and the
   * mechanism is what changes — which is exactly what a GRF needs, since a GRF
   * house *does* carry prop 0x18 and can then outweigh the defaults.
   */
  private static readonly DEFAULT_HOUSE_PROBABILITY = 1;

  /**
   * `TryBuildTownHouse`'s pick loop (town_cmd.cpp:2865-2933), minus the checks
   * `tryBuildHouse` already did before calling.
   *
   * The two things that make it different from picking an index: the draw is
   * weighted by `probability`, and a rejected candidate is *removed* (by
   * swap-with-back, which reorders the rest) so the next draw comes from a
   * smaller pool. Here every candidate has already passed the zone/year/climate
   * filters, so the first draw wins — but the shape is upstream's, and it is
   * what a GRF's prop-0x18 weights plug into.
   */
  private pickWeightedHouse(candidates: readonly HouseSpec[], r: number): HouseSpec | null {
    const pool: HouseCandidate[] = candidates.map((h) => ({
      houseId: h.id,
      probability: TownManager.DEFAULT_HOUSE_PROBABILITY,
    }));
    let max = totalProbability(pool);
    if (max <= 0) return null;
    const idx = pickWeighted(pool, (r >>> 16) % max);
    const chosen = pool[idx];
    if (!chosen) return null;
    max = takeCandidate(pool, idx, max);
    return candidates.find((h) => h.id === chosen.houseId) ?? null;
  }
  /** Town growth-speed setting 0..4 (difficulty.town_growth_rate); 2 = normal. */
  growthSpeed = 2;
  private _townExtRng: Randomizer | null = null;

  /**
   * New Towns (T2) — separate opt-in, NON-UPSTREAM fan design (energetic2 essay).
   * Default OFF; zero RNG (service counters only). Composes with the T1 model.
   */
  newTownsEnabled = false;

  /** Turn on the New Towns tier/service-growth layer (no RNG). */
  enableNewTowns(): void {
    this.newTownsEnabled = true;
  }

  constructor(
    private map: GameMap,
    private rng: Randomizer,
    private prices: Prices,
    private stations: StationManager | null = null,
    /** Game year for house min-year checks (calendar model P9; fixed 1970 default). */
    public currentYear = 1970,
    /**
     * R3 (spec 102 §1.2): the map's climate, which decides which climate bit
     * goes into the `HouseZones` mask a candidate is tested against. Defaulted
     * to temperate rather than required, because every existing caller and
     * every determinism fixture constructs the manager without one — and
     * temperate is what the old hardcoded filter assumed, so the default
     * reproduces the previous behaviour exactly.
     */
    public landscape: 'temperate' | 'arctic' | 'tropic' | 'toyland' = 'temperate',
    /**
     * Arctic's snow line, in map height units. The above/below-snow split is
     * per tile, not per map (town_cmd.cpp:2828).
     */
    public snowLine = DEF_SNOWLINE_HEIGHT,
  ) {
    this.roadBuilder = new RoadBuilder(map, this.prices);
  }

  /**
   * R3 (spec 102 §3): true while the world is being generated.
   *
   * Upstream reads the global `_generating_world`; the flag decides whether a
   * house is born complete (worldgen, except a 1-in-7 that starts scaffolded)
   * or at stage 0 ticking up (play). `generateTowns` sets it around its work.
   */
  worldgen = false;

  /** T7: the road-bridge builder, constructed on first use (opt-in growth path). */
  private get tunnelBridge(): TunnelBridgeBuilder {
    if (!this._tunnelBridge) {
      this._tunnelBridge = new TunnelBridgeBuilder(this.map, this.prices, new Terraformer(this.map, this.prices));
    }
    return this._tunnelBridge;
  }

  /**
   * Turn on vanilla-town completeness with its own RNG seeded off the game seed
   * (pattern: subsidy.ts). Call before generateTowns so cities exist at worldgen.
   */
  enableVanillaTowns(gameSeed: number, growthSpeed = 2): void {
    this.vanillaTownsEnabled = true;
    this.growthSpeed = growthSpeed;
    this._townExtRng = new Randomizer();
    this._townExtRng.setSeed((gameSeed ^ TOWN_EXT_SEED_SALT) >>> 0);
  }

  /** The dedicated vanilla-town RNG (lazily seeded if enabled without a seed). */
  private get townExtRng(): Randomizer {
    if (!this._townExtRng) {
      this._townExtRng = new Randomizer();
      this._townExtRng.setSeed(TOWN_EXT_SEED_SALT >>> 0);
    }
    return this._townExtRng;
  }

  /** Serialize the vanilla-town RNG state (save v5). */
  townExtRngState(): [number, number] {
    const r = this.townExtRng;
    return [r.state[0], r.state[1]];
  }
  restoreTownExtRng(growthSpeed: number, state: [number, number]): void {
    this.growthSpeed = growthSpeed;
    this._townExtRng = new Randomizer();
    this._townExtRng.state = [state[0] >>> 0, state[1] >>> 0];
  }

  // --- Local authority (P10b) ---------------------------------------------

  /** GetRating — ratings[company] or RATING_INITIAL (town_type.h:45). */
  getRating(town: Town, company = 1): number {
    return town.ratings.get(company) ?? RATING_INITIAL;
  }

  /** ChangeTownRating one-sided clamp (town_cmd.cpp:4040). */
  changeTownRating(town: Town, add: number, max: number, company = 1): void {
    const rating = clampTownRating(this.getRating(town, company), add, max);
    town.ratings.set(company, rating);
  }

  /**
   * Construction-driven rating change (T1 item 5). Applies `changeTownRating` to
   * the closest town within `DIST_LOCAL_AUTHORITY` of the built/cleared tile —
   * ClosestTownFromTile + ChangeTownRating (tree_cmd.cpp:589-591,723-724,
   * tunnelbridge_cmd.cpp:444). Opt-in (vanilla completeness): a no-op unless
   * `vanillaTownsEnabled`, so default fixtures stay byte-identical.
   */
  applyConstructionRating(tile: number, add: number, max: number, company = 1): void {
    if (!this.vanillaTownsEnabled) return;
    const t = this.nearestTown(tile);
    if (!t) return;
    const d = Math.abs(this.map.tileX(t.xy) - this.map.tileX(tile)) +
      Math.abs(this.map.tileY(t.xy) - this.map.tileY(tile));
    if (d >= DIST_LOCAL_AUTHORITY) return; // outside the local authority radius
    this.changeTownRating(t, add, max, company);
  }

  /** Money cost of an action = price(PR_TOWN_ACTION) × factor >> 8 (town_cmd.cpp). */
  townActionCost(action: TownAction): number {
    const price = this.prices.computeBase(PR_TOWN_ACTION_BASE);
    return Math.floor((price * TOWN_ACTION_COSTS[action]!) / 256);
  }

  /** Bit set of available actions given the town rating + affordability. */
  availableActions(town: Town, money: number, company = 1): Set<TownAction> {
    const rating = this.getRating(town, company);
    const out = new Set<TownAction>();
    for (let a = TownAction.AdvertiseSmall; a <= TownAction.Bribe; a++) {
      if (!isActionAvailable(a, rating, town.exclusiveCounter)) continue;
      if (money < this.townActionCost(a)) continue;
      out.add(a);
    }
    return out;
  }

  /**
   * Execute an authority action (CmdDoTownAction, town_cmd.cpp:3415-3639). Returns
   * the money cost (charged by the command), or null when the action is unavailable.
   */
  doTownAction(town: Town, action: TownAction, company = 1): number | null {
    const rating = this.getRating(town, company);
    if (!isActionAvailable(action, rating, town.exclusiveCounter)) return null;
    const cost = this.townActionCost(action);
    switch (action) {
      case TownAction.AdvertiseSmall:
      case TownAction.AdvertiseMedium:
      case TownAction.AdvertiseLarge: {
        const p = ADVERTISE_PARAMS[action]!;
        this.stations?.modifyStationRatingAround(town.xy, company, p.amount, p.radius);
        break;
      }
      case TownAction.RoadRebuild:
        town.roadBuildMonths = 6;
        break;
      case TownAction.BuildStatue:
        town.statues.add(company);
        break;
      case TownAction.FundBuildings:
        town.fundBuildingsMonths = 3;
        break;
      case TownAction.BuyRights:
        town.exclusiveCounter = 12;
        town.exclusivity = company;
        this.stations?.modifyStationRatingAround(town.xy, company, 130, 17);
        break;
      case TownAction.Bribe:
        // Chance16(1,14): caught 1/14 (town_cmd.cpp:3619).
        if (this.rng.next() % 14 === 0) {
          town.unwanted.set(company, 6);
          town.ratings.set(company, RATING_BRIBE_DOWN_TO);
        } else {
          this.changeTownRating(town, RATING_BRIBE_UP_STEP, RATING_BRIBE_MAXIMUM, company);
        }
        break;
    }
    return cost;
  }

  /** Monthly decay of the authority counters (town_cmd.cpp OnNewMonth). */
  authorityMonthly(): void {
    for (const t of this.towns.values()) {
      if (t.roadBuildMonths > 0) t.roadBuildMonths--;
      if (t.fundBuildingsMonths > 0) t.fundBuildingsMonths--;
      if (t.exclusiveCounter > 0 && --t.exclusiveCounter === 0) t.exclusivity = 0;
      for (const [c, v] of t.unwanted) if (v > 0) t.unwanted.set(c, v - 1);
      // New Towns (T2): roll this month's cargo-service tally into last month.
      if (this.newTownsEnabled) {
        t.cargoServedLastMonth = t.cargoServedThisMonth;
        t.cargoServedThisMonth = 0;
      }
      // R7 (spec 106 §1): close the per-cargo supply month. Unconditional —
      // this is observational history for a graph, not the T2 growth input, so
      // it does not ride that flag. The map is *moved*, not copied: the next
      // month allocates fresh rows, so nothing can reach back and mutate a
      // closed one (`RotateHistory`, town_cmd.cpp:4135).
      t.suppliedHistory.unshift(t.suppliedThisMonth);
      while (t.suppliedHistory.length > TOWN_HISTORY_RECORDS) t.suppliedHistory.pop();
      t.suppliedThisMonth = new Map();
    }
  }

  /** Nearest town to a tile (Manhattan) — for construction-driven rating changes. */
  nearestTown(tile: number): Town | null {
    let best: Town | null = null;
    let bestD = Infinity;
    const tx = this.map.tileX(tile);
    const ty = this.map.tileY(tile);
    for (const t of this.towns.values()) {
      const d = Math.abs(this.map.tileX(t.xy) - tx) + Math.abs(this.map.tileY(t.xy) - ty);
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  /** UpdateTownRadius — town_cmd.cpp:1984-1996. Public: save/load recomputes. */
  updateRadius(t: Town): void {
    if (t.numHouses < ZONE_RADIUS_TABLE.length * 4) {
      t.zoneRadius = ZONE_RADIUS_TABLE[Math.trunc(t.numHouses / 4)]!;
    } else {
      const mass = Math.trunc(t.numHouses / 8);
      t.zoneRadius = [mass * 15 - 40, mass * 9 - 15, 0, mass * 5 - 5, mass * 3 + 5];
    }
  }

  /** Squared distance from town center. */
  private distSq(t: Town, tile: number): number {
    const dx = this.map.tileX(tile) - this.map.tileX(t.xy);
    const dy = this.map.tileY(tile) - this.map.tileY(t.xy);
    return dx * dx + dy * dy;
  }

  /**
   * House zone of a tile for this town (0 edge..4 centre).
   *
   * `GetTownRadiusGroup` (town_cmd.cpp:2516) starts at `TownEdge` and only ever
   * *raises* it — **there is no "outside the town" answer.** Distance decides
   * how central a tile is, not whether it can be built on at all; what stops a
   * town sprawling is that growth walks its own road network, and roads only
   * reach so far.
   *
   * Ours returned -1 for a tile past every radius, and `tryBuildHouse` read
   * that as "refuse". With the old, tight house filter this rarely mattered.
   * With R3's real filter it deadlocks a young town: a 2-house town has
   * `zoneRadius[0] = 4`, so every tile more than two from the centre is
   * "outside", no house is built, `numHouses` never rises, and the radius never
   * grows. The town stops at two houses forever. Upstream cannot reach that
   * state because the floor is `TownEdge`, and now neither can we.
   */
  zoneOf(t: Town, tile: number): number {
    const d = this.distSq(t, tile);
    // Zone = innermost zone whose radius contains the tile (upstream GetTownRadiusGroup)
    let zone = 0;
    for (let z = 0; z < 5; z++) {
      if (t.zoneRadius[z]! > 0 && d < t.zoneRadius[z]!) zone = z;
    }
    return zone;
  }

  /**
   * CmdRenameTown (town_cmd.cpp:3065-3110). Upstream has no `CheckOwnership`
   * call here — renaming a town is a "server admin" action available to any
   * client, not gated by company ownership; there is no uniqueness check
   * either (town_cmd.cpp doesn't call IsUniqueTownName — towns may share a
   * name). Empty text resets to the auto-generated name.
   */
  renameTown(id: number, text: string): { ok: true } | { ok: false; error: 'too-long' | 'not-found' } {
    const t = this.towns.get(id);
    if (!t) return { ok: false, error: 'not-found' };
    if (text === '') { t.name = t.generatedName; return { ok: true }; }
    if ([...text].length >= MAX_LENGTH_TOWN_NAME_CHARS) return { ok: false, error: 'too-long' };
    t.name = text;
    return { ok: true };
  }

  /**
   * Found a town at a tile (worldgen or command).
   *
   * R3 (spec 102 §3): upstream wraps the whole of `CmdFoundTown`'s execute path
   * in `Backup<bool> old_generating_world(_generating_world, true)`
   * (town_cmd.cpp:2250) — founding a town is *always* worldgen for the purposes
   * of house construction, even when a player does it mid-game. So a town's
   * seed houses stand finished on the day it appears rather than as a field of
   * scaffolding, which is both what upstream does and the only reading that
   * makes a founded town immediately worth anything.
   */
  foundTown(tile: number, opts?: FoundTownOptions): Town | null {
    const wasWorldgen = this.worldgen;
    this.worldgen = true;
    try {
      return this.foundTownInner(tile, opts);
    } finally {
      this.worldgen = wasWorldgen;
    }
  }

  private foundTownInner(tile: number, opts?: FoundTownOptions): Town | null {
    const map = this.map;
    const { slope } = map.tileSlope(tile);
    if (slope !== Slope.Flat || map.getTileType(tile) !== TileType.Clear) return null;

    const nameSeed = this.rng.next();
    const town = new Town(this.nextId++, tile, englishOriginalTownName(nameSeed));
    this.towns.set(town.id, town);

    // Initial roads: cross at center (original layout seed pattern)
    makeRoadNormal(map, tile, RoadBits.All, 0);
    for (const [dx, dy, bits] of [
      [-1, 0, RoadBits.X], [1, 0, RoadBits.X], [0, -1, RoadBits.Y], [0, 1, RoadBits.Y],
    ] as const) {
      const nx = map.tileX(tile) + dx;
      const ny = map.tileY(tile) + dy;
      if (!map.isValidXY(nx, ny)) continue;
      const nt = map.tileXY(nx, ny);
      if (map.getTileType(nt) === TileType.Clear) makeRoadNormal(map, nt, bits, 0);
    }

    // Vanilla towns (T1): 1-in-larger_towns towns is a city (GenerateTowns
    // seeding, economy.larger_towns) — rolled on the dedicated RNG so flag-off
    // worldgen is byte-identical. A city seeds initial_city_size× the houses
    // (town_cmd.cpp:2090-2101) and gets a house-rebuild countdown.
    if (this.vanillaTownsEnabled) {
      town.isCity = LARGER_TOWNS !== 0 && chance16I(1, LARGER_TOWNS, this.townExtRng.next());
      town.timeUntilRebuild = (this.townExtRng.next() & 0xff) + HOUSE_REBUILD_BASE;
    }

    // U3 (spec 49 §7): with founding options the initial size follows
    // town_cmd.cpp:2090-2101 — `size*16+3` houses (or `(rand&0xF)+8` for
    // TSZ_RANDOM), ×initial_city_size for a city, then `x*4` grow passes.
    // Without them the pre-U3 12-pass seeding runs unchanged.
    if (opts) {
      town.isCity = opts.city;
      town.layout = opts.layout;
      const x = opts.size === 3
        ? (this.townExtRng.next() & 0xf) + 8 // TSZ_RANDOM (:2090)
        : opts.size * 16 + 3;
      // `initial_city_size` only applies to a city (:2092).
      const houses = opts.city ? x * INITIAL_CITY_SIZE : x;
      // Upstream *inflates* the house count before growing and subtracts it
      // again afterwards (:2094-2105). That is not bookkeeping: `UpdateTownRadius`
      // reads `num_houses`, so the inflated count is what gives the grow passes
      // a radius big enough to spread into. Growing first and counting after
      // leaves every pass fighting over a radius-0 town.
      town.numHouses += houses;
      this.updateRadius(town);
      for (let i = 0; i < houses * 4; i++) this.growTown(town);
      town.numHouses = Math.max(0, town.numHouses - houses);
      this.updateRadius(town);
      town.growthRate = this.computeGrowthRate(town);
      town.growCounter = town.growthRate;
      return town;
    }

    // Seed houses: grow a few times immediately (cities larger).
    this.updateRadius(town);
    const grows = town.isCity ? 12 * INITIAL_CITY_SIZE : 12;
    for (let i = 0; i < grows; i++) this.growTown(town);
    town.growthRate = this.computeGrowthRate(town);
    town.growCounter = town.growthRate;
    return town;
  }

  /** GetNormalGrowthRate — town_cmd.cpp:3836-3857. */
  private computeGrowthRate(t: Town): number {
    const n = this.countActiveStations(t);
    let m: number = GROW_COUNT_VALUES[t.fundBuildingsMonths !== 0 ? 0 : 1]![Math.min(n, 5)]!;
    // Shift by (town_growth_rate − 1); the default (growthSpeed 2) is >> 1,
    // byte-identical to the pre-T1 behaviour. Setting 0 → shift 1 (upstream
    // handles the "no growth" case with a separate gate; deferred).
    const growthMultiplier = this.growthSpeed !== 0 ? this.growthSpeed - 1 : 1;
    m >>= growthMultiplier;
    if (t.isCity) m = Math.trunc(m / 2); // cities grow twice as fast (town_cmd.cpp:3854)
    let rate = townTicksToGameTicks(Math.trunc(m / (Math.trunc(t.numHouses / 50) + 1)));
    // New Towns (T2, non-upstream): well-served towns grow faster (composes with T1).
    if (this.newTownsEnabled) rate = applyServiceBonus(rate, t.cargoServedLastMonth);
    return rate;
  }

  private countActiveStations(t: Town): number {
    if (!this.stations) return 0;
    let n = 0;
    for (const st of this.stations.stations.values()) {
      const d = this.distSq(t, st.signTile);
      if (d <= (t.zoneRadius[0]! || 25) * 4) n++;
    }
    return Math.min(n, 5);
  }

  /**
   * GrowTown: random-walk along roads; at each step try to build a house on
   * an adjacent clear tile, occasionally extending the road network
   * (upstream GrowTownAtRoad attempts building at every walk step).
   */
  private growTown(t: Town): boolean {
    const map = this.map;
    let cur = t.xy;
    let built = false;
    const DELTAS: ReadonlyArray<readonly [number, number]> = [[-1, 0], [0, 1], [1, 0], [0, -1]];

    for (let step = 0; step < 30; step++) {
      const r = this.rng.next();
      const dir = r & 3;
      const [dx, dy] = DELTAS[dir]!;
      const nx = map.tileX(cur) + dx;
      const ny = map.tileY(cur) + dy;
      if (!map.isValidXY(nx, ny)) continue;
      const nt = map.tileXY(nx, ny);

      if (isRoadTile(map, nt)) {
        cur = nt;
        // Try building a house on a random side of this road tile.
        //
        // R3: the 60% gate is upstream's, and it is load-bearing rather than
        // flavour — `allow_house = (!IsRoadAllowedHere(...) || Chance16(6, 10))`
        // (town_cmd.cpp:1696). A town grows by *alternating* houses and road,
        // and every tile that takes a house is a tile the road can no longer
        // run through. Before R3 the house filter was strict enough that most
        // attempts failed and the road got its turn by accident; with the real
        // candidate list almost every attempt succeeds, so without the gate the
        // first ring of houses seals the town in and growth stops dead at 13
        // houses. Same reason upstream has it.
        //
        // Bits 20-25 of the step's random value, which nothing else reads.
        const allowHouse = ((r >>> 20) & 0x3f) < 38; // 38/64 ≈ 60%
        if (allowHouse) {
          const hs = (r >>> 4) & 3;
          const [hdx, hdy] = DELTAS[hs]!;
          const hx = map.tileX(nt) + hdx;
          const hy = map.tileY(nt) + hdy;
          if (map.isValidXY(hx, hy)) {
            const ht = map.tileXY(hx, hy);
            if (
              map.getTileType(ht) === TileType.Clear &&
              map.tileSlope(ht).slope === Slope.Flat &&
              this.tryBuildHouse(t, ht, r)
            ) {
              built = true;
            }
          }
        }
        continue;
      }

      const { slope } = map.tileSlope(nt);
      if (slope !== Slope.Flat) continue;
      if (map.getTileType(nt) !== TileType.Clear) continue;

      // T7: town growth bridges (GrowTownWithBridge, town_cmd.cpp:1731 — tried
      // before a normal road extend). If `nt` is a flat-clear shore tile (the
      // next tile in this direction is water), bridge across the gap. Opt-in.
      if (this.townBuildsEnabled && this.tryGrowBridge(t, nt, dx, dy)) {
        this.buildVersion++; // render dirty-counter (R1.1)
        cur = nt;
        built = true;
        continue;
      }

      // Extend road with 1-in-4 chance at walk frontier
      if (((r >>> 8) & 3) === 0) {
        // T5: 2×2 / 3×3 layouts constrain roads to grid lines (opt-in).
        if (this.townBuildsEnabled && t.layout >= 2 && !this.onGridLine(t, nt)) continue;
        const bits = dir === 0 || dir === 2 ? RoadBits.X : RoadBits.Y;
        this.roadBuilder.build(nt, bits, true);
        this.buildVersion++; // render dirty-counter (R1.1)
        cur = nt;
        built = true;
      }
    }
    return built;
  }

  /**
   * T7 — GrowTownWithBridge (town_cmd.cpp:1312-1389). `near` is a flat-clear
   * shore tile; probe across the water gap in the walk direction (dx,dy) and, if
   * a flat-clear land tile lies within the population-scaled length cap, build a
   * road bridge from `near` to it. Returns true if a bridge was placed.
   *
   * Faithful subset: water crossings only, flat near head, first-admissible
   * (Wooden) bridge type — so the opt-in path draws no RNG (replay-identical).
   * See docs/spec/10-towns.md §Track T (T7) for the documented simplifications.
   */
  private tryGrowBridge(t: Town, near: number, dx: number, dy: number): boolean {
    const map = this.map;
    // Only bridge when the tile immediately beyond the shore is water.
    let fx = map.tileX(near) + dx;
    let fy = map.tileY(near) + dy;
    if (!map.isValidXY(fx, fy) || !isWaterTile(map, map.tileXY(fx, fy))) return false;

    // Length probe: max span = min(pop/1000 + 5, 11) (town_cmd.cpp:1334-1336).
    const maxLen = Math.min(Math.trunc(t.population / 1000) + 5, 11);
    let span = 0;
    for (;;) {
      if (!map.isValidXY(fx, fy)) return false;
      const ft = map.tileXY(fx, fy);
      if (isWaterTile(map, ft)) {
        span++;
        if (span > maxLen) return false; // too long (town_cmd.cpp:1341-1343/1349-1351)
        fx += dx;
        fy += dy;
        continue;
      }
      break; // first non-water tile = far head candidate
    }
    // Need ≥1 water tile so total length ≥ 2 (reject bridge_length==1, line 1358).
    if (span < 1) return false;

    // Far head must be flat, clear land the road can continue onto.
    const far = map.tileXY(fx, fy);
    if (map.getTileType(far) !== TileType.Clear) return false;
    if (map.tileSlope(far).slope !== Slope.Flat) return false;

    // First admissible bridge type (Wooden: any length, always available) —
    // deterministic stand-in for the RandomRange roll (town_cmd.cpp:1377-1386).
    const res = this.tunnelBridge.buildRoadBridge(near, far, 0, false, true);
    return res.ok;
  }

  /**
   * The tile's `HouseZones` mask (spec 102 §1.2) — its town-radius zone bit
   * plus the map's climate bit, which is what `building_availability.All(zones)`
   * tests against.
   *
   * The arctic case is per *tile*, not per map: a house marked above-snow is
   * buildable only above the snow line and below-snow only below it, on the same
   * map (`town_cmd.cpp:2828`). Our data carried `Aa`/`Ab` from the first
   * extraction and nothing ever read them.
   */
  private zonesForTile(t: Town, tile: number): number {
    // `zoneOf` always answers 0..4 — there is no "outside" (see its comment).
    let mask = 1 << this.zoneOf(t, tile);
    switch (this.landscape) {
      case 'arctic':
        mask |= this.map.tileSlope(tile).maxH > this.snowLine
          ? HouseZone.ClimateSubarcticAboveSnow
          : HouseZone.ClimateSubarcticBelowSnow;
        break;
      case 'tropic': mask |= HouseZone.ClimateSubtropic; break;
      case 'toyland': mask |= HouseZone.ClimateToyland; break;
      default: mask |= HouseZone.ClimateTemperate; break;
    }
    return mask;
  }

  /**
   * `CheckBuildHouseSameZ` (town_cmd.cpp:2612).
   *
   * Note what this is *not*: a flatness test. A house may sit on a slope and get
   * a levelling foundation; what it may not do is span tiles whose max heights
   * differ. Only `NotSloped` houses demand `SLOPE_FLAT`, and only of their own
   * north tile. Our old code demanded flat on every footprint tile, which is
   * part of why large houses were rare even with the multi-tile gate open.
   */
  private canBuildHouseHere(tile: number, noslope: boolean): boolean {
    if (this.map.getTileType(tile) !== TileType.Clear) return false;
    const s = this.map.tileSlope(tile);
    if (noslope && s.slope !== Slope.Flat) return false;
    return true;
  }

  private checkBuildHouseSameZ(tile: number, z: number, noslope: boolean): boolean {
    if (!this.canBuildHouseHere(tile, noslope)) return false;
    return this.map.tileSlope(tile).maxH === z;
  }

  /**
   * `CheckFree2x2Area` (town_cmd.cpp:2631) — the tile plus the three reached by
   * walking SE, SW, NW in turn, each accumulating on the last so the walk traces
   * the block.
   */
  private checkFree2x2Area(tile: number, z: number, noslope: boolean): boolean {
    if (!this.checkBuildHouseSameZ(tile, z, noslope)) return false;
    let cur = tile;
    // DIAGDIR_SE, SW, NW as (dx,dy) — the same order upstream iterates.
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1]] as const) {
      const x = this.map.tileX(cur) + dx;
      const y = this.map.tileY(cur) + dy;
      if (!this.map.isValidXY(x, y)) return false;
      cur = this.map.tileXY(x, y);
      if (!this.checkBuildHouseSameZ(cur, z, noslope)) return false;
    }
    return true;
  }

  /**
   * `CheckTownBuild2House` (town_cmd.cpp:2724) — try the neighbour in `second`;
   * failing that try the opposite one and, if it works, **move the north tile
   * there**. Returns the (possibly moved) north tile, or -1.
   */
  private checkTownBuild2House(
    tile: number, maxz: number, noslope: boolean, second: readonly [number, number],
  ): number {
    const at = (from: number, dx: number, dy: number): number => {
      const x = this.map.tileX(from) + dx;
      const y = this.map.tileY(from) + dy;
      return this.map.isValidXY(x, y) ? this.map.tileXY(x, y) : -1;
    };
    const fwd = at(tile, second[0], second[1]);
    if (fwd >= 0 && this.checkBuildHouseSameZ(fwd, maxz, noslope)) return tile;
    const back = at(tile, -second[0], -second[1]);
    if (back >= 0 && this.checkBuildHouseSameZ(back, maxz, noslope)) return back;
    return -1;
  }

  /**
   * `CheckTownBuild2x2House` (town_cmd.cpp:2749) — walk clockwise around the
   * four north-corners of a 2x2 that covers `tile`, first hit wins.
   */
  private checkTownBuild2x2House(tile: number, maxz: number, noslope: boolean): number {
    let cur = tile;
    // Reverse of SE, SW, NW — the steps upstream takes between attempts.
    const steps = [[0, -1], [-1, 0], [0, 1]] as const;
    for (let i = 0; ; i++) {
      if (this.checkFree2x2Area(cur, maxz, noslope)) return cur;
      const step = steps[i];
      if (!step) return -1;
      const x = this.map.tileX(cur) + step[0];
      const y = this.map.tileY(cur) + step[1];
      if (!this.map.isValidXY(x, y)) return -1;
      cur = this.map.tileXY(x, y);
    }
  }

  /**
   * `TryBuildTownHouse` (town_cmd.cpp:2808) — R3, spec 102 §2.
   *
   * What this replaces, and why the towns looked flat: the old version filtered
   * the 110-house table with `climates.includes('T')` (hardcoded temperate, on
   * every map), `population > 0` (which threw away parks, statues and
   * fountains — and, worse, was standing in for the real rule), and a
   * `townBuildsEnabled` gate that left only 1x1 houses by default. About 23 of
   * 110 specs were reachable, none of them a tower, a stadium or a mall.
   *
   * The `population > 0` filter deserves its own note, because removing it
   * naively is a bug: the table's population-0, empty-climate rows at 0x08,
   * 0x15-0x17, 0x21… are **not junk**, they are the *other tiles* of the
   * multi-tile houses above them — `MakeTownHouse` writes `type`, `type+1`,
   * `type+2`, `type+3` across the footprint (town_cmd.cpp:2565), and the
   * renderer reads the per-tile id to pick the right quarter of the sprite.
   * They are excluded because they lack `BUILDING_HAS_1_TILE`, not because
   * their population is zero.
   *
   * The order of operations here *is* the RNG consumption order, so it is the
   * thing determinism depends on: build the candidate list with no random draw
   * at all, then sample without replacement (swap-remove, not splice — the
   * order of the remainder changes and the next walk reads that order), then
   * apply the per-candidate rejections, each of which continues the loop rather
   * than failing the call.
   */
  private tryBuildHouse(t: Town, tile: number, r: number): boolean {
    const zones = this.zonesForTile(t, tile);
    if (zones === 0) return false;
    if (!this.canBuildHouseHere(tile, false)) return false;

    const baseTile = tile;
    const maxz = this.map.tileSlope(tile).maxH;
    const slope = this.map.tileSlope(tile).slope;

    // --- the candidate list. No RNG here: it is a pure function of the tile
    // and the calendar, which is what makes the single draw below meaningful.
    const pool: HouseCandidate[] = [];
    for (const h of HOUSE_SPECS_FULL) {
      if ((h.availability & zones) !== zones) continue;
      if ((h.flags & BUILDING_HAS_1_TILE) === 0) continue; // a continuation tile
      pool.push({ houseId: h.id, probability: h.probability });
    }
    let probabilityMax = totalProbability(pool);
    if (probabilityMax <= 0) return false;

    let draw = r;
    while (probabilityMax > 0) {
      // Reset every iteration: the multi-tile checks below *move* `tile`, and
      // without this a rejected 2x2 would leave the next 1x1 candidate building
      // in the wrong place (town_cmd.cpp:2854 says exactly this).
      tile = baseTile;

      const idx = pickWeighted(pool, draw % probabilityMax);
      const chosen = pool[idx];
      if (!chosen) break;
      probabilityMax = takeCandidate(pool, idx, probabilityMax);
      // Re-stir between draws so a rejected candidate does not hand the next
      // iteration the same index. Upstream calls RandomRange again; we have one
      // value per growth step, so this is our documented stand-in (spec 102 §6).
      draw = (Math.imul(draw, 0x2545f491) + 0x9e3779b9) >>> 0;

      const spec = HOUSE_FULL_BY_ID.get(chosen.houseId);
      if (!spec) continue;

      if (this.currentYear < spec.minYear || this.currentYear > spec.maxYear) continue;

      // One church and one stadium per town (town_cmd.cpp:2890-2898).
      if ((spec.flags & BuildingFlag.IsChurch) !== 0 && t.hasChurch) continue;
      if ((spec.flags & BuildingFlag.IsStadium) !== 0 && t.hasStadium) continue;

      const noslope = (spec.flags & BuildingFlag.NotSloped) !== 0;
      if (noslope && slope !== Slope.Flat) continue;

      if ((spec.flags & BuildingFlag.Size2x2) !== 0) {
        const at = this.checkTownBuild2x2House(tile, maxz, noslope);
        if (at < 0) continue;
        tile = at;
      } else if ((spec.flags & BuildingFlag.Size2x1) !== 0) {
        const at = this.checkTownBuild2House(tile, maxz, noslope, [1, 0]);
        if (at < 0) continue;
        tile = at;
      } else if ((spec.flags & BuildingFlag.Size1x2) !== 0) {
        const at = this.checkTownBuild2House(tile, maxz, noslope, [0, 1]);
        if (at < 0) continue;
        tile = at;
      }

      const foot = houseFootprintTiles(this.map, tile, spec.size);
      if (!foot) continue;

      this.placeHouseTiles(t, tile, foot, spec, draw);
      if ((spec.flags & BuildingFlag.IsChurch) !== 0) t.hasChurch = true;
      if ((spec.flags & BuildingFlag.IsStadium) !== 0) t.hasStadium = true;
      return true;
    }
    return false;
  }

  /**
   * `BuildTownHouse` + `MakeTownHouse` (town_cmd.cpp:2775, 2565).
   *
   * The footprint tiles take **consecutive house ids** — north, +y, +x, +xy —
   * which is what the population-0 table rows are for (see `tryBuildHouse`).
   *
   * Construction stage: during worldgen a house is born complete except for a
   * 1-in-7 chance of a random stage 0..3, which is what gives a freshly
   * generated town its handful of scaffolded buildings. During play it starts at
   * stage 0 and ticks up, and **its population lands when it finishes**, not
   * when it starts (`AdvanceSingleHouseConstruction`, town_cmd.cpp:504).
   */
  private placeHouseTiles(
    t: Town, tile: number, foot: readonly number[], spec: HouseSpecFull, rnd: number,
  ): void {
    let stage = TOWN_HOUSE_COMPLETED;
    let counter = 0;
    if (this.worldgen) {
      if ((rnd & 0xffff) % 7 === 0) {
        stage = rnd & 0x3;
        if (stage !== TOWN_HOUSE_COMPLETED) counter = (rnd >>> 2) & 0x3;
      }
    } else {
      stage = 0;
    }
    const randomBits = (rnd >>> 8) & 0xff;

    foot.forEach((ft, i) => {
      makeHouseTile(this.map, ft, t.id, spec.id + i, stage, counter, randomBits);
    });
    t.numHouses++; // a multi-tile house counts once
    if (stage >= TOWN_HOUSE_COMPLETED) t.population += spec.population;
    this.updateRadius(t);
    this.buildVersion++; // render dirty-counter (R1.1)
  }

  /**
   * `AdvanceHouseConstruction` (town_cmd.cpp:516) — tick one house's stage,
   * fanning out over its footprint. Called from the tile loop.
   *
   * Only the north tile is passed in; the flags say how far the house extends,
   * exactly as `MakeTownHouse` used them to write the tiles.
   */
  advanceHouseConstruction(tile: number): void {
    const spec = HOUSE_FULL_BY_ID.get(getHouseType(this.map, tile));
    if (!spec) return;
    const foot = houseFootprintTiles(this.map, tile, spec.size);
    if (!foot) return;
    let completed = false;
    for (const ft of foot) {
      if (this.map.getTileType(ft) !== TileType.House) continue;
      if (isHouseCompleted(this.map, ft)) continue;
      if (incHouseConstructionTick(this.map, ft)) completed = true;
    }
    if (completed) {
      const t = this.towns.get(getHouseTownId(this.map, tile));
      if (t) {
        t.population += spec.population;
        this.updateRadius(t);
      }
      for (const ft of foot) resetHouseAge(this.map, ft);
      this.buildVersion++;
    }
  }

  /**
   * Q8 (spec 99): place one house by hand, for the scenario editor.
   *
   * The house is attached to the **nearest town**, because a house with no
   * town belongs to nothing that counts it — `numHouses`, the population, the
   * zone radius and every per-town statistic read that link. With no town on
   * the map at all this refuses rather than inventing one.
   *
   * Unlike `tryBuildHouse` this does not consult zone, year or climate: the
   * editor is where a designer overrides those deliberately.
   */
  placeHouse(tile: number, houseId: number): boolean {
    const spec = HOUSE_BY_ID.get(houseId);
    if (!spec) return false;
    if (this.map.getTileType(tile) !== TileType.Clear) return false;
    if (this.map.tileSlope(tile).slope !== Slope.Flat) return false;

    let nearest: Town | null = null;
    let bestDist = Infinity;
    for (const t of this.towns.values()) {
      const d = this.distSq(t, tile);
      if (d < bestDist) { bestDist = d; nearest = t; }
    }
    if (!nearest) return false;

    const foot = houseFootprintTiles(this.map, tile, spec.size);
    if (!foot) return false;
    for (const ft of foot) {
      if (this.map.getTileType(ft) !== TileType.Clear) return false;
      if (this.map.tileSlope(ft).slope !== Slope.Flat) return false;
    }
    for (const ft of foot) makeHouseTile(this.map, ft, nearest.id, spec.id);
    nearest.numHouses++;
    nearest.population += spec.population;
    this.updateRadius(nearest);
    this.buildVersion++;
    return true;
  }

  /** T5: is `tile` on a grid line of the town's 2×2/3×3 layout? */
  private onGridLine(t: Town, tile: number): boolean {
    const spacing = t.layout === 2 ? 3 : 4;
    const dx = Math.abs(this.map.tileX(tile) - this.map.tileX(t.xy));
    const dy = Math.abs(this.map.tileY(tile) - this.map.tileY(t.xy));
    return dx % spacing === 0 || dy % spacing === 0;
  }

  /** TownTickHandler — town_cmd.cpp:921-937. */
  tick(): void {
    for (const t of this.towns.values()) {
      if (!t.growing) continue;
      const i = t.growCounter - 1;
      if (i < 0) {
        if (this.growTown(t)) {
          t.growthRate = this.computeGrowthRate(t);
          t.growCounter = t.growthRate;
        } else {
          t.growCounter = Math.min(t.growthRate, TOWN_GROWTH_TICKS - 1);
        }
      } else {
        t.growCounter = i;
      }
    }
  }

  /**
   * House tile loop: generate passengers/mail (TileLoop_House semantics —
   * amount draws from Random() vs population/mail_generation), delivered to
   * the best-rated station whose catchment covers the house.
   */
  houseTileLoop(tile: number, tick: number): void {
    const houseId = getHouseType(this.map, tile);

    // R3 (spec 102 §3): an unfinished house advances instead of producing.
    // Upstream's `TileLoop_Town` returns straight after `AdvanceHouseConstruction`
    // (town_cmd.cpp:659) — a building site generates no passengers and no mail,
    // and its population is not counted until it tops out. This runs before the
    // `stations` guard because construction is not a cargo concern.
    if (!isHouseCompleted(this.map, tile)) {
      // Only the north tile drives the fan-out; the others are advanced by it.
      const full = HOUSE_FULL_BY_ID.get(houseId);
      if (full && (full.flags & BUILDING_HAS_1_TILE) !== 0) {
        this.advanceHouseConstruction(tile);
      }
      return;
    }
    incrementHouseAge(this.map, tile);

    if (!this.stations) return;
    const spec: HouseSpec | undefined = HOUSE_BY_ID.get(houseId);
    if (!spec) return;

    const r = this.rng.next();

    // Passengers: GB(r,0,8) < population → amount = GB(r,0,8)/8 + 1
    if ((r & 0xff) < spec.population) {
      const amount = ((r & 0xff) >> 3) + 1;
      this.deliverToStation(tile, 'passengers', amount, tick);
    }
    // Mail: GB(r,8,8) < mail_generation → amount/8+1
    if (((r >>> 8) & 0xff) < spec.mailGeneration) {
      const amount = (((r >>> 8) & 0xff) >> 3) + 1;
      this.deliverToStation(tile, 'mail', amount, tick);
    }

    // House modernization (T1, TileLoop_Town town_cmd.cpp:663-683) — strictly
    // AFTER the shared-stream pax/mail draws, on the dedicated RNG, so flag-off
    // play is byte-identical. Per-town countdown throttles it; when it hits 0 a
    // house is demolished and (usually) rebuilt from the current-year catalogue,
    // so towns modernize as newer house specs unlock. We don't track per-tile
    // house age, so the minimum_life / CanDeleteHouse gates are omitted (spec).
    if (this.vanillaTownsEnabled) {
      const town = this.towns.get(getHouseTownId(this.map, tile));
      if (town && town.growing) {
        if (town.timeUntilRebuild <= 0) {
          town.timeUntilRebuild = ((this.townExtRng.next() >>> 16) & 0xff) + HOUSE_REBUILD_BASE;
        } else if (--town.timeUntilRebuild === 0) {
          const rr = this.townExtRng.next();
          town.timeUntilRebuild = ((rr >>> 16) & 0xff) + HOUSE_REBUILD_BASE;
          this.demolishHouse(tile);
          if (((rr >>> 24) & 0xff) >= HOUSE_REBUILD_CHANCE_MIN) this.tryBuildHouse(town, tile, rr);
        }
      }
    }
  }

  /**
   * Demolish a house tile with the local-authority permission check + rating
   * penalty (ClearTile_Town, town_cmd.cpp:717). Refused when our rating with the
   * town is below the house's removal penalty; on success the rating drops by it.
   * Returns the removal cost, or an error string when refused.
   */
  clearHouseTile(tile: number, company = 1): { ok: boolean; cost: number; error?: string } {
    const town = this.nearestTown(tile);
    if (town && HOUSE_REMOVE_RATING_DECREASE > this.getRating(town, company)) {
      return {
        ok: false,
        cost: 0,
        error: 'Local authority refuses to allow you to remove this house',
      };
    }
    // Apply the rating penalty directly (not via applyConstructionRating, which is
    // gated on vanillaTownsEnabled): this is a player-initiated command, inert in
    // the replay corpus, so it stays determinism-safe.
    if (town) this.changeTownRating(town, -HOUSE_REMOVE_RATING_DECREASE, RATING_MINIMUM, company);
    this.demolishHouse(tile);
    return { ok: true, cost: HOUSE_CLEAR_COST };
  }

  /** Remove a house tile, crediting the town's counts back (T1, ClearTownHouse). */
  private demolishHouse(tile: number): void {
    const spec = HOUSE_BY_ID.get(getHouseType(this.map, tile));
    const town = this.towns.get(getHouseTownId(this.map, tile));
    if (town && spec) {
      town.numHouses = Math.max(0, town.numHouses - 1);
      town.population = Math.max(0, town.population - spec.population);
    }
    makeClear(this.map, tile, ClearGround.Grass, 3);
    this.buildVersion++; // render dirty-counter (R1.1)
  }

  private deliverToStation(tile: number, cargo: string, amount: number, tick: number): void {
    if (!this.stations) return;
    let best = null;
    let bestRating = -1;
    for (const st of this.stations.stations.values()) {
      if (!this.stations.catchmentContains(st, tile)) continue;
      const ge = st.goods.get(cargo);
      if (ge && ge.rating > bestRating) {
        bestRating = ge.rating;
        best = st;
      }
    }
    // R7 (spec 106 §1): the town's own tally, credited whether or not anyone
    // collected. Upstream books production unconditionally and transported only
    // for what `MoveGoodsToStation` moved (town_cmd.cpp:547-549) — booking them
    // together would make every town look perfectly served.
    this.creditSupply(tile, cargo, amount, best ? amount : 0);
    if (best) {
      this.stations.addCargo(best, cargo, amount, tick);
      // New Towns (T2): credit the owning town's monthly cargo-service tally.
      if (this.newTownsEnabled) {
        const town = this.towns.get(getHouseTownId(this.map, tile));
        if (town) town.cargoServedThisMonth += amount;
      }
    }
  }

  /** R7 (spec 106 §1): add to the owning town's current-month supply row. */
  private creditSupply(tile: number, cargo: string, produced: number, transported: number): void {
    const town = this.towns.get(getHouseTownId(this.map, tile));
    if (!town) return;
    let row = town.suppliedThisMonth.get(cargo);
    if (!row) {
      row = { production: 0, transported: 0 };
      town.suppliedThisMonth.set(cargo, row);
    }
    row.production += produced;
    row.transported += transported;
  }

  /** Worldgen: found n towns at random suitable tiles. */
  generateTowns(count: number): number {
    // R3 (spec 102 §3): houses placed during worldgen are born complete, bar a
    // 1-in-7 that starts part-built. `_generating_world` is a global upstream;
    // here it is a flag with a scope, restored in `finally` so an exception
    // cannot leave the manager thinking the world is still being generated.
    this.worldgen = true;
    try {
      return this.generateTownsInner(count);
    } finally {
      this.worldgen = false;
    }
  }

  private generateTownsInner(count: number): number {
    let founded = 0;
    let attempts = count * 30;
    while (founded < count && attempts-- > 0) {
      const r = this.rng.next();
      const tile = r & (this.map.size - 1);
      if (this.map.getTileType(tile) !== TileType.Clear) continue;
      if (getClearGround(this.map, tile) === ClearGround.Desert) continue;
      // Min distance between towns: 20 tiles
      let tooClose = false;
      for (const t of this.towns.values()) {
        if (this.distSq(t, tile) < 400) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      if (this.foundTown(tile)) founded++;
    }
    return founded;
  }
}

export { makeClear };
