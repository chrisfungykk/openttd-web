/**
 * Cargodist link graph + fleet management.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { DistributionMode } from '../../src/sim/linkgraph';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

function flatSim(seed = 0xeeee): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('LinkGraph', () => {
  it('records links from deliveries and computes flow shares', () => {
    const sim = flatSim();
    const s = sim.state;
    s.linkGraph.mode = DistributionMode.Asymmetric;

    // Simulate deliveries: A(1)→B(2) capacity 100, A→C(3) capacity 300
    s.stationManager.build(10, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(30, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(50, 10, 0, 1, 1, RailType.Rail, true);
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 300);
    s.linkGraph.recalc();

    const shares = s.linkGraph.flows.get('coal')!.get(1)!;
    // 100/400 = 250‰, 300/400 = 750‰
    expect(shares.get(2)).toBe(250);
    expect(shares.get(3)).toBe(750);
  });

  it('pickDestination distributes by share', () => {
    const sim = flatSim();
    const s = sim.state;
    s.linkGraph.mode = DistributionMode.Asymmetric;
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 300);
    s.linkGraph.recalc();

    let to2 = 0;
    let to3 = 0;
    for (let r = 0; r < 1000; r++) {
      const d = s.linkGraph.pickDestination('coal', 1, r);
      if (d === 2) to2++;
      else if (d === 3) to3++;
    }
    expect(to2).toBe(250);
    expect(to3).toBe(750);
  });

  it('symmetric mode averages with reverse capacity', () => {
    const sim = flatSim();
    const s = sim.state;
    s.linkGraph.mode = DistributionMode.Symmetric;
    s.linkGraph.recordLink('passengers', 1, 2, 200);
    s.linkGraph.recordLink('passengers', 2, 1, 100);
    s.linkGraph.recalc();
    const shares = s.linkGraph.flows.get('passengers')!.get(1)!;
    // (200+100)/2 = 150 capped by direct 200 → 150; only one dest → 1000‰
    expect(shares.get(2)).toBe(1000);
  });

  it('multi-hop reachability: A→B→C gives A flows to both B and C', () => {
    const sim = flatSim();
    const s = sim.state;
    s.linkGraph.mode = DistributionMode.Asymmetric;
    s.linkGraph.recordLink('goods', 1, 2, 100);
    s.linkGraph.recordLink('goods', 2, 3, 100);
    s.linkGraph.recalc();
    const shares = s.linkGraph.flows.get('goods')!.get(1)!;
    expect(shares.has(2)).toBe(true);
    expect(shares.has(3)).toBe(true);
  });

  it('deliveries auto-record links during play (integration)', () => {
    const sim = flatSim();
    const s = sim.state;
    // Reuse the working profit-loop scenario shape from station tests
    const m = s.map;
    const depot = m.tileXY(8, 20);
    s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
    const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
    const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
    s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
    for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
    s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
    sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
    sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
    sim.commands.submit({ tick: 200, type: 'set_orders', payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` } });
    sim.run(15000);
    const edges = s.linkGraph.edgesFor('coal');
    expect(edges.length).toBeGreaterThan(0);
    expect(edges[0]!.from).toBe(stA.stationId);
    expect(edges[0]!.to).toBe(stB.stationId);
  });
});

describe('FleetManager', () => {
  it('shared order groups propagate stop updates', () => {
    const sim = flatSim();
    const s = sim.state;
    const g = s.fleet.createGroup([1, 2]);
    s.fleet.addMember(g.id, 1);
    s.fleet.addMember(g.id, 2);
    expect(g.members).toEqual([1, 2]);
    s.fleet.updateStops(g.id, [3, 4, 5]);
    expect(s.fleet.groups.get(g.id)!.stops).toEqual([3, 4, 5]);
  });
});
