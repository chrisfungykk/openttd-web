/**
 * V4 climate oracles — spec docs/spec/45-climate.md.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   landscape.cpp:978-1015, 1521-1604 · clear_cmd.cpp:188-355 · clear_map.h:19-311
 *   tree_cmd.cpp:130-149, 748-804 · tile_map.h:225-242 · tile_type.h:32-37
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType, TropicZone } from '../../src/sim/map';
import {
  ClearGround,
  clearSnow,
  getClearCounter,
  getClearDensity,
  getClearGround,
  isSnowTile,
  makeClear,
  makeSnow,
  setClearCounter,
  setClearGroundDensity,
} from '../../src/sim/clear';
import {
  DEF_DESERT_COVERAGE,
  DEF_SNOW_COVERAGE,
  MIN_SNOWLINE_HEIGHT,
  calculateCoverageLine,
  calculateDesertLine,
  calculateSnowLine,
  createDesertOrRainForest,
  generateClearTile,
  neighbourIsNormal,
  tileLoopClearAlps,
  tileLoopClearDesert,
} from '../../src/sim/climate';
import { clearTileLoop } from '../../src/sim/tileloop';
import { DESERT_OR_RAINFOREST_OFFSETS } from '../../src/sim/data/genland';
import { Simulation } from '../../src/sim';
import { TreeManager, TREE_CACTUS, TREE_RAINFOREST, TREE_INVALID } from '../../src/sim/trees';
import { Randomizer } from '../../src/sim/random';

/** A flat map at `h`, all Clear/grass, with the given size. */
function flatMap(h: number, size = 64): GameMap {
  const m = new GameMap(size, size);
  for (let t = 0; t < m.size; t++) {
    m.height[t] = h;
    makeClear(m, t, ClearGround.Grass, 3);
  }
  return m;
}

describe('TropicZone encoding (tile_map.h:225-242)', () => {
  it('round-trips in type bits 0..1 without disturbing the TileType', () => {
    const m = flatMap(1);
    m.setTileType(5, TileType.Water);
    for (const z of [TropicZone.Normal, TropicZone.Desert, TropicZone.Rainforest]) {
      m.setTropicZone(5, z);
      expect(m.getTropicZone(5)).toBe(z);
      expect(m.getTileType(5)).toBe(TileType.Water);
    }
  });

  it('defaults to Normal', () => {
    expect(flatMap(1).getTropicZone(0)).toBe(TropicZone.Normal);
  });
});

describe('snow overlay bit (clear_map.h:28-32, 290-306)', () => {
  it('is m3 bit 4 and keeps the ground underneath', () => {
    const m = flatMap(1);
    setClearGroundDensity(m, 0, ClearGround.Rocks, 3);
    expect(isSnowTile(m, 0)).toBe(false);

    makeSnow(m, 0, 2);
    expect(isSnowTile(m, 0)).toBe(true);
    expect(m.m3[0]! & 0x10).toBe(0x10);
    expect(getClearGround(m, 0)).toBe(ClearGround.Rocks); // ground survives
    expect(getClearDensity(m, 0)).toBe(2);

    clearSnow(m, 0);
    expect(isSnowTile(m, 0)).toBe(false);
    expect(getClearGround(m, 0)).toBe(ClearGround.Rocks);
    expect(getClearDensity(m, 0)).toBe(3); // ClearSnow restores full density
  });

  it('turns fields into grass (clear_map.h:293-295)', () => {
    const m = flatMap(1);
    setClearGroundDensity(m, 0, ClearGround.Fields, 3);
    makeSnow(m, 0, 1);
    expect(getClearGround(m, 0)).toBe(ClearGround.Grass);
    expect(getClearDensity(m, 0)).toBe(1);
  });

  it('SetClearGroundDensity zeroes the counter (clear_map.h:122-126)', () => {
    const m = flatMap(1);
    setClearCounter(m, 0, 5);
    expect(getClearCounter(m, 0)).toBe(5);
    setClearGroundDensity(m, 0, ClearGround.Rough, 2);
    expect(getClearCounter(m, 0)).toBe(0);
  });
});

describe('CalculateCoverageLine (landscape.cpp:1521-1585)', () => {
  it('0% coverage puts the line above all land (nothing covered)', () => {
    // goal_tiles = 0, and the very first level scanned (MAX_TILE_HEIGHT) already
    // scores exactly 0, so the scan keeps it — i.e. no tile is ever above the line.
    const m = flatMap(4);
    expect(calculateCoverageLine(m, 0, 0)).toBe(255);
  });

  it('rises monotonically as coverage falls on a height-graded map', () => {
    // Height = y >> 2 over a 64x64 map: 16 equal bands of heights 0..15.
    const m = new GameMap(64, 64);
    for (let t = 0; t < m.size; t++) {
      m.height[t] = m.tileY(t) >> 2;
      makeClear(m, t, ClearGround.Grass, 3);
    }
    const lines = [100, 75, 50, 25].map((c) => calculateCoverageLine(m, c, 0));
    for (let i = 1; i < lines.length; i++) expect(lines[i]!).toBeGreaterThanOrEqual(lines[i - 1]!);
    // 100% coverage must reach down to the first land level.
    expect(lines[0]).toBe(1);
  });

  it('snow line is clamped to MIN_SNOWLINE_HEIGHT (no coastal snow sprites)', () => {
    // 100% coverage would otherwise put the line at h == 1, which has no snow art.
    const m = flatMap(1);
    expect(calculateSnowLine(m, 100)).toBe(MIN_SNOWLINE_HEIGHT);
  });

  it('desert line inverts the coverage (landscape.cpp:1600-1604)', () => {
    const m = new GameMap(64, 64);
    for (let t = 0; t < m.size; t++) {
      m.height[t] = m.tileY(t) >> 2;
      makeClear(m, t, ClearGround.Grass, 3);
    }
    // More desert coverage ⇒ the desert/tropic boundary sits higher.
    expect(calculateDesertLine(m, 90)).toBeGreaterThanOrEqual(calculateDesertLine(m, 10));
  });

  it('uses upstream defaults', () => {
    expect(DEF_SNOW_COVERAGE).toBe(40); // tile_type.h:36
    expect(DEF_DESERT_COVERAGE).toBe(50); // tile_type.h:37
  });
});

describe('genland offset table (table/genland.h)', () => {
  it('is the 11x11 square plus corner fill out to radius 6', () => {
    expect(DESERT_OR_RAINFOREST_OFFSETS).toHaveLength(149);
    const inSquare = DESERT_OR_RAINFOREST_OFFSETS.filter(
      ([x, y]) => Math.abs(x) <= 5 && Math.abs(y) <= 5,
    );
    expect(inSquare).toHaveLength(121); // 11 x 11
    // Nothing reaches beyond radius 6 on either axis.
    for (const [x, y] of DESERT_OR_RAINFOREST_OFFSETS) {
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(6);
    }
    // No duplicates.
    expect(new Set(DESERT_OR_RAINFOREST_OFFSETS.map(([x, y]) => `${x},${y}`)).size).toBe(149);
  });
});

describe('TileLoopClearAlps (clear_cmd.cpp:188-216)', () => {
  it('starts snow at density 0 at or above the snow line', () => {
    const m = flatMap(10);
    tileLoopClearAlps(m, 0, 10); // k = 10 - 10 + 1 = 1 ⇒ snow
    expect(isSnowTile(m, 0)).toBe(true);
    expect(getClearDensity(m, 0)).toBe(0);
  });

  it('leaves tiles below the snow line alone', () => {
    const m = flatMap(4);
    tileLoopClearAlps(m, 0, 10);
    expect(isSnowTile(m, 0)).toBe(false);
  });

  it('ramps density one level per visit toward min(k, 3)', () => {
    const m = flatMap(12); // k = 12 - 10 + 1 = 3
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      tileLoopClearAlps(m, 0, 10);
      seen.push(getClearDensity(m, 0));
    }
    expect(seen).toEqual([0, 1, 2, 3, 3, 3]);
  });

  it('sheds snow when the line rises above the tile', () => {
    const m = flatMap(12);
    for (let i = 0; i < 6; i++) tileLoopClearAlps(m, 0, 10);
    expect(getClearDensity(m, 0)).toBe(3);
    // Snow line jumps to 20 ⇒ k < 0, density steps down then the tile clears.
    const seen: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      tileLoopClearAlps(m, 0, 20);
      seen.push(isSnowTile(m, 0));
    }
    expect(seen[seen.length - 1]).toBe(false);
    expect(getClearDensity(m, 0)).toBe(3); // ClearSnow restores density 3
  });
});

describe('TileLoopClearDesert (clear_cmd.cpp:218-256)', () => {
  it('paints density 3 inland and density 1 at a normal fringe', () => {
    const m = flatMap(2);
    for (let t = 0; t < m.size; t++) m.setTropicZone(t, TropicZone.Desert);
    const inland = m.tileXY(20, 20);
    const fringe = m.tileXY(20, 21);
    m.setTropicZone(m.tileXY(20, 22), TropicZone.Normal); // fringe's SE neighbour

    tileLoopClearDesert(m, inland);
    tileLoopClearDesert(m, fringe);

    expect(getClearGround(m, inland)).toBe(ClearGround.Desert);
    expect(getClearDensity(m, inland)).toBe(3);
    expect(getClearGround(m, fringe)).toBe(ClearGround.Desert);
    expect(getClearDensity(m, fringe)).toBe(1);
  });

  it('reverts to grass density 3 when the zone is not desert', () => {
    const m = flatMap(2);
    setClearGroundDensity(m, 0, ClearGround.Desert, 3);
    tileLoopClearDesert(m, 0); // zone is Normal ⇒ expected 0
    expect(getClearGround(m, 0)).toBe(ClearGround.Grass);
    expect(getClearDensity(m, 0)).toBe(3);
  });

  it('NeighbourIsNormal reads the 4 diagonal neighbours', () => {
    const m = flatMap(2);
    for (let t = 0; t < m.size; t++) m.setTropicZone(t, TropicZone.Desert);
    const t = m.tileXY(10, 10);
    expect(neighbourIsNormal(m, t)).toBe(false);
    m.setTropicZone(m.tileXY(11, 10), TropicZone.Normal);
    expect(neighbourIsNormal(m, t)).toBe(true);
  });
});

describe('TileLoop_Clear grass counter (clear_cmd.cpp:272-287)', () => {
  it('takes 8 visits per density level and stops at 3', () => {
    const m = flatMap(2);
    setClearGroundDensity(m, 0, ClearGround.Grass, 0);
    const climate = { landscape: 'temperate' as const, snowLine: 0 };

    for (let i = 0; i < 7; i++) clearTileLoop(m, 0, climate);
    expect(getClearDensity(m, 0)).toBe(0); // still counting
    expect(getClearCounter(m, 0)).toBe(7);

    clearTileLoop(m, 0, climate);
    expect(getClearDensity(m, 0)).toBe(1);
    expect(getClearCounter(m, 0)).toBe(0);

    for (let i = 0; i < 16; i++) clearTileLoop(m, 0, climate);
    expect(getClearDensity(m, 0)).toBe(3);
    for (let i = 0; i < 16; i++) clearTileLoop(m, 0, climate);
    expect(getClearDensity(m, 0)).toBe(3); // capped
  });

  it('skips the ground cycle entirely while the tile is snowy', () => {
    const m = flatMap(2);
    setClearGroundDensity(m, 0, ClearGround.Grass, 0);
    makeSnow(m, 0, 0);
    const climate = { landscape: 'temperate' as const, snowLine: 0 };
    for (let i = 0; i < 32; i++) clearTileLoop(m, 0, climate);
    expect(getClearCounter(m, 0)).toBe(0);
  });
});

describe('CreateDesertOrRainForest (landscape.cpp:978-1015)', () => {
  it('zones desert on a flat low map and rainforest nowhere', () => {
    const m = flatMap(1);
    createDesertOrRainForest(m, 4, () => {
      for (let t = 0; t < m.size; t++) tileLoopClearDesert(m, t);
    });
    const mid = m.tileXY(32, 32);
    expect(m.getTropicZone(mid)).toBe(TropicZone.Desert);
    expect(getClearGround(m, mid)).toBe(ClearGround.Desert);
  });

  it('keeps high ground out of the desert', () => {
    const m = flatMap(1);
    // A tall plateau: every tile within the offset neighbourhood of its centre
    // sees a tile at or above the desert line, so the centre cannot be desert.
    for (let y = 20; y < 45; y++) {
      for (let x = 20; x < 45; x++) m.height[m.tileXY(x, y)] = 9;
    }
    createDesertOrRainForest(m, 4, () => {
      for (let t = 0; t < m.size; t++) tileLoopClearDesert(m, t);
    });
    expect(m.getTropicZone(m.tileXY(32, 32))).not.toBe(TropicZone.Desert);
    expect(m.getTropicZone(m.tileXY(2, 2))).toBe(TropicZone.Desert); // far corner still desert
  });

  it('zones rainforest where no desert ground is in reach', () => {
    const m = flatMap(9); // whole map above the desert line ⇒ no desert at all
    createDesertOrRainForest(m, 4, () => {
      for (let t = 0; t < m.size; t++) tileLoopClearDesert(m, t);
    });
    expect(m.getTropicZone(m.tileXY(32, 32))).toBe(TropicZone.Rainforest);
  });
});

describe('GetRandomTreeType tropic zones (tree_cmd.cpp:130-149)', () => {
  const mk = (zone: TropicZone): { mgr: TreeManager; map: GameMap } => {
    const map = flatMap(2);
    map.setTropicZone(0, zone);
    const rng = new Randomizer();
    rng.setSeed(1);
    return { mgr: new TreeManager(map, rng, 'tropic'), map };
  };

  it('desert yields cactus for seed <= 12 and nothing above', () => {
    const { mgr } = mk(TropicZone.Desert);
    expect(mgr.randomTreeType(0, 0)).toBe(TREE_CACTUS);
    expect(mgr.randomTreeType(0, 12)).toBe(TREE_CACTUS);
    expect(mgr.randomTreeType(0, 13)).toBe(TREE_INVALID);
    expect(mgr.randomTreeType(0, 255)).toBe(TREE_INVALID);
  });

  it('rainforest yields the 7 rainforest types', () => {
    const { mgr } = mk(TropicZone.Rainforest);
    for (const seed of [0, 64, 128, 255]) {
      const t = mgr.randomTreeType(0, seed);
      expect(t).toBeGreaterThanOrEqual(TREE_RAINFOREST);
      expect(t).toBeLessThan(TREE_CACTUS);
    }
  });

  it('normal zone yields the sub-tropical types', () => {
    const { mgr } = mk(TropicZone.Normal);
    for (const seed of [0, 128, 255]) {
      const t = mgr.randomTreeType(0, seed);
      expect(t).toBeGreaterThanOrEqual(0x1c);
      expect(t).toBeLessThan(0x20);
    }
  });
});

describe('GenerateClearTile (clear_cmd.cpp:316-355)', () => {
  it('scatters rough and rocky ground and is deterministic', () => {
    const run = (): { rough: number; rocks: number } => {
      const m = flatMap(2);
      const rng = new Randomizer();
      rng.setSeed(0xdeadbeef);
      generateClearTile(m, () => rng.next());
      let rough = 0;
      let rocks = 0;
      for (let t = 0; t < m.size; t++) {
        const g = getClearGround(m, t);
        if (g === ClearGround.Rough) rough++;
        else if (g === ClearGround.Rocks) rocks++;
      }
      return { rough, rocks };
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(a.rough).toBeGreaterThan(0);
    expect(a.rocks).toBeGreaterThan(0);
  });

  it('never overwrites desert ground', () => {
    const m = flatMap(2);
    for (let t = 0; t < m.size; t++) setClearGroundDensity(m, t, ClearGround.Desert, 3);
    const rng = new Randomizer();
    rng.setSeed(7);
    generateClearTile(m, () => rng.next());
    for (let t = 0; t < m.size; t++) expect(getClearGround(m, t)).toBe(ClearGround.Desert);
  });
});

describe('climate worldgen integration', () => {
  it('an arctic map derives a snow line and grows snow over time', () => {
    const sim = new Simulation(0xc0ffee, { mapSizeX: 128, mapSizeY: 128, landscape: 'arctic' });
    sim.generateWorld();
    expect(sim.state.snowLineHeight).toBeGreaterThanOrEqual(MIN_SNOWLINE_HEIGHT);

    const m = sim.state.map;
    const above = (): number => {
      let n = 0;
      for (let t = 0; t < m.size; t++) if (isSnowTile(m, t)) n++;
      return n;
    };
    const before = above();
    sim.run(3000); // several full tile-loop passes
    expect(above()).toBeGreaterThan(before);
  });

  it('a tropic map zones desert and rainforest and plants cactus + jungle', () => {
    const sim = new Simulation(0xbeef, { mapSizeX: 128, mapSizeY: 128, landscape: 'tropic' });
    sim.generateWorld();
    const m = sim.state.map;

    let desert = 0;
    let rainforest = 0;
    let desertGround = 0;
    for (let t = 0; t < m.size; t++) {
      const z = m.getTropicZone(t);
      if (z === TropicZone.Desert) desert++;
      else if (z === TropicZone.Rainforest) rainforest++;
      if (m.getTileType(t) === TileType.Clear && getClearGround(m, t) === ClearGround.Desert) {
        desertGround++;
      }
    }
    expect(desert).toBeGreaterThan(0);
    expect(rainforest).toBeGreaterThan(0);
    expect(desertGround).toBeGreaterThan(0); // painted by the 256 worldgen tile loops
  });

  it('temperate maps carry no tropic zones and no snow', () => {
    const sim = new Simulation(0x1234, { mapSizeX: 128, mapSizeY: 128 });
    sim.generateWorld();
    const m = sim.state.map;
    for (let t = 0; t < m.size; t++) {
      expect(m.getTropicZone(t)).toBe(TropicZone.Normal);
      expect(isSnowTile(m, t)).toBe(false);
    }
  });

  it('worldgen + climate + ticks is replay-deterministic', () => {
    const run = (landscape: 'arctic' | 'tropic'): string => {
      const sim = new Simulation(0x5eed, { mapSizeX: 128, mapSizeY: 128, landscape });
      sim.generateWorld();
      sim.run(2000);
      return sim.hash();
    };
    expect(run('arctic')).toBe(run('arctic'));
    expect(run('tropic')).toBe(run('tropic'));
  });

  it('the snow line round-trips through save/load', async () => {
    const { saveGame, loadGame } = await import('../../src/sim/save');
    const sim = new Simulation(0xabcd, { mapSizeX: 64, mapSizeY: 64, landscape: 'arctic' });
    sim.generateWorld();
    sim.run(500);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.snowLineHeight).toBe(sim.state.snowLineHeight);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
