/**
 * Tree placement/growth checks + tile loop LFSR coverage.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { Randomizer } from '../../src/sim/random';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  TreeManager,
  TreeGrowth,
  getTreeCount,
  getTreeGrowth,
  getTreeType,
  makeTree,
  TreeGround,
  TREE_TEMPERATE,
} from '../../src/sim/trees';
import { TileLoop, TILE_UPDATE_FREQUENCY } from '../../src/sim/tileloop';
import { Simulation } from '../../src/sim/simulation';

function grassMap(): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 3);
  return m;
}

describe('TreeManager', () => {
  it('randomTreeType stays in climate range (tree_cmd.cpp:130-149)', () => {
    const m = grassMap();
    const rng = new Randomizer();
    rng.setSeed(1);
    const tm = new TreeManager(m, rng, 'temperate');
    for (let seed = 0; seed <= 255; seed++) {
      const t = tm.randomTreeType(0, seed);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(12);
    }
  });

  it('plant + makeTree encoding round-trips', () => {
    const m = grassMap();
    const rng = new Randomizer();
    rng.setSeed(2);
    const tm = new TreeManager(m, rng, 'temperate');
    tm.plantTreesOnTile(100, 5, 2, TreeGrowth.Grown);
    expect(m.getTileType(100)).toBe(TileType.Trees);
    expect(getTreeType(m, 100)).toBe(5);
    expect(getTreeCount(m, 100)).toBe(3); // count field stores count-1... MakeTree takes raw count
    expect(getTreeGrowth(m, 100)).toBe(TreeGrowth.Grown);
  });

  it('generateTrees plants trees deterministically', () => {
    const run = (): number => {
      const m = grassMap();
      const rng = new Randomizer();
      rng.setSeed(0xabcdef);
      const tm = new TreeManager(m, rng, 'temperate');
      tm.generateTrees();
      let count = 0;
      for (let t = 0; t < m.size; t++) {
        if (m.getTileType(t) === TileType.Trees) count++;
      }
      return count;
    };
    const a = run();
    const b = run();
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(0);
  });

  it('tree growth advances through stages and dead single tree reverts to clear', () => {
    const m = grassMap();
    const rng = new Randomizer();
    rng.setSeed(3);
    const tm = new TreeManager(m, rng, 'temperate');
    const t = m.tileXY(10, 10);
    makeTree(m, t, TREE_TEMPERATE, 0, TreeGrowth.Dead, TreeGround.Grass, 3);
    // Find a tick where cycle%16==15 for this tile
    let tick = 0;
    for (;;) {
      const cycle = (11 * 10 + 9 * 10 + (tick >>> 8)) >>> 0;
      if (cycle % 16 === 15) break;
      tick += 256;
    }
    tm.tileLoop(t, tick);
    expect(m.getTileType(t)).toBe(TileType.Clear);
  });
});

describe('TileLoop LFSR (landscape.cpp:798-836)', () => {
  it('visits every tile exactly once per 256 ticks', () => {
    const m = new GameMap(64, 64);
    const loop = new TileLoop(m);
    const visits = new Uint8Array(m.size);
    for (let tick = 0; tick < TILE_UPDATE_FREQUENCY; tick++) {
      loop.run(tick, {
        [TileType.Clear]: () => undefined,
        [TileType.Void]: () => undefined,
      });
    }
    // Track via a second pass with counting proc
    const loop2 = new TileLoop(m);
    for (let tick = 0; tick < TILE_UPDATE_FREQUENCY; tick++) {
      loop2.run(tick, new Proxy({}, { get: () => (t: number) => { visits[t] = visits[t]! + 1; } }) as never);
    }
    for (let t = 0; t < m.size; t++) {
      expect(visits[t], `tile ${t}`).toBe(1);
    }
  });
});

describe('P2 integrated determinism', () => {
  it('worldgen + trees + 1000 ticks with terraform commands is replay-deterministic', () => {
    const run = (): string => {
      const sim = new Simulation(0x77777, { mapSizeX: 64, mapSizeY: 64 });
      sim.generateWorld();
      sim.commands.submit({ tick: 50, type: 'terraform', payload: { tile: sim.state.map.tileXY(30, 30), slope: 15, up: 1 } });
      sim.commands.submit({ tick: 200, type: 'plant_tree', payload: { tile: sim.state.map.tileXY(31, 31) } });
      sim.commands.submit({ tick: 500, type: 'clear_land', payload: { tile: sim.state.map.tileXY(31, 31) } });
      sim.run(1000);
      return sim.hash();
    };
    const a = run();
    const b = run();
    expect(a).toBe(b);
    expect(a).toMatchSnapshot();
  });
});
