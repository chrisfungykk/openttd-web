/**
 * U3 sim-side oracles (spec 49 §5-§7): the commands the new pickers drive —
 * `plant_forest` (PlaceTreeGroupAroundTile, tree_cmd.cpp:422-455),
 * `plant_many_random` (PlaceTreesRandomly, :359-410), player-funded
 * `place_industry` (industry_cmd.cpp:2146 + :3203-3208), and `place_town` with
 * founding options (town_cmd.cpp:2090-2101, :2205-2240).
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { getTreeCount, forestOffset } from '../../src/sim/trees';
import { INDUSTRY_SPECS } from '../../src/sim/data/industries';

function flatSim(seed = 1): Simulation {
  const sim = new Simulation(seed);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 50_000_000;
  return sim;
}

function run(sim: Simulation, type: string, payload: Record<string, number | string>): void {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.commands.runTick(sim.state, sim.state.tick);
}

function countTrees(sim: Simulation): number {
  const m = sim.state.map;
  let n = 0;
  for (let t = 0; t < m.size; t++) if (m.getTileType(t) === TileType.Trees) n++;
  return n;
}

describe('plant_forest (tree_cmd.cpp:422-455)', () => {
  it('plants a group around the tile, within the radius', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const centre = m.tileXY(60, 60);
    const before = countTrees(sim);
    run(sim, 'plant_forest', { tile: centre, radius: 5, count: 5, type: 0 });
    const after = countTrees(sim);
    expect(after).toBeGreaterThan(before);
    // Every new tree must sit inside the square the offsets can reach.
    for (let t = 0; t < m.size; t++) {
      if (m.getTileType(t) !== TileType.Trees) continue;
      expect(Math.abs(m.tileX(t) - 60)).toBeLessThanOrEqual(5);
      expect(Math.abs(m.tileY(t) - 60)).toBeLessThanOrEqual(5);
    }
  });

  it('the large mode can reach further than the small one', () => {
    // The offsets are random, so compare the *bound* each mode can reach across
    // several seeds rather than one draw (a single small-radius run can happen
    // to land as far as a single large-radius one).
    const spread = (seed: number, radius: number, count: number): number => {
      const sim = flatSim(seed);
      const m = sim.state.map;
      run(sim, 'plant_forest', { tile: m.tileXY(32, 32), radius, count, type: 0 });
      let maxD = 0;
      for (let t = 0; t < m.size; t++) {
        if (m.getTileType(t) !== TileType.Trees) continue;
        maxD = Math.max(maxD, Math.abs(m.tileX(t) - 32), Math.abs(m.tileY(t) - 32));
      }
      return maxD;
    };
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const small = Math.max(...seeds.map((s) => spread(s, 5, 5)));
    const large = Math.max(...seeds.map((s) => spread(s, 12, 12)));
    expect(small).toBeLessThanOrEqual(5);
    expect(large).toBeGreaterThan(small);
  });

  it('an existing tree tile gains a tree rather than being replaced', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const centre = m.tileXY(60, 60);
    // Fill the whole reachable square with single trees first.
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        run(sim, 'plant_tree', { tile: m.tileXY(60 + dx, 60 + dy), type: 0 });
      }
    }
    const treesBefore = countTrees(sim);
    let countBefore = 0;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) countBefore += getTreeCount(m, m.tileXY(60 + dx, 60 + dy));
    }
    run(sim, 'plant_forest', { tile: centre, radius: 5, count: 5, type: 0 });
    let countAfter = 0;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) countAfter += getTreeCount(m, m.tileXY(60 + dx, 60 + dy));
    }
    // No tile turned into something else, and the tree population grew.
    expect(countTrees(sim)).toBe(treesBefore);
    expect(countAfter).toBeGreaterThan(countBefore);
  });

  it('is deterministic: the same seed + command replays identically', () => {
    const hashOf = (): string => {
      const sim = flatSim(7);
      run(sim, 'plant_forest', { tile: sim.state.map.tileXY(60, 60), radius: 12, count: 12, type: 0 });
      return sim.hash();
    };
    expect(hashOf()).toBe(hashOf());
  });

  it('charges the player (money falls)', () => {
    const sim = flatSim();
    const before = sim.state.money;
    run(sim, 'plant_forest', { tile: sim.state.map.tileXY(60, 60), radius: 5, count: 5, type: 0 });
    expect(sim.state.money).toBeLessThan(before);
  });

  it('the offset helper the command uses is the upstream distribution', () => {
    expect(forestOffset(0, 5)).toBe(-5);
    expect(forestOffset(0xffffffff, 5)).toBe(4);
  });
});

describe('plant_many_random (WID_BT_MANY_RANDOM)', () => {
  it('is editor-only — a player press does nothing', () => {
    const sim = flatSim();
    const before = countTrees(sim);
    run(sim, 'plant_many_random', {});
    expect(countTrees(sim)).toBe(before);
  });

  it('scatters trees in the editor', () => {
    const sim = flatSim();
    run(sim, 'set_editor_mode', { on: 1 });
    const before = countTrees(sim);
    run(sim, 'plant_many_random', {});
    expect(countTrees(sim)).toBeGreaterThan(before);
  });
});

describe('place_industry funded by a player (industry_cmd.cpp:3203-3208)', () => {
  it('charges (PR_BUILD_INDUSTRY * cost_multiplier) >> 8', () => {
    const sim = flatSim();
    const spec = INDUSTRY_SPECS.find((s) => s.id === 'coal_mine')!;
    const expected = (sim.state.prices.get('buildIndustry') * spec.costMultiplier) >> 8;
    const before = sim.state.money;
    run(sim, 'place_industry', { x: 40, y: 40, specId: 'coal_mine' });
    expect(sim.state.industryManager.industries.size).toBeGreaterThan(0);
    expect(before - sim.state.money).toBe(expected);
  });

  it('is free in the editor (spend no-ops)', () => {
    const sim = flatSim();
    run(sim, 'set_editor_mode', { on: 1 });
    const before = sim.state.money;
    run(sim, 'place_industry', { x: 40, y: 40, specId: 'coal_mine' });
    expect(sim.state.money).toBe(before);
  });

  it('refuses when the player cannot afford it', () => {
    const sim = flatSim();
    sim.state.money = 1;
    run(sim, 'place_industry', { x: 40, y: 40, specId: 'coal_mine' });
    expect(sim.state.industryManager.industries.size).toBe(0);
    expect(sim.state.money).toBe(1);
  });

  it('an unknown spec id is ignored', () => {
    const sim = flatSim();
    const before = sim.state.money;
    run(sim, 'place_industry', { x: 40, y: 40, specId: 'nope' });
    expect(sim.state.money).toBe(before);
  });
});

describe('place_town with founding options (town_cmd.cpp:2090-2101, :2205-2240)', () => {
  it('without options it is the pre-U3 editor placement, free and unchanged', () => {
    const a = flatSim();
    run(a, 'place_town', { tile: a.state.map.tileXY(60, 60) });
    const b = flatSim();
    b.state.townManager.foundTown(b.state.map.tileXY(60, 60));
    expect(a.hash()).toBe(b.hash());
  });

  it('charges PR_BUILD_TOWN × price_mult[city][size]', () => {
    const sim = flatSim();
    const before = sim.state.money;
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 1, city: 0, layout: 0 });
    expect(before - sim.state.money).toBe(sim.state.prices.get('buildTown') * 25);
  });

  it('a city costs the city column of the table', () => {
    const sim = flatSim();
    const before = sim.state.money;
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 1, city: 1, layout: 0 });
    expect(before - sim.state.money).toBe(sim.state.prices.get('buildTown') * 35);
  });

  it('a player may not found a large town (:2207); the editor may', () => {
    const sim = flatSim();
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 2, city: 0, layout: 0 });
    expect(sim.state.townManager.towns.size).toBe(0);
    run(sim, 'set_editor_mode', { on: 1 });
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 2, city: 0, layout: 0 });
    expect(sim.state.townManager.towns.size).toBe(1);
  });

  it('a bigger size seeds a bigger town', () => {
    // House *count* saturates on a flat map (the grow passes run out of room
    // inside the radius), so population is the size signal — the later passes
    // build denser houses, which is exactly what the extra passes buy.
    const popFor = (size: number): number => {
      const sim = flatSim();
      run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size, city: 0, layout: 0 });
      return [...sim.state.townManager.towns.values()][0]?.population ?? 0;
    };
    expect(popFor(1)).toBeGreaterThan(popFor(0));
    expect(popFor(0)).toBeGreaterThan(0);
  });

  it('upstream inflates num_houses before the grow passes (:2094-2105)', () => {
    // Without the inflate/deflate the radius stays 0 and every pass fails —
    // the town would end with a single house regardless of size.
    const sim = flatSim();
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 1, city: 0, layout: 0 });
    const t = [...sim.state.townManager.towns.values()][0]!;
    expect(t.numHouses).toBeGreaterThan(1);
  });

  it('the chosen layout is stored on the town', () => {
    const sim = flatSim();
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 0, city: 0, layout: 3 });
    expect([...sim.state.townManager.towns.values()][0]!.layout).toBe(3);
  });

  it('the city flag is stored on the town', () => {
    const sim = flatSim();
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 0, city: 1, layout: 0 });
    expect([...sim.state.townManager.towns.values()][0]!.isCity).toBe(true);
  });

  it('refuses when the player cannot afford it', () => {
    const sim = flatSim();
    sim.state.money = 1;
    run(sim, 'place_town', { tile: sim.state.map.tileXY(60, 60), size: 1, city: 0, layout: 0 });
    expect(sim.state.townManager.towns.size).toBe(0);
  });
});
