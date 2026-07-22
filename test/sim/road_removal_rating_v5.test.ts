/**
 * V5 — town-owned-road removal rating (T3 deferral). Removing a town road
 * (owner 0) lowers the nearest town's local-authority rating: edge (−18) for a
 * dead-end, inner (−50) when it disconnects a through road (KillFirstBit).
 * Faithful to road_cmd.cpp:279-300. Opt-in behind vanilla towns → flag-off
 * byte-identical.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { RoadBits, makeRoadNormal } from '../../src/sim/road';
import {
  RATING_ROAD_DOWN_STEP_INNER, RATING_ROAD_DOWN_STEP_EDGE,
} from '../../src/sim/town_authority';
import type { Town } from '../../src/sim/town';

function world(seed: number, vanilla: boolean): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  sim.generateWorld();
  if (vanilla) sim.state.enableVanillaTowns();
  sim.state.townManager.generateTowns(1);
  return sim;
}

/** Lay a horizontal town road (owner 0) of `len` tiles starting near the town. */
function townRoad(sim: Simulation, town: Town, len: number): number[] {
  const m = sim.state.map;
  const ty = m.tileY(town.xy);
  const tiles: number[] = [];
  const x0 = m.tileX(town.xy) + 2;
  for (let i = 0; i < len; i++) {
    const t = m.tileXY(x0 + i, ty);
    makeRoadNormal(m, t, RoadBits.X, 0); // owner 0 = town
    tiles.push(t);
  }
  return tiles;
}

function rating(sim: Simulation, town: Town): number {
  return sim.state.townManager.getRating(town, 1);
}

describe('V5 town-road-removal rating', () => {
  it('removing the middle of a through road is an inner penalty (−50)', () => {
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const road = townRoad(sim, town, 3);
    const before = rating(sim, town);
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road', payload: { tile: road[1]!, bits: RoadBits.X } });
    sim.tick();
    expect(rating(sim, town) - before).toBe(RATING_ROAD_DOWN_STEP_INNER);
  });

  it('removing a dead-end road is an edge penalty (−18)', () => {
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const road = townRoad(sim, town, 2);
    const before = rating(sim, town);
    // The last tile connects to only one neighbour → edge.
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road', payload: { tile: road[1]!, bits: RoadBits.X } });
    sim.tick();
    expect(rating(sim, town) - before).toBe(RATING_ROAD_DOWN_STEP_EDGE);
  });

  it('flag off: removing a town road creates no rating entry (byte-identical)', () => {
    const sim = world(0x5eed, false);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const road = townRoad(sim, town, 3);
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road', payload: { tile: road[1]!, bits: RoadBits.X } });
    sim.tick();
    expect(town.ratings.size).toBe(0);
  });

  it('a player-owned road (owner 1) removal does not touch town rating', () => {
    const sim = world(0x5eed, true);
    const town = [...sim.state.townManager.towns.values()][0]!;
    const m = sim.state.map;
    const t = m.tileXY(m.tileX(town.xy) + 3, m.tileY(town.xy));
    makeRoadNormal(m, t, RoadBits.X, 1); // owner 1 = player
    const before = rating(sim, town);
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road', payload: { tile: t, bits: RoadBits.X } });
    sim.tick();
    expect(rating(sim, town)).toBe(before); // player road → no authority hit
  });
});
