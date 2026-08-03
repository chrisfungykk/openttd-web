/**
 * Towns: names, radius table, growth, house cargo generation.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { englishOriginalTownName } from '../../src/sim/data/townnames';
import { HOUSE_SPECS, HOUSE_FULL_BY_ID } from '../../src/sim/data/houses';
import { isHouseTile, getHouseType, houseFootprintTiles } from '../../src/sim/town';
import { RailType } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { TileType } from '../../src/sim/map';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

describe('town names (townname.cpp fixtures)', () => {
  it('deterministic per seed and plausible shape', () => {
    const a = englishOriginalTownName(0x12345678);
    const b = englishOriginalTownName(0x12345678);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(2);
  });

  it('word replacements applied (no Cunt/Slag/Slut artifacts)', () => {
    for (let s = 0; s < 20000; s += 37) {
      const name = englishOriginalTownName((s * 2654435761) >>> 0);
      expect(name).not.toMatch(/Cunt|Slag|Slut/);
    }
  });

  it('varied names across seeds', () => {
    const names = new Set<string>();
    for (let i = 0; i < 300; i++) names.add(englishOriginalTownName((i * 0x9e3779b9) >>> 0));
    expect(names.size).toBeGreaterThan(200);
  });
});

describe('house specs', () => {
  it('all 110 default houses ported', () => {
    expect(HOUSE_SPECS).toHaveLength(110);
  });
  it('reference row exact (id 0 Tall Office Block)', () => {
    const h = HOUSE_SPECS[0]!;
    expect(h.minYear).toBe(1963);
    expect(h.population).toBe(187);
    expect(h.mailGeneration).toBe(70);
    expect(h.removeRatingDecrease).toBe(140);
  });
});

function flatSim(seed = 0x8888): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('TownManager', () => {
  it('founds a town with name, roads, and initial houses', () => {
    const sim = flatSim();
    const s = sim.state;
    const town = s.townManager.foundTown(s.map.tileXY(60, 60));
    expect(town).not.toBeNull();
    expect(town!.name.length).toBeGreaterThan(0);
    expect(town!.numHouses).toBeGreaterThan(0);
    expect(town!.population).toBeGreaterThan(0);
    // Center is road
    expect(s.map.getTileType(s.map.tileXY(60, 60))).toBe(TileType.Road);
  });

  it('towns grow over time', () => {
    const sim = flatSim();
    const s = sim.state;
    const town = s.townManager.foundTown(s.map.tileXY(60, 60))!;
    const housesBefore = town.numHouses;
    sim.run(40000);
    expect(town.numHouses).toBeGreaterThan(housesBefore);
  });

  it('houses generate passengers into station catchment', () => {
    const sim = flatSim();
    const s = sim.state;
    // R3: the station goes down *before* the town, because the town is now
    // dense enough at founding to have taken these tiles. The point of the test
    // is that houses in catchment produce passengers, not that a particular
    // patch of map is free — and building first is also the honest ordering,
    // since a real player cannot place track through a house either.
    const res = s.stationManager.build(56, 58, 0, 1, 3, RailType.Rail, true);
    expect(res.ok).toBe(true);
    const town = s.townManager.foundTown(s.map.tileXY(60, 60))!;
    expect(town.numHouses).toBeGreaterThan(0);
    const st = s.stationManager.stations.get(res.stationId!)!;
    sim.run(15000);
    const pax = st.goods.get('passengers')!;
    expect(pax.waiting + (pax.hasRating ? 1 : 0)).toBeGreaterThan(0);
  });

  it('generateTowns places multiple towns deterministically', () => {
    const run = (): { count: number; hash: string } => {
      resetTrainIds();
      resetRvIds();
      const sim = flatSim(0x9999);
      const s = sim.state;
      const n = s.townManager.generateTowns(5);
      sim.run(2000);
      return { count: n, hash: sim.hash() };
    };
    const a = run();
    const b = run();
    expect(a.count).toBeGreaterThan(0);
    expect(a.hash).toBe(b.hash);
  });

  it('house tiles carry town id + house type', () => {
    const sim = flatSim();
    const s = sim.state;
    const town = s.townManager.foundTown(s.map.tileXY(60, 60))!;
    let tiles = 0;
    for (let t = 0; t < s.map.size; t++) {
      if (isHouseTile(s.map, t)) {
        expect(s.map.m2[t]).toBe(town.id);
        tiles++;
      }
    }
    // R3 (spec 102 §2.2): `numHouses` counts *houses*, and a multi-tile house
    // is one house on four tiles — so tiles >= houses, with equality only when
    // every house happens to be 1x1. This used to be an equality because
    // multi-tile placement was gated off by default and nothing could be built
    // but 1x1s.
    expect(tiles).toBeGreaterThanOrEqual(town.numHouses);
    expect(town.numHouses).toBeGreaterThan(0);
  });

  it('a multi-tile house occupies consecutive house ids across its footprint', () => {
    // The population-0, empty-climate rows in the spec table (0x08, 0x15-0x17,
    // 0x21…) are the *other tiles* of the houses above them: MakeTownHouse
    // writes type, type+1, type+2, type+3 over the footprint
    // (town_cmd.cpp:2565) and the renderer reads the per-tile id to pick the
    // right quarter of the sprite. Deleting them as "junk rows" would break
    // every large building.
    const sim = flatSim();
    const s = sim.state;
    s.townManager.foundTown(s.map.tileXY(60, 60));
    sim.run(60000);

    let checked = 0;
    for (let t = 0; t < s.map.size; t++) {
      if (!isHouseTile(s.map, t)) continue;
      const id = getHouseType(s.map, t);
      const spec = HOUSE_FULL_BY_ID.get(id);
      // Only the north tile of a multi-tile house carries a placeable spec.
      if (!spec || spec.size === '1x1') continue;
      const foot = houseFootprintTiles(s.map, t, spec.size);
      if (!foot) continue;
      foot.forEach((ft, i) => {
        expect(isHouseTile(s.map, ft)).toBe(true);
        expect(getHouseType(s.map, ft)).toBe(id + i);
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});
