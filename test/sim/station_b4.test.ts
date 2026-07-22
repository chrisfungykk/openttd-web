/**
 * B4 oracles: station join/adjacent-extend + spread limit + rail waypoints +
 * water buoys. Spec docs/spec/08-stations-cargo.md (B4 section).
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { isRailWaypoint, isBuoy, STATION_SPREAD } from '../../src/sim/station';
import { RailType } from '../../src/sim/rail';
import { TileType } from '../../src/sim/map';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

describe('station join + spread', () => {
  it('a station built adjacent to another joins it (shared id)', () => {
    const sim = flatSim();
    const sm = sim.state.stationManager;
    const a = sm.build(5, 5, 0, 1, 1, RailType.Rail, true);
    const b = sm.build(6, 5, 0, 1, 1, RailType.Rail, true); // adjacent to the east
    expect(a.stationId).toBeDefined();
    expect(b.stationId).toBe(a.stationId); // joined, not a new station
    expect(sm.stations.get(a.stationId!)!.platformTiles).toHaveLength(2);
  });

  it('a non-adjacent station is separate', () => {
    const sim = flatSim();
    const sm = sim.state.stationManager;
    const a = sm.build(5, 5, 0, 1, 1, RailType.Rail, true);
    const b = sm.build(20, 20, 0, 1, 1, RailType.Rail, true);
    expect(b.stationId).not.toBe(a.stationId);
  });

  it('rejects a station wider than the spread limit', () => {
    const sim = flatSim();
    const sm = sim.state.stationManager;
    const tooLong = sm.build(5, 5, 0, 1, STATION_SPREAD + 1, RailType.Rail, false);
    expect(tooLong.ok).toBe(false);
    const okLen = sm.build(5, 5, 0, 1, STATION_SPREAD, RailType.Rail, false);
    expect(okLen.ok).toBe(true);
  });
});

describe('rail waypoints', () => {
  it('builds an orderable waypoint on plain rail', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(8, 8);
    sim.state.rail.buildSingleRail(t, 0, 0, true); // plain rail
    const res = sim.state.stationManager.buildRailWaypoint(t, 0, true);
    expect(res.ok).toBe(true);
    expect(isRailWaypoint(m, t)).toBe(true);
    expect(sim.state.stationManager.waypoints.get(res.stationId!)).toMatchObject({
      tile: t,
      kind: 'rail',
    });
  });

  it('refuses a waypoint off rail', () => {
    const sim = flatSim();
    const res = sim.state.stationManager.buildRailWaypoint(sim.state.map.tileXY(9, 9), 0, false);
    expect(res.ok).toBe(false);
  });
});

describe('water buoys', () => {
  it('builds an orderable buoy on water', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(12, 12);
    m.setTileType(t, TileType.Water);
    const res = sim.state.stationManager.buildBuoy(t, true);
    expect(res.ok).toBe(true);
    expect(isBuoy(m, t)).toBe(true);
    expect(sim.state.stationManager.waypoints.get(res.stationId!)!.kind).toBe('buoy');
  });

  it('refuses a buoy off water', () => {
    const sim = flatSim();
    const res = sim.state.stationManager.buildBuoy(sim.state.map.tileXY(13, 13), false);
    expect(res.ok).toBe(false);
  });
});
