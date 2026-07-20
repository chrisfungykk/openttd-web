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
import type { Randomizer } from './random';
import { ClearGround, getClearGround, makeClear } from './clear';
import { RoadBits, RoadBuilder, isRoadTile, makeRoadNormal } from './road';
import { HOUSE_SPECS, HouseSpec } from './data/houses';
import { englishOriginalTownName } from './data/townnames';
import { StationManager } from './station';
import { Prices } from './prices';

export const TOWN_GROWTH_TICKS = 70;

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

/** TownTicksToGameTicks — town.h:348. */
function townTicksToGameTicks(ticks: number): number {
  return (Math.min(ticks, 930) + 1) * TOWN_GROWTH_TICKS - 1;
}

export class Town {
  readonly id: number;
  name: string;
  /** Center tile. */
  xy: number;
  numHouses = 0;
  population = 0;
  growCounter = 0;
  growthRate = 0;
  growing = true;
  fundBuildingsMonths = 0;
  zoneRadius: readonly number[] = ZONE_RADIUS_TABLE[0]!;

  constructor(id: number, xy: number, name: string) {
    this.id = id;
    this.xy = xy;
    this.name = name;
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

export function isHouseTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.House;
}

export function getHouseType(map: GameMap, t: number): number {
  return ((map.m3[t]! & 0x1) << 8) | map.m4[t]!;
}

export function getHouseTownId(map: GameMap, t: number): number {
  return map.m2[t]!;
}

export class TownManager {
  towns = new Map<number, Town>();
  private nextId = 1;
  private roadBuilder: RoadBuilder;

  constructor(
    private map: GameMap,
    private rng: Randomizer,
    prices: Prices,
    private stations: StationManager | null = null,
    /** Game year for house min-year checks (calendar model P9; fixed 1970 default). */
    public currentYear = 1970,
  ) {
    this.roadBuilder = new RoadBuilder(map, prices);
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

  /** Found a town at a tile (worldgen or command). */
  foundTown(tile: number): Town | null {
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

    // Seed houses: grow a few times immediately
    this.updateRadius(town);
    for (let i = 0; i < 12; i++) this.growTown(town);
    town.growthRate = this.computeGrowthRate(town);
    town.growCounter = town.growthRate;
    return town;
  }

  /** Growth rate — town_cmd.cpp:3843-3857. */
  private computeGrowthRate(t: Town): number {
    const n = this.countActiveStations(t);
    const m = GROW_COUNT_VALUES[t.fundBuildingsMonths !== 0 ? 0 : 1]![Math.min(n, 5)]!;
    // town_growth_rate setting def 2 (normal): multiplier = 2-1 = 1
    const shifted = m >> 1;
    return townTicksToGameTicks(Math.trunc(shifted / (Math.trunc(t.numHouses / 50) + 1)));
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

      // Extend road with 1-in-4 chance at walk frontier
      if (((r >>> 8) & 3) === 0) {
        const bits = dir === 0 || dir === 2 ? RoadBits.X : RoadBits.Y;
        this.roadBuilder.build(nt, bits, true);
        cur = nt;
        built = true;
      }
    }
    return built;
  }

  /** Pick and place a house matching climate/zone/year. */
  private tryBuildHouse(t: Town, tile: number, r: number): boolean {
    const zone = this.zoneOf(t, tile);
    if (zone < 0) return false;

    const candidates = HOUSE_SPECS.filter(
      (h) =>
        h.climates.includes('T') &&
        h.zones.includes(zone) &&
        h.minYear <= this.currentYear &&
        h.size === '1x1' && // multi-tile in follow-up pass this phase
        h.population > 0,
    );
    if (candidates.length === 0) return false;

    const spec = candidates[(r >>> 16) % candidates.length]!;
    makeHouseTile(this.map, tile, t.id, spec.id);
    t.numHouses++;
    t.population += spec.population;
    this.updateRadius(t);
    return true;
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
    const spec: HouseSpec | undefined = HOUSE_SPECS.find((h) => h.id === houseId);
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
    if (best) this.stations.addCargo(best, cargo, amount, tick);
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
