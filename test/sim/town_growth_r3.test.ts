/**
 * R3 (spec 102) — town growth parity.
 *
 * The v1.0.0 review compared our towns against `ref/screen_reference/city.png`
 * and found them flat and repetitive. The cause was never the art: the retro
 * tier already carries all 127 completed-stage sprites *and* the
 * construction-stage rows. It was `tryBuildHouse`, which filtered the 110-house
 * table down to about 23 reachable entries and never advanced a construction
 * stage:
 *
 *   - `climates.includes('T')` — hardcoded temperate, on every map;
 *   - `population > 0` — parks, statues and fountains never grew;
 *   - multi-tile placement behind a flag that defaulted off — no towers, no
 *     stadium, no mall, no hotel;
 *   - `m5` written as zero — every house born finished, no scaffolding ever.
 *
 * These tests are about the *outcome*, because that is what was wrong. A test
 * that only checked "a house was placed" passed throughout.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import {
  getHouseType, isHouseTile, isHouseCompleted, houseBuildingStage,
  houseFootprintTiles, TOWN_HOUSE_COMPLETED,
} from '../../src/sim/town';
import {
  HOUSE_SPECS_FULL, HOUSE_FULL_BY_ID, BuildingFlag, HouseZone,
  BUILDING_HAS_1_TILE, footprintOf,
} from '../../src/sim/data/houses';

function flatSim(seed = 0x8888, landscape: 'temperate' | 'arctic' | 'tropic' = 'temperate'): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128, landscape });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  s.townManager.landscape = landscape;
  return sim;
}

/**
 * Drive growth directly rather than through `sim.run`.
 *
 * A town's growth rate with no stations is ~11k ticks per attempt
 * (`GetNormalGrowthRate`, town_cmd.cpp:3836), so `sim.run(80000)` buys about
 * seven attempts — enough to see *a* house, nowhere near enough to see the
 * distribution these tests are about. `growTown` is what the tick handler
 * calls; calling it directly is the same code path at a useful rate, and it is
 * how the existing T5/T6/T7 tests reach it.
 */
function grow(sim: Simulation, town: unknown, n: number): void {
  const tm = sim.state.townManager as unknown as { growTown(t: unknown): boolean };
  for (let i = 0; i < n; i++) tm.growTown.call(sim.state.townManager, town);
}

/** Every house tile on the map, as its (placeable) spec where it has one. */
function builtSpecs(sim: Simulation): typeof HOUSE_SPECS_FULL[number][] {
  const out: typeof HOUSE_SPECS_FULL[number][] = [];
  const m = sim.state.map;
  for (let t = 0; t < m.size; t++) {
    if (m.getTileType(t) !== TileType.House) continue;
    const spec = HOUSE_FULL_BY_ID.get(getHouseType(m, t));
    // Continuation tiles carry a spec with no placeable flag; skip them so a
    // 2x2 counts once.
    if (spec && (spec.flags & BUILDING_HAS_1_TILE) !== 0) out.push(spec);
  }
  return out;
}

describe('the availability mask (spec 102 §1.2)', () => {
  it('carries both the town zone and the climate in one value', () => {
    // The temperate town-centre office at 0x00: zone 4 + temperate.
    const office = HOUSE_FULL_BY_ID.get(0x00)!;
    expect(office.availability & HouseZone.TownCentre).toBeTruthy();
    expect(office.availability & HouseZone.ClimateTemperate).toBeTruthy();
    expect(office.availability & HouseZone.ClimateSubtropic).toBeFalsy();
  });

  it('splits arctic above and below the snow line', () => {
    // 0x04 and 0x05 are the same building; upstream distinguishes them only by
    // which side of the snow line they may stand on. Our first extraction
    // carried the `Aa`/`Ab` codes and nothing ever read them.
    const below = HOUSE_FULL_BY_ID.get(0x04)!;
    const above = HOUSE_FULL_BY_ID.get(0x05)!;
    expect(below.availability & HouseZone.ClimateSubarcticBelowSnow).toBeTruthy();
    expect(below.availability & HouseZone.ClimateSubarcticAboveSnow).toBeFalsy();
    expect(above.availability & HouseZone.ClimateSubarcticAboveSnow).toBeTruthy();
    expect(above.availability & HouseZone.ClimateSubarcticBelowSnow).toBeFalsy();
  });
});

describe('the house table (spec 102 §1)', () => {
  it('has all 110 rows with the extended fields joined on', () => {
    expect(HOUSE_SPECS_FULL).toHaveLength(110);
    for (const h of HOUSE_SPECS_FULL) expect(h.probability).toBe(16);
  });

  it('marks continuation tiles as unplaceable rather than population-zero', () => {
    // 0x15-0x17 are the other three tiles of the stadium at 0x14. They have
    // population 0, which is what the old filter keyed off — but so do parks
    // and statues, which *are* placeable. The real distinction is the flag.
    const stadium = HOUSE_FULL_BY_ID.get(0x14)!;
    expect(stadium.flags & BuildingFlag.Size2x2).toBeTruthy();
    expect(stadium.flags & BuildingFlag.IsStadium).toBeTruthy();
    for (const id of [0x15, 0x16, 0x17]) {
      expect(HOUSE_FULL_BY_ID.get(id)!.flags & BUILDING_HAS_1_TILE).toBe(0);
    }
    // A park: population 0 and *placeable*. The old filter threw it away.
    const park = HOUSE_FULL_BY_ID.get(0x0b)!;
    expect(park.population).toBe(0);
    expect(park.flags & BUILDING_HAS_1_TILE).toBeTruthy();
  });

  it('derives the footprint from the flags, matching the size string', () => {
    for (const h of HOUSE_SPECS_FULL) {
      if ((h.flags & BUILDING_HAS_1_TILE) === 0) continue;
      const { w, h: hh } = footprintOf(h.flags);
      expect(`${w}x${hh}`).toBe(h.size);
    }
  });

  it('records the twelve houses that stop being buildable', () => {
    // `max_year` is not a formality — a dozen rows have a real one, and a town
    // growing through the 1950s should stop placing them.
    const expiring = HOUSE_SPECS_FULL.filter((h) => h.maxYear < 5000000);
    expect(expiring.length).toBe(12);
  });
});

describe('what a grown town actually contains (spec 102 §0)', () => {
  it('builds multi-tile houses, not only 1x1', () => {
    const sim = flatSim();
    const town = sim.state.townManager.foundTown(sim.state.map.tileXY(60, 60))!;
    grow(sim, town, 400);
    const specs = builtSpecs(sim);
    expect(specs.length).toBeGreaterThan(5);
    const multi = specs.filter((s) => s.size !== '1x1');
    expect(multi.length).toBeGreaterThan(0);
  });

  it('builds population-zero amenities (parks, statues, fountains)', () => {
    // These were unreachable for the whole life of the project: the
    // `population > 0` filter excluded every one of them, which is also why
    // the towns had no green in them at all.
    //
    // They live in the inner zones (the park at 0x0B is zone 2 only, the
    // fountain at 0x0A zone 4 only), so the fixture is a *city* — a town has to
    // be big enough to have an inner zone before an amenity is even a
    // candidate. `zoneRadius` only opens zone 2 upward at ~24 houses.
    const sim = flatSim(0xabcd);
    const tm = sim.state.townManager;
    const towns = ([[40, 40], [90, 90], [40, 90], [90, 40]] as const)
      .map(([x, y]) => tm.foundTown(sim.state.map.tileXY(x, y), { size: 3, city: true, layout: 0 })!);
    for (const t of towns) grow(sim, t, 600);

    expect(towns.some((t) => t.numHouses >= 24)).toBe(true);
    const amenities = builtSpecs(sim).filter((s) => s.population === 0);
    expect(amenities.length).toBeGreaterThan(0);
  });

  /**
   * The candidate pool is what this phase actually changed, and it is the
   * honest thing to measure.
   *
   * A grown town does not exhibit all of it, because our `growTown` is a
   * 30-step random walk from the town centre rather than upstream's
   * `GrowTownAtRoad` iteration over the road network — a town saturates around
   * 30 houses and stops reaching new zones. That limit predates R3 and is
   * unchanged by it; what R3 changed is how many specs are *eligible* at each
   * tile, which is the number the flat skyline came from.
   */
  it('offers a far larger candidate pool than the old filter allowed', () => {
    const poolFor = (climateBit: number): Set<number> => {
      const ids = new Set<number>();
      for (let zone = 0; zone < 5; zone++) {
        const zones = (1 << zone) | climateBit;
        for (const h of HOUSE_SPECS_FULL) {
          if ((h.availability & zones) !== zones) continue;
          if ((h.flags & BUILDING_HAS_1_TILE) === 0) continue;
          ids.add(h.id);
        }
      }
      return ids;
    };

    // The old filter: temperate-only, population > 0, 1x1 only — 23 specs, and
    // never any other climate at all.
    const old = HOUSE_SPECS_FULL.filter(
      (h) => h.climates.includes('T') && h.population > 0 && h.size === '1x1',
    );
    expect(old).toHaveLength(23);

    expect(poolFor(HouseZone.ClimateTemperate).size).toBeGreaterThan(old.length);
    // And the four climates that were previously unreachable in their entirety.
    for (const bit of [
      HouseZone.ClimateSubtropic,
      HouseZone.ClimateSubarcticBelowSnow,
      HouseZone.ClimateSubarcticAboveSnow,
      HouseZone.ClimateToyland,
    ]) {
      expect(poolFor(bit).size).toBeGreaterThan(10);
    }
  });

  it('gives a town at most one church and one stadium', () => {
    const sim = flatSim(0x77);
    const town = sim.state.townManager.foundTown(sim.state.map.tileXY(60, 60))!;
    grow(sim, town, 600);
    const specs = builtSpecs(sim);
    const churches = specs.filter((s) => (s.flags & BuildingFlag.IsChurch) !== 0);
    const stadiums = specs.filter((s) => (s.flags & BuildingFlag.IsStadium) !== 0);
    expect(churches.length).toBeLessThanOrEqual(1);
    expect(stadiums.length).toBeLessThanOrEqual(1);
    expect(town.hasChurch).toBe(churches.length === 1);
    expect(town.hasStadium).toBe(stadiums.length === 1);
  });
});

describe('climate reachability (spec 102 §1.2)', () => {
  it('a tropic map builds subtropic houses and no temperate-only ones', () => {
    const sim = flatSim(0x5150, 'tropic');
    const town = sim.state.townManager.foundTown(sim.state.map.tileXY(60, 60))!;
    grow(sim, town, 300);
    const specs = builtSpecs(sim);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) {
      expect(s.availability & HouseZone.ClimateSubtropic).toBeTruthy();
    }
  });

  it('an arctic map respects the snow line per tile', () => {
    const sim = flatSim(0x2020, 'arctic');
    const s = sim.state;
    // Half the map above the snow line, half below.
    s.townManager.snowLine = 4;
    for (let y = 0; y < s.map.sizeY; y++) {
      for (let x = 0; x < s.map.sizeX; x++) {
        s.map.setTileHeight(s.map.tileXY(x, y), x < 64 ? 2 : 6);
      }
    }
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    const town = s.townManager.foundTown(s.map.tileXY(30, 60))!;
    grow(sim, town, 400);

    for (let t = 0; t < s.map.size; t++) {
      if (s.map.getTileType(t) !== TileType.House) continue;
      const spec = HOUSE_FULL_BY_ID.get(getHouseType(s.map, t));
      if (!spec || (spec.flags & BUILDING_HAS_1_TILE) === 0) continue;
      const above = s.map.tileSlope(t).maxH > s.townManager.snowLine;
      const bit = above ? HouseZone.ClimateSubarcticAboveSnow : HouseZone.ClimateSubarcticBelowSnow;
      expect(spec.availability & bit).toBeTruthy();
    }
  });
});

describe('construction stages (spec 102 §3)', () => {
  it('a house founded during worldgen stands complete', () => {
    // `foundTown` runs with the worldgen flag set, as upstream's
    // `CmdFoundTown` does (town_cmd.cpp:2250) — a town is worth something the
    // day it appears rather than being a field of scaffolding. A 1-in-7 may
    // still start part-built, so this asserts the majority, not all.
    const sim = flatSim();
    sim.state.townManager.foundTown(sim.state.map.tileXY(60, 60));
    const m = sim.state.map;
    let done = 0;
    let building = 0;
    for (let t = 0; t < m.size; t++) {
      if (!isHouseTile(m, t)) continue;
      if (isHouseCompleted(m, t)) done++;
      else building++;
    }
    expect(done).toBeGreaterThan(0);
    expect(done).toBeGreaterThan(building);
  });

  it('a house built during play starts at stage 0 and ticks up', () => {
    const sim = flatSim(0x99);
    const s = sim.state;
    const town = s.townManager.foundTown(s.map.tileXY(60, 60))!;

    // Find a tile that gets a house during *play*, and watch it top out. The
    // houses standing after `foundTown` are worldgen ones and are already
    // finished (previous test), so anything new here started at stage 0.
    const before = new Set<number>();
    for (let t = 0; t < s.map.size; t++) if (isHouseTile(s.map, t)) before.add(t);

    grow(sim, town, 50);
    let watched = -1;
    for (let t = 0; t < s.map.size; t++) {
      if (isHouseTile(s.map, t) && !before.has(t)) { watched = t; break; }
    }
    expect(watched).toBeGreaterThanOrEqual(0);
    expect(isHouseCompleted(s.map, watched)).toBe(false);
    expect(houseBuildingStage(s.map, watched)).toBe(0);

    // The stage only ever goes up, and the population lands on completion —
    // not at placement, which is where our old code added it.
    let stage = houseBuildingStage(s.map, watched);
    const popBefore = town.population;
    // The tile loop visits each tile roughly every 256 ticks, and a house needs
    // four stage rollovers of eight ticks each, so this is generous rather than
    // tuned.
    for (let i = 0; i < 300000 && !isHouseCompleted(s.map, watched); i++) {
      sim.tick();
      const now = houseBuildingStage(s.map, watched);
      expect(now).toBeGreaterThanOrEqual(stage);
      stage = now;
    }
    expect(isHouseCompleted(s.map, watched)).toBe(true);
    expect(houseBuildingStage(s.map, watched)).toBe(TOWN_HOUSE_COMPLETED);
    expect(town.population).toBeGreaterThan(popBefore);
  });

  it('advances every tile of a multi-tile house together', () => {
    const sim = flatSim(0xfeed);
    const s = sim.state;
    s.townManager.foundTown(s.map.tileXY(60, 60));
    sim.run(60000);

    let checked = 0;
    for (let t = 0; t < s.map.size; t++) {
      if (!isHouseTile(s.map, t)) continue;
      const spec = HOUSE_FULL_BY_ID.get(getHouseType(s.map, t));
      if (!spec || spec.size === '1x1' || (spec.flags & BUILDING_HAS_1_TILE) === 0) continue;
      const foot = houseFootprintTiles(s.map, t, spec.size);
      if (!foot) continue;
      const stages = foot.map((ft) => houseBuildingStage(s.map, ft));
      expect(new Set(stages).size).toBe(1);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});
