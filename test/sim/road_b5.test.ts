/**
 * B5 oracles: road/tram bridges + tunnels. Spec docs/spec/09-roads.md (B5).
 * Road tunnel/bridge heads carry TransportType.Road; RVs traverse them by
 * jumping head-to-head in the route BFS.
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RoadBits, makeRoadNormal, makeRoadDepot, makeBayStop, isRoadStop } from '../../src/sim/road';
import {
  isRoadTunnelBridge, isBridgeHead, getOtherTunnelBridgeEnd,
  getTransportType, TransportType,
} from '../../src/sim/tunnelbridge';
import { ROAD_ENGINES } from '../../src/sim/data/road_engines';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

describe('road bridges', () => {
  it('builds a road bridge with road-transport heads', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const start = m.tileXY(4, 10);
    const end = m.tileXY(7, 10);
    const res = sim.state.tunnelBridge.buildRoadBridge(start, end, 0, false, true);
    expect(res.ok).toBe(true);
    for (const h of [start, end]) {
      expect(isBridgeHead(m, h)).toBe(true);
      expect(isRoadTunnelBridge(m, h)).toBe(true);
      expect(getTransportType(m, h)).toBe(TransportType.Road);
    }
  });

  it('getOtherTunnelBridgeEnd links the two heads', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const start = m.tileXY(4, 10);
    const end = m.tileXY(7, 10);
    sim.state.tunnelBridge.buildRoadBridge(start, end, 0, false, true);
    expect(getOtherTunnelBridgeEnd(m, start)).toBe(end);
    expect(getOtherTunnelBridgeEnd(m, end)).toBe(start);
  });
});

describe('road tunnels', () => {
  it('refuses a tunnel on flat land (no incline)', () => {
    const sim = flatSim();
    const res = sim.state.tunnelBridge.buildRoadTunnel(sim.state.map.tileXY(5, 5), false, false);
    expect(res.ok).toBe(false); // shares the rail tunnelCore validation
  });
});

describe('RV routes across a road bridge', () => {
  it('an RV finds a path over the bridge span', () => {
    const sim = flatSim();
    const m = sim.state.map;
    // depot(2,10) — road(3,10) — [bridge 4..7] — bay stop(8,10)
    makeRoadDepot(m, m.tileXY(2, 10), 1, 1);
    makeRoadNormal(m, m.tileXY(3, 10), RoadBits.X);
    sim.state.tunnelBridge.buildRoadBridge(m.tileXY(4, 10), m.tileXY(7, 10), 0, false, true);
    makeRoadNormal(m, m.tileXY(8, 10), RoadBits.X);
    const sid = sim.state.stationManager.register([m.tileXY(8, 10)]).id;
    makeBayStop(m, m.tileXY(8, 10), sid, false, 0);
    sim.state.roadVehicles.hooks.stationIdAt = (t) => (isRoadStop(m, t) ? m.m2[t] : undefined);

    const bought = sim.state.roadVehicles.buy(m.tileXY(2, 10), ROAD_ENGINES[0]!.id);
    expect(sim.state.roadVehicles.setStops(bought.rvId!, [sid])).toBe(true);
  });
});
