/**
 * Construction-driven town rating deltas (T1 item 5) — planting/clearing trees
 * and building tunnels/bridges near a town changes its local-authority rating
 * (ClosestTownFromTile + ChangeTownRating). Opt-in behind vanilla towns; the
 * flag-off path must stay byte-identical (no rating entries created at all).
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { TileType } from '../../src/sim/map';
import type { Town } from '../../src/sim/town';
import {
  RATING_TREE_UP_STEP, RATING_TREE_DOWN_STEP, RATING_INITIAL, DIST_LOCAL_AUTHORITY,
} from '../../src/sim/town_authority';

function world(seed: number, vanilla: boolean): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  sim.generateWorld();
  if (vanilla) sim.state.enableVanillaTowns();
  sim.state.townManager.generateTowns(1); // one town → nearestTown is unambiguous
  return sim;
}

/** A Clear tile within `maxD` Manhattan of the town centre (for planting). */
function clearNear(sim: Simulation, town: Town, maxD: number): number | null {
  const m = sim.state.map;
  const tx = m.tileX(town.xy);
  const ty = m.tileY(town.xy);
  for (let r = 2; r <= maxD; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) !== r) continue;
      const x = tx + dx, y = ty + dy;
      if (!m.isValidXY(x, y)) continue;
      const t = m.tileXY(x, y);
      if (m.getTileType(t) === TileType.Clear && m.tileSlope(t).slope === 0) return t;
    }
  }
  return null;
}

describe('construction town rating (T1 item 5)', () => {
  it('flag off: planting/clearing trees near a town creates no rating entry', () => {
    const sim = world(0x5eed, false);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const t = clearNear(sim, town, DIST_LOCAL_AUTHORITY - 1)!;
    expect(t).not.toBeNull();
    sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } });
    sim.tick();
    expect(town.ratings.size).toBe(0); // no authority state → fixtures byte-identical
  });

  it('flag on: tree planting is capped at RATING_TREE_MAXIMUM (no raise above 220)', () => {
    // Initial rating 500 > 220 → planting cannot raise it (one-sided clamp).
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const t = clearNear(sim, town, DIST_LOCAL_AUTHORITY - 1)!;
    sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } });
    sim.tick();
    expect(sim.state.townManager.getRating(town)).toBe(RATING_INITIAL); // unchanged (capped)
  });

  it('flag on: clearing a tree lowers the rating by -35', () => {
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const t = clearNear(sim, town, DIST_LOCAL_AUTHORITY - 1)!;
    sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } }); // no-op on rating (capped), plants the tree
    sim.tick();
    sim.commands.submit({ tick: sim.state.tick, type: 'clear_land', payload: { tile: t } });
    sim.tick();
    expect(sim.state.townManager.getRating(town)).toBe(RATING_INITIAL + RATING_TREE_DOWN_STEP); // 465
  });

  it('flag on: once rating drops below the tree cap, planting raises it +7', () => {
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const t = clearNear(sim, town, DIST_LOCAL_AUTHORITY - 1)!;
    // Drop below 220 by planting+clearing the same tile repeatedly (−35 each clear).
    for (let i = 0; i < 9; i++) {
      sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } });
      sim.tick();
      sim.commands.submit({ tick: sim.state.tick, type: 'clear_land', payload: { tile: t } });
      sim.tick();
    }
    const below = sim.state.townManager.getRating(town); // 500 − 9×35 = 185 (< 220)
    expect(below).toBeLessThan(220);
    sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } });
    sim.tick();
    expect(sim.state.townManager.getRating(town)).toBe(below + RATING_TREE_UP_STEP);
  });

  it('only affects a town within DIST_LOCAL_AUTHORITY (single-town radius gate)', () => {
    const sim = new Simulation(0x1234, { mapSizeX: 128, mapSizeY: 128 });
    sim.generateWorld();
    sim.state.enableVanillaTowns();
    sim.state.townManager.generateTowns(1); // exactly one town → unambiguous
    const tm = sim.state.townManager;
    const town = [...tm.towns.values()][0]!;
    const m = sim.state.map;
    const tx = m.tileX(town.xy), ty = m.tileY(town.xy);
    // A tile far from the (only) town → outside radius → no rating entry.
    const farX = tx < 64 ? 127 : 0;
    const far = m.tileXY(farX, ty);
    expect(Math.abs(farX - tx)).toBeGreaterThanOrEqual(DIST_LOCAL_AUTHORITY);
    tm.applyConstructionRating(far, RATING_TREE_UP_STEP, 1000);
    expect(town.ratings.size).toBe(0);
    // A tile adjacent to the town → inside radius → rating rises.
    tm.applyConstructionRating(town.xy, RATING_TREE_UP_STEP, 1000);
    expect(tm.getRating(town)).toBe(RATING_INITIAL + RATING_TREE_UP_STEP);
  });

  it('replay-deterministic with construction rating on', () => {
    const run = (): string => {
      const sim = world(0xc0ffee, true);
      const town = [...sim.state.townManager.towns.values()][0]!;
      const t = clearNear(sim, town, DIST_LOCAL_AUTHORITY - 1);
      if (t !== null) sim.commands.submit({ tick: sim.state.tick, type: 'plant_tree', payload: { tile: t } });
      for (let i = 0; i < 3000; i++) sim.tick();
      return sim.hash();
    };
    expect(run()).toBe(run());
  });
});
