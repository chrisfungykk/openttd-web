/**
 * Canals + locks (P7c). Inert by default (no build command issued). Canal + lock
 * tiles are TileType.Water so ships BFS over them. Spec docs/spec/26-canals-locks.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import {
  isCanal, isLock, getLockPart, getLockDirection, makeLockTile, LockPart, WaterClass, getWaterClass,
} from '../../src/sim/water';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(seed = 0x3333): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('canals + locks (P7c)', () => {
  it('build_canal converts land to a navigable canal tile and charges the cost', () => {
    const sim = flatSim();
    const s = sim.state;
    const tile = s.map.tileXY(30, 30);
    const cost = s.water.buildCanal(tile, false).cost;
    const moneyBefore = s.money;
    sim.commands.submit({ tick: 0, type: 'build_canal', payload: { tile } });
    sim.run(1);
    expect(s.map.getTileType(tile)).toBe(TileType.Water); // ships BFS over Water
    expect(isCanal(s.map, tile)).toBe(true);
    expect(getWaterClass(s.map, tile)).toBe(WaterClass.Canal);
    expect(s.money).toBe(moneyBefore - cost);
  });

  it('lock tile encoding round-trips part + direction', () => {
    const sim = flatSim();
    const t = sim.state.map.tileXY(40, 40);
    makeLockTile(sim.state.map, t, 2 /* dir */, LockPart.Upper, 1);
    expect(isLock(sim.state.map, t)).toBe(true);
    expect(getLockPart(sim.state.map, t)).toBe(LockPart.Upper);
    expect(getLockDirection(sim.state.map, t)).toBe(2);
  });

  it('buildLock needs an inclined middle and writes a 3-tile structure', () => {
    const sim = flatSim();
    const s = sim.state;
    const mid = s.map.tileXY(30, 20);
    // Flat middle → rejected.
    expect(s.water.buildLock(mid, 0, false).ok).toBe(false);

    // Raise a corner to incline the middle tile.
    s.map.setTileHeight(s.map.tileXY(31, 20), 3);
    expect(s.map.tileSlope(mid).slope).not.toBe(0);
    const res = s.water.buildLock(mid, 0, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    // Middle + the two flanks along dir 0.
    const delta = [
      [-1, 0], [0, 1], [1, 0], [0, -1],
    ][0]!;
    const lower = s.map.tileXY(30 - delta[0]!, 20 - delta[1]!);
    const upper = s.map.tileXY(30 + delta[0]!, 20 + delta[1]!);
    expect(getLockPart(s.map, mid)).toBe(LockPart.Middle);
    expect(getLockPart(s.map, lower)).toBe(LockPart.Lower);
    expect(getLockPart(s.map, upper)).toBe(LockPart.Upper);
  });

  it('canal tiles round-trip through save (map arrays)', () => {
    const sim = flatSim();
    const tile = sim.state.map.tileXY(30, 30);
    sim.commands.submit({ tick: 0, type: 'build_canal', payload: { tile } });
    sim.run(1);
    const loaded = loadGame(saveGame(sim));
    expect(isCanal(loaded.state.map, tile)).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
