/**
 * Drag-build command oracles (B1). Straight line-walk, single accumulated cost,
 * skip-already-built + succeed-if-any. Spec docs/spec/31-build-tools.md §7.
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { straightLineTiles } from '../../src/sim/commands/drag';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

function run(sim: Simulation, type: string, payload: Record<string, number>): void {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.commands.runTick(sim.state, sim.state.tick);
}

describe('straightLineTiles', () => {
  it('walks the dominant axis, holding the other coord at start', () => {
    const m = flatSim().state.map;
    const h = straightLineTiles(m, m.tileXY(3, 5), m.tileXY(7, 6)); // dx4 > dy1 → horizontal
    expect(h.horizontal).toBe(true);
    expect(h.tiles).toEqual([3, 4, 5, 6, 7].map((x) => m.tileXY(x, 5)));
    const v = straightLineTiles(m, m.tileXY(5, 3), m.tileXY(6, 8)); // dy5 > dx1 → vertical
    expect(v.horizontal).toBe(false);
    expect(v.tiles).toEqual([3, 4, 5, 6, 7, 8].map((y) => m.tileXY(5, y)));
  });
});

describe('build_rail_line', () => {
  it('builds every tile in the line with a single accumulated cost', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const single = sim.state.rail.buildSingleRail(m.tileXY(40, 40), 0, 0, false).cost;
    const before = sim.state.money;
    run(sim, 'build_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(9, 5), track: 0 });
    // all 5 tiles are railway
    for (let x = 5; x <= 9; x++) {
      expect(m.getTileType(m.tileXY(x, 5))).toBe(TileType.Railway);
    }
    // single cost == 5 × the per-tile build cost
    expect(before - sim.state.money).toBe(single * 5);
  });

  it('skips already-built tiles and stays free the second time', () => {
    const sim = flatSim();
    const m = sim.state.map;
    run(sim, 'build_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(9, 5), track: 0 });
    const afterFirst = sim.state.money;
    run(sim, 'build_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(9, 5), track: 0 });
    expect(sim.state.money).toBe(afterFirst); // all already built → no charge
  });
});

describe('remove_rail_line', () => {
  it('removes a previously-built rail line', () => {
    const sim = flatSim();
    const m = sim.state.map;
    run(sim, 'build_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(9, 5), track: 0 });
    run(sim, 'remove_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(9, 5) });
    for (let x = 5; x <= 9; x++) {
      expect(m.getTileType(m.tileXY(x, 5))).not.toBe(TileType.Railway);
    }
  });
});

describe('build_long_road', () => {
  it('lays a connected road line', () => {
    const sim = flatSim();
    const m = sim.state.map;
    run(sim, 'build_long_road', { start: m.tileXY(5, 10), end: m.tileXY(10, 10) });
    for (let x = 5; x <= 10; x++) {
      expect(m.getTileType(m.tileXY(x, 10))).toBe(TileType.Road);
    }
  });
});
