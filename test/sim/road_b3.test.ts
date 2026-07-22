/**
 * B3 oracles: one-way roads + drive-through stops. Spec docs/spec/09-roads.md
 * (B3 section) — DisallowedRoadDirections m5[4:5], drive-through gfx 4+axis, and
 * the RV pathfinder respecting both.
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  RoadBits, makeRoadNormal, makeRoadDepot, makeDriveThroughStop,
  isDriveThroughStop, isBayStop, isRoadStop, getDriveThroughAxis,
  getDisallowedRoadDirections, setDisallowedRoadDirections, oneWayBlocks,
} from '../../src/sim/road';
import { ROAD_ENGINES } from '../../src/sim/data/road_engines';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

describe('one-way roads (DisallowedRoadDirections)', () => {
  it('stores DRD in m5[4:5] without disturbing road bits', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(5, 5);
    makeRoadNormal(m, t, RoadBits.X);
    expect(getDisallowedRoadDirections(m, t)).toBe(0);
    setDisallowedRoadDirections(m, t, 2);
    expect(getDisallowedRoadDirections(m, t)).toBe(2);
    expect(m.m5[t]! & 0xf).toBe(RoadBits.X); // road bits intact
  });

  it('oneWayBlocks: SB blocks +axis, NB blocks -axis, BOTH blocks all', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(6, 6);
    makeRoadNormal(m, t, RoadBits.X);

    setDisallowedRoadDirections(m, t, 1); // SOUTHBOUND
    expect(oneWayBlocks(m, t, 1, 0)).toBe(true); // +x blocked
    expect(oneWayBlocks(m, t, -1, 0)).toBe(false);

    setDisallowedRoadDirections(m, t, 2); // NORTHBOUND
    expect(oneWayBlocks(m, t, 1, 0)).toBe(false);
    expect(oneWayBlocks(m, t, -1, 0)).toBe(true); // -x blocked

    setDisallowedRoadDirections(m, t, 3); // BOTH
    expect(oneWayBlocks(m, t, 1, 0)).toBe(true);
    expect(oneWayBlocks(m, t, -1, 0)).toBe(true);

    setDisallowedRoadDirections(m, t, 0);
    expect(oneWayBlocks(m, t, 1, 0)).toBe(false);
    expect(oneWayBlocks(m, t, -1, 0)).toBe(false);
  });

  it('toggle command cycles none→SB→NB→both→none', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(7, 7);
    makeRoadNormal(m, t, RoadBits.X);
    const toggle = (): number => {
      sim.commands.submit({ tick: sim.state.tick, type: 'toggle_road_oneway', payload: { tile: t } });
      sim.commands.runTick(sim.state, sim.state.tick);
      return getDisallowedRoadDirections(m, t);
    };
    expect(toggle()).toBe(1);
    expect(toggle()).toBe(2);
    expect(toggle()).toBe(3);
    expect(toggle()).toBe(0);
  });
});

describe('drive-through stops', () => {
  it('encodes gfx 4+axis; is a road stop but not a bay', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(8, 8);
    makeDriveThroughStop(m, t, 1, false, 1); // axis X
    expect(isDriveThroughStop(m, t)).toBe(true);
    expect(isBayStop(m, t)).toBe(false);
    expect(isRoadStop(m, t)).toBe(true);
    expect(getDriveThroughAxis(m, t)).toBe(1);
  });
});

describe('RV pathfinding respects B3', () => {
  // Straight E-W road y=10, x 4..10; depot at x4, drive-through stop at x10.
  function setup(): { sim: Simulation; sid: number; depot: number } {
    const sim = flatSim();
    const m = sim.state.map;
    for (let x = 4; x <= 10; x++) makeRoadNormal(m, m.tileXY(x, 10), RoadBits.X);
    const depot = m.tileXY(4, 10);
    makeRoadDepot(m, depot, 1, 1);
    const stopTile = m.tileXY(10, 10);
    const sid = sim.state.stationManager.register([stopTile]).id;
    makeDriveThroughStop(m, stopTile, sid, false, 1);
    sim.state.roadVehicles.hooks.stationIdAt = (t) => (isRoadStop(m, t) ? m.m2[t] : undefined);
    return { sim, sid, depot };
  }

  function canRoute(sim: Simulation, depot: number, sid: number): boolean {
    const eng = ROAD_ENGINES[0]!.id;
    const bought = sim.state.roadVehicles.buy(depot, eng);
    return sim.state.roadVehicles.setStops(bought.rvId!, [sid]);
  }

  it('routes an RV through a drive-through stop', () => {
    const { sim, sid, depot } = setup();
    expect(canRoute(sim, depot, sid)).toBe(true);
  });

  it('one-way blocking the travel direction breaks the route', () => {
    const { sim, sid, depot } = setup();
    // Block eastbound (+x) at a middle tile → cannot reach the stop to the east.
    setDisallowedRoadDirections(sim.state.map, sim.state.map.tileXY(7, 10), 1);
    expect(canRoute(sim, depot, sid)).toBe(false);
  });

  it('one-way allowing the travel direction keeps the route', () => {
    const { sim, sid, depot } = setup();
    // Block only westbound (-x) → eastbound travel to the stop still works.
    setDisallowedRoadDirections(sim.state.map, sim.state.map.tileXY(7, 10), 2);
    expect(canRoute(sim, depot, sid)).toBe(true);
  });
});
