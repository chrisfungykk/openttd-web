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
import { TunnelBridgeBuilder } from './tunnelbridge';
import { Terraformer } from './terraform';
import { HOUSE_SPECS, HOUSE_BY_ID, HouseSpec } from './data/houses';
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

  /** Local-authority state (P10b, town.h:82-86). Lazily populated — empty in
   *  normal play, so guarded out of the hash until used. */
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

export function makeHouseTile(map: GameMap, t: number, townId: number, houseId: number): void {
  map.setTileType(t, TileType.House);
  map.m1[t] = 0;
  map.m2[t] = townId;
  map.m3[t] = (houseId >> 8) & 0x1; // high bit
  map.m4[t] = houseId & 0xff;
  map.m5[t] = 0;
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
  ) {
    this.roadBuilder = new RoadBuilder(map, this.prices);
  }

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

  /** House zone of a tile for this town (0 edge..4 centre, -1 outside). */
  zoneOf(t: Town, tile: number): number {
    const d = this.distSq(t, tile);
    // Zone = innermost zone whose radius contains the tile (upstream GetTownRadiusGroup)
    let zone = -1;
    for (let z = 0; z < 5; z++) {
      if (t.zoneRadius[z]! > 0 && d < t.zoneRadius[z]!) zone = z;
    }
    if (zone === -1 && d < (t.zoneRadius[0]! || 4)) zone = 0;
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

  /** Found a town at a tile (worldgen or command). */
  foundTown(tile: number, opts?: FoundTownOptions): Town | null {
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
        // Try building a house on a random side of this road tile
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

  /** Pick and place a house matching climate/zone/year. */
  private tryBuildHouse(t: Town, tile: number, r: number): boolean {
    const zone = this.zoneOf(t, tile);
    if (zone < 0) return false;

    // T6: multi-tile houses (1x2/2x1/2x2) only when townBuildsEnabled; otherwise
    // 1x1 only, so the off path (and the determinism snapshot) is unchanged.
    const allowMulti = this.townBuildsEnabled;
    const candidates = HOUSE_SPECS.filter(
      (h) =>
        h.climates.includes('T') &&
        h.zones.includes(zone) &&
        h.minYear <= this.currentYear &&
        (allowMulti || h.size === '1x1') &&
        h.population > 0,
    );
    if (candidates.length === 0) return false;

    // Q3 (spec 95 §1): upstream weights the pick by `HouseSpec::probability`
    // and samples *without replacement*, retrying when a drawn house fails a
    // later check. Ours picked uniformly and gave up on first failure.
    //
    // Opt-in, and the reason is precise: the weighted walk consumes a
    // different number of random values, so switching unconditionally would
    // move every worldgen hash even with no GRF loaded (spec 95 §6).
    const spec = this.grfHousesEnabled
      ? this.pickWeightedHouse(candidates, r)
      : candidates[(r >>> 16) % candidates.length]!;
    if (!spec) return false;
    const foot = houseFootprintTiles(this.map, tile, spec.size);
    if (!foot) return false;
    for (const ft of foot) {
      if (this.map.getTileType(ft) !== TileType.Clear || this.map.tileSlope(ft).slope !== Slope.Flat) {
        return false;
      }
    }
    for (const ft of foot) makeHouseTile(this.map, ft, t.id, spec.id);
    t.numHouses++; // a multi-tile house counts once
    t.population += spec.population;
    this.updateRadius(t);
    this.buildVersion++; // render dirty-counter (R1.1)
    return true;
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
    if (!this.stations) return;
    const houseId = getHouseType(this.map, tile);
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
    if (best) {
      this.stations.addCargo(best, cargo, amount, tick);
      // New Towns (T2): credit the owning town's monthly cargo-service tally.
      if (this.newTownsEnabled) {
        const town = this.towns.get(getHouseTownId(this.map, tile));
        if (town) town.cargoServedThisMonth += amount;
      }
    }
  }

  /** Worldgen: found n towns at random suitable tiles. */
  generateTowns(count: number): number {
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
