/**
 * Q3 (spec 95) — the NewGRF specs reaching live gameplay: the weighted house
 * pick, the override registry, cargo acceptance, and the industry behaviours
 * and multipliers our model had flattened.
 *
 * Expected values are `town_cmd.cpp:2814-2936`, `town_cmd.cpp:805-864`,
 * `house.h:140-144`, `newgrf_house.cpp:368-375,436-445`,
 * `industrytype.h:59-118`, `industry_cmd.cpp:1048-1231` and `economy.cpp:1161`.
 */

import { describe, expect, it } from 'vitest';
import {
  CLIMATE_LETTER_BIT, INVALID_HOUSE_ID, INDUSTRY_CUT_TREE_TICKS,
  IndustryBehaviour, LUMBER_MILL_CARGO_PER_TREE, MAX_STORABLE_HOUSE_ID,
  NEW_HOUSE_OFFSET, availabilityCovers, defaultInputMultiplier, farmFieldSize,
  farmFieldType, farmFieldViable, houseClimateBit, houseVar61, houseVar67,
  layoutBounds, layoutOrder, lettersCoverClimate, multiplyInput,
  newHouseOverrideManager, pickWeighted, resolveHouseAcceptance, takeCandidate,
  totalProbability, translatedHouseId, type HouseCandidate,
} from '../../src/sim/newgrf_gameplay';
import { HouseZone, packHouseZones } from '../../src/sim/newgrf_houses';
import { INDUSTRY_PRODUCE_TICKS, Industry } from '../../src/sim/industry';
import { Simulation } from '../../src/sim';
import { TileType } from '../../src/sim/map';
import { ClearGround, getClearGround, makeClear } from '../../src/sim/clear';

describe('§1 the climate bridge', () => {
  it('maps our climate letters onto upstream HouseZones bits', () => {
    expect(CLIMATE_LETTER_BIT['T']).toBe(HouseZone.ClimateTemperate);
    expect(CLIMATE_LETTER_BIT['Y']).toBe(HouseZone.ClimateToyland);
  });

  it('arctic is two letters for one climate, split on the snow line', () => {
    // The reason houseClimateBit needs the altitude: an arctic map has two
    // different house rosters (town_cmd.cpp:2831).
    expect(houseClimateBit('arctic', false)).toBe(HouseZone.ClimateSubarcticBelowSnow);
    expect(houseClimateBit('arctic', true)).toBe(HouseZone.ClimateSubarcticAboveSnow);
    expect(CLIMATE_LETTER_BIT['Ab']).toBe(HouseZone.ClimateSubarcticBelowSnow);
    expect(CLIMATE_LETTER_BIT['Aa']).toBe(HouseZone.ClimateSubarcticAboveSnow);
  });

  it('the altitude is ignored for every other climate', () => {
    expect(houseClimateBit('tropic', true)).toBe(HouseZone.ClimateSubtropic);
    expect(houseClimateBit('temperate', true)).toBe(HouseZone.ClimateTemperate);
  });

  it('an original spec\'s letters answer the same question', () => {
    expect(lettersCoverClimate(['T', 'Ab', 'S'], HouseZone.ClimateTemperate)).toBe(true);
    expect(lettersCoverClimate(['T'], HouseZone.ClimateToyland)).toBe(false);
  });
});

describe('§1 availability is All(), not Any()', () => {
  const avail = packHouseZones(
    (1 << 2) | (1 << 3), // zones 2 and 3
    1 << (HouseZone.ClimateTemperate - 11), // temperate
  );

  it('needs both the zone and the climate', () => {
    expect(availabilityCovers(avail, 2, HouseZone.ClimateTemperate)).toBe(true);
    expect(availabilityCovers(avail, 3, HouseZone.ClimateTemperate)).toBe(true);
  });

  it('rejects the right zone in the wrong climate', () => {
    // The `All` semantics: a spec listing every zone but the wrong climate is
    // excluded, not accepted.
    expect(availabilityCovers(avail, 2, HouseZone.ClimateToyland)).toBe(false);
  });

  it('rejects the right climate in the wrong zone', () => {
    expect(availabilityCovers(avail, 0, HouseZone.ClimateTemperate)).toBe(false);
  });
});

describe('§1 the weighted pick (town_cmd.cpp:2866-2877)', () => {
  const pool = (): HouseCandidate[] => ([
    { houseId: 10, probability: 1 },
    { houseId: 20, probability: 3 },
    { houseId: 30, probability: 6 },
  ]);

  it('picks by weight, not by index', () => {
    const p = pool();
    expect(totalProbability(p)).toBe(10);
    expect(p[pickWeighted(p, 0)]!.houseId).toBe(10); // r < 1
    expect(p[pickWeighted(p, 1)]!.houseId).toBe(20); // 1 <= r < 4
    expect(p[pickWeighted(p, 3)]!.houseId).toBe(20);
    expect(p[pickWeighted(p, 4)]!.houseId).toBe(30); // 4 <= r < 10
    expect(p[pickWeighted(p, 9)]!.houseId).toBe(30);
  });

  it('a zero-weight candidate is never picked', () => {
    const p: HouseCandidate[] = [
      { houseId: 1, probability: 0 },
      { houseId: 2, probability: 5 },
    ];
    for (let r = 0; r < 5; r++) expect(p[pickWeighted(p, r)]!.houseId).toBe(2);
  });

  it('removal is swap-with-back, which reorders the rest', () => {
    // Not a splice: the order of the remaining candidates changes, and the
    // next pickWeighted walks that order — a stable removal would draw a
    // different house from the same random value.
    const p = pool();
    const max = takeCandidate(p, 0, 10);
    expect(max).toBe(9);
    expect(p.map((c) => c.houseId)).toEqual([30, 20]);
  });

  it('sampling without replacement shrinks the pool and the total', () => {
    const p = pool();
    let max = totalProbability(p);
    max = takeCandidate(p, pickWeighted(p, 4), max); // takes id 30, weight 6
    expect(max).toBe(4);
    expect(p).toHaveLength(2);
    expect(totalProbability(p)).toBe(4);
  });
});

describe('§2 the house override registry', () => {
  it('is sized to what a tile can actually store, not upstream\'s 4096', () => {
    // makeHouseTile packs the id into m3 bit 0 + m4 (town.ts:130-140).
    expect(MAX_STORABLE_HOUSE_ID).toBe(511);
    const m = newHouseOverrideManager();
    expect(m.maxOffset).toBe(NEW_HOUSE_OFFSET);
    expect(m.maxEntities).toBe(512);
    expect(m.invalidId).toBe(INVALID_HOUSE_ID);
  });

  it('allocates GRF houses above the 110 originals', () => {
    const m = newHouseOverrideManager();
    expect(m.addEntityId(0, 'GRF1', 0)).toBe(NEW_HOUSE_OFFSET);
  });

  it('translation is on read, so an existing tile becomes the new house', () => {
    // house.h:140-144 — GetHouseType runs every map read through this, which is
    // why an override applies to a game already in progress.
    const overrides = new Map([[5, 200]]);
    const lookup = (id: number) => overrides.get(id) ?? INVALID_HOUSE_ID;
    expect(translatedHouseId(5, lookup)).toBe(200);
    expect(translatedHouseId(6, lookup)).toBe(6);
  });

  it('var 0x61 counts the game id allocated for a GRF-local id', () => {
    const m = newHouseOverrideManager();
    const gameId = m.addEntityId(7, 'GRF1', 0);
    const counts = new Map([[gameId, 4]]);
    expect(houseVar61(true, 'GRF1', 7, m, (id) => counts.get(id) ?? 0)).toBe(4);
  });

  it('var 0x61 is 0 for a spec with no GRF, or a local id it never defined', () => {
    const m = newHouseOverrideManager();
    m.addEntityId(7, 'GRF1', 0);
    expect(houseVar61(false, 'GRF1', 7, m, () => 99)).toBe(0);
    expect(houseVar61(true, 'GRF1', 8, m, () => 99)).toBe(0);
  });

  it('var 0x67 has three distinct answers, and they are not interchangeable', () => {
    const m = newHouseOverrideManager();
    const gameId = m.addEntityId(3, 'GRF1', 0);
    const toNum = (g: string) => (g === 'GRF1' ? 0xdeadbeef : 0);
    // Not a house tile at all:
    expect(houseVar67(false, gameId, m, toNum)).toBe(0xffffffff);
    // An *original* house — no GRF, so 0, which is not the same as "no tile":
    expect(houseVar67(true, 42, m, toNum)).toBe(0);
    // A GRF house:
    expect(houseVar67(true, gameId, m, toNum)).toBe(0xdeadbeef);
  });
});

describe('§3 house cargo acceptance (town_cmd.cpp:805-846)', () => {
  const table = { cargoes: ['passengers', 'mail', 'goods'], amounts: [8, 3, 4] };

  it('with no callbacks the table stands', () => {
    const r = resolveHouseAcceptance(table.cargoes, table.amounts, 'temperate');
    expect(r.cargoes).toEqual(table.cargoes);
    expect(r.amounts).toEqual(table.amounts);
  });

  it('CBID_HOUSE_ACCEPT_CARGO replaces types only, in 5-bit fields', () => {
    // The amounts still come from the table — this callback says *what*, not
    // how much.
    const cb = 1 | (2 << 5) | (3 << 10);
    const r = resolveHouseAcceptance(table.cargoes, table.amounts, 'temperate', {
      acceptCargoCallback: cb,
      translateCargo: (id) => `c${id}`,
    });
    expect(r.cargoes).toEqual(['c1', 'c2', 'c3']);
    expect(r.amounts).toEqual([8, 3, 4]);
  });

  it('CBID_HOUSE_CARGO_ACCEPTANCE replaces amounts, in 4-bit fields', () => {
    const cb = 5 | (6 << 4) | (7 << 8);
    const r = resolveHouseAcceptance(table.cargoes, table.amounts, 'temperate', {
      cargoAcceptanceCallback: cb,
    });
    expect(r.amounts).toEqual([5, 6, 7]);
    expect(r.cargoes).toEqual(table.cargoes);
  });

  it('bit 12 sends slot 2 to food — but only outside temperate', () => {
    const cb = (1 << 12) | 3;
    expect(resolveHouseAcceptance(table.cargoes, table.amounts, 'arctic', {
      cargoAcceptanceCallback: cb,
    }).cargoes[2]).toBe('food');
    // Temperate ignores the bit entirely (:833).
    expect(resolveHouseAcceptance(table.cargoes, table.amounts, 'temperate', {
      cargoAcceptanceCallback: cb,
    }).cargoes[2]).toBe('goods');
  });

  it('both callbacks together: types from the first, amounts from the second', () => {
    const r = resolveHouseAcceptance(table.cargoes, table.amounts, 'temperate', {
      acceptCargoCallback: 1 | (2 << 5) | (3 << 10),
      cargoAcceptanceCallback: 9 | (8 << 4) | (7 << 8),
      translateCargo: (id) => `c${id}`,
    });
    expect(r.cargoes).toEqual(['c1', 'c2', 'c3']);
    expect(r.amounts).toEqual([9, 8, 7]);
  });
});

describe('§4 IndustryBehaviour (industrytype.h:59-82)', () => {
  it('has the bit values of the *current* enum', () => {
    // The names in the plan came from an older OpenTTD; these are the ones at
    // the pin. BuiltOnDesert / BuiltOnSnow / DontIncrTwice do not exist.
    expect(IndustryBehaviour.PlantFields).toBe(1 << 0);
    expect(IndustryBehaviour.CutTrees).toBe(1 << 1);
    expect(IndustryBehaviour.BuiltOnWater).toBe(1 << 2);
    expect(IndustryBehaviour.DontIncrProd).toBe(1 << 7);
    expect(IndustryBehaviour.AIAirShipRoutes).toBe(1 << 10);
    expect(IndustryBehaviour.NoPaxProdClamp).toBe(1 << 19);
  });

  it('trees are chopped at half the production cadence', () => {
    expect(INDUSTRY_CUT_TREE_TICKS).toBe(INDUSTRY_PRODUCE_TICKS * 2);
  });

  it('one tree yields 45 units', () => {
    expect(LUMBER_MILL_CARGO_PER_TREE).toBe(45);
  });
});

describe('§4 the farm-field rolls (industry_cmd.cpp:1053-1067)', () => {
  it('each axis lands in 4..7 — the mask picks two bits, the constant floors it', () => {
    for (let r = 0; r < 0x10000; r += 97) {
      const { sizeX, sizeY } = farmFieldSize(r, 'temperate');
      expect(sizeX).toBeGreaterThanOrEqual(4);
      expect(sizeX).toBeLessThanOrEqual(7);
      expect(sizeY).toBeGreaterThanOrEqual(4);
      expect(sizeY).toBeLessThanOrEqual(7);
    }
  });

  it('arctic shifts the whole range up by 4', () => {
    for (let r = 0; r < 0x10000; r += 97) {
      const { sizeX, sizeY } = farmFieldSize(r, 'arctic');
      expect(sizeX).toBeGreaterThanOrEqual(8);
      expect(sizeX).toBeLessThanOrEqual(11);
      expect(sizeY).toBeGreaterThanOrEqual(8);
      expect(sizeY).toBeLessThanOrEqual(11);
    }
  });

  it('over half the area must be suitable, or nothing is planted', () => {
    // `count * 2 < ta.w * ta.h` — upstream does not plant a sparse field.
    expect(farmFieldViable(12, 5, 5)).toBe(false); // 24 < 25
    expect(farmFieldViable(13, 5, 5)).toBe(true); // 26 >= 25
    expect(farmFieldViable(8, 4, 4)).toBe(true); // exactly half
  });

  it('the field type is a byte scaled into 0..8 — nine types, not sixteen', () => {
    const seen = new Set<number>();
    for (let r = 0; r < 0x10000; r += 7) seen.add(farmFieldType(r));
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBe(8);
    expect(seen.size).toBe(9);
  });
});

describe('§5 the input multiplier (economy.cpp:1161)', () => {
  it('256 is 1.0x — which is why the flat constant was indistinguishable', () => {
    expect(multiplyInput(100, 256)).toBe(100);
  });

  it('is a floor division, not a round', () => {
    expect(multiplyInput(100, 128)).toBe(50);
    expect(multiplyInput(3, 128)).toBe(1); // 1.5 floors to 1
  });

  it('the default matrix reproduces today\'s arithmetic exactly', () => {
    const m = defaultInputMultiplier(3, 2);
    expect(m).toHaveLength(3);
    expect(m[0]).toEqual([256, 256]);
  });
});

describe('§5 tile layouts (industrytype.h:92-98, build_industry.h:23-32)', () => {
  // _tile_table_coal_mine_0 — six tiles inside a 3x3 box.
  const coalMine = [
    { dx: 1, dy: 1, gfx: 0 }, { dx: 1, dy: 2, gfx: 2 }, { dx: 0, dy: 0, gfx: 5 },
    { dx: 1, dy: 0, gfx: 6 }, { dx: 2, dy: 0, gfx: 3 }, { dx: 2, dy: 2, gfx: 3 },
  ];

  it('a layout is not its bounding box', () => {
    // The reason a rectangle both over-reserves and mis-shapes an industry:
    // the coal mine occupies six of nine tiles.
    expect(layoutBounds(coalMine)).toEqual({ w: 3, h: 3 });
    expect(coalMine).toHaveLength(6);
  });

  it('the layout walk starts *after* the random index, not at it', () => {
    // `layout = (layout + 1) % num` runs before first use (industry_cmd.cpp:2109),
    // so the initial RandomRange value is the LAST candidate tried.
    expect(layoutOrder(4, 0)).toEqual([1, 2, 3, 0]);
    expect(layoutOrder(4, 2)).toEqual([3, 0, 1, 2]);
  });

  it('every layout is tried exactly once', () => {
    const order = layoutOrder(5, 3);
    expect(new Set(order).size).toBe(5);
  });

  it('an empty layout list yields no order', () => {
    expect(layoutOrder(0, 7)).toEqual([]);
  });
});

describe('the live wiring, and the flag that guards it', () => {
  const flatSim = (): Simulation => {
    const sim = new Simulation(7);
    const m = sim.state.map;
    m.height.fill(2);
    for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
    return sim;
  };

  it('the industry behaviour dispatch is off by default', () => {
    const sim = flatSim();
    expect(sim.state.industryManager.behaviourEnabled).toBe(false);
    expect(sim.state.townManager.grfHousesEnabled).toBe(false);
  });

  it('enableGrfGameplay turns on both halves at once', () => {
    const sim = flatSim();
    sim.state.enableGrfGameplay();
    expect(sim.state.industryManager.behaviourEnabled).toBe(true);
    expect(sim.state.townManager.grfHousesEnabled).toBe(true);
  });

  it('a farm plants fields once behaviours are on, and not before', () => {
    const countFields = (sim: Simulation): number => {
      let n = 0;
      const m = sim.state.map;
      for (let t = 0; t < m.size; t++) {
        if (m.getTileType(t) === TileType.Clear && getClearGround(m, t) === ClearGround.Fields) n++;
      }
      return n;
    };

    const off = flatSim();
    off.state.industryManager.build('farm', 20, 20);
    for (let i = 0; i < 4096; i++) off.tick();
    expect(countFields(off)).toBe(0);

    const on = flatSim();
    on.state.enableGrfGameplay();
    on.state.industryManager.build('farm', 20, 20);
    for (let i = 0; i < 4096; i++) on.tick();
    // 1-in-8 per 256-tick production step: 16 chances, so this is not a
    // certainty in principle — but the seed is fixed, so it is here.
    expect(countFields(on)).toBeGreaterThan(0);
  });

  it('a lumber mill chops a grown tree into cargo', () => {
    const sim = flatSim();
    sim.state.enableGrfGameplay();
    const m = sim.state.map;
    // A grown tree beside the mill (growth stage in m5 bits 0-2).
    const treeTile = m.tileXY(26, 20);
    m.setTileType(treeTile, TileType.Trees);
    m.m5[treeTile] = 3; // Grown
    const ind = sim.state.industryManager.build('lumber_mill', 20, 20)!;
    expect(ind).toBeTruthy();

    for (let i = 0; i < 1024; i++) sim.tick();
    expect(m.getTileType(treeTile)).toBe(TileType.Clear);
    expect(ind.waiting[0]).toBeGreaterThanOrEqual(LUMBER_MILL_CARGO_PER_TREE);
  });

  it('a sapling is not chopped', () => {
    const sim = flatSim();
    sim.state.enableGrfGameplay();
    const m = sim.state.map;
    const treeTile = m.tileXY(26, 20);
    m.setTileType(treeTile, TileType.Trees);
    m.m5[treeTile] = 1; // below Grown
    sim.state.industryManager.build('lumber_mill', 20, 20);
    for (let i = 0; i < 1024; i++) sim.tick();
    expect(m.getTileType(treeTile)).toBe(TileType.Trees);
  });

  it('a registered layout places its exact tiles, not a rectangle', () => {
    const sim = flatSim();
    const mgr = sim.state.industryManager;
    mgr.registerLayouts('coal_mine', [[
      { dx: 1, dy: 1, gfx: 0 }, { dx: 1, dy: 2, gfx: 2 }, { dx: 0, dy: 0, gfx: 5 },
      { dx: 1, dy: 0, gfx: 6 }, { dx: 2, dy: 0, gfx: 3 }, { dx: 2, dy: 2, gfx: 3 },
    ]]);
    const ind = mgr.build('coal_mine', 30, 30)!;
    expect(ind).toBeTruthy();
    const m = sim.state.map;
    // The six named tiles are industry; the three unnamed ones in the 3x3 box
    // are still clear — which a `size: [4, 4]` rectangle could never express.
    expect(m.getTileType(m.tileXY(30, 30))).toBe(TileType.Industry);
    expect(m.getTileType(m.tileXY(31, 31))).toBe(TileType.Industry);
    expect(m.getTileType(m.tileXY(32, 31))).toBe(TileType.Clear);
    expect(m.getTileType(m.tileXY(30, 31))).toBe(TileType.Clear);
    // The per-tile gfx rode into m5.
    expect(m.m5[m.tileXY(30, 30)]).toBe(5);
  });

  it('without a registered layout the w x h grid is unchanged', () => {
    const sim = flatSim();
    const ind = sim.state.industryManager.build('coal_mine', 40, 40)!;
    expect(ind).toBeTruthy();
    const m = sim.state.map;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        expect(m.getTileType(m.tileXY(40 + dx, 40 + dy))).toBe(TileType.Industry);
      }
    }
  });

  it('a per-pair multiplier changes the conversion; the default does not', () => {
    const sim = flatSim();
    const mgr = sim.state.industryManager;
    const plain = mgr.build('sawmill', 10, 10)!;
    expect(plain.acceptCargo(0, 100)).toBe(100); // flat 256

    // Half rate on the only pair.
    const spec = { ...plain.spec, inputMultiplier: [[128]] };
    const halved = new Industry(999, spec, plain.tile, 'temperate');
    expect(halved.acceptCargo(0, 100)).toBe(50);
  });
});
