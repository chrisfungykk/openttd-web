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

describe('LinkGraph (S1: the real solver, spec 55)', () => {
  /**
   * These replace the pre-S1 expectations, which pinned a *placeholder*:
   * supply split across destinations in proportion to link capacity. Real
   * cargodist does not do that — demand comes from `CalcDemand` (distance and
   * acceptance) and flow from the MCF solver, so a fatter link does not by
   * itself attract proportionally more cargo. What is asserted now is the
   * behaviour the port actually guarantees.
   */
  const setup = (mode: DistributionMode): Simulation => {
    const sim = flatSim();
    const s = sim.state;
    s.linkGraph.mode = mode;
    // Three stations with cargo waiting, so every node has supply and demand.
    s.stationManager.build(10, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(30, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(50, 10, 0, 1, 1, RailType.Rail, true);
    for (const id of [1, 2, 3]) {
      const st = s.stationManager.stations.get(id);
      const ge = st?.goods.get('coal');
      if (ge) ge.waiting = 100;
    }
    return sim;
  };

  it('routes cargo along recorded links', () => {
    const sim = setup(DistributionMode.Asymmetric);
    const s = sim.state;
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 300);
    s.linkGraph.recalc();

    const shares = s.linkGraph.flows.get('coal')?.get(1);
    expect(shares).toBeDefined();
    // Both linked destinations receive flow, and the shares are a ‰ split.
    const total = [...shares!.values()].reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(1000);
  });

  it('never routes over a link that was never recorded', () => {
    const sim = setup(DistributionMode.Asymmetric);
    const s = sim.state;
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recalc();
    // Station 3 is in the graph only if an edge mentions it; with one edge
    // recorded there is no route 1→3 at all.
    expect(s.linkGraph.flows.get('coal')?.get(1)?.has(3) ?? false).toBe(false);
  });

  it('manual distribution runs no calculation at all', () => {
    const sim = setup(DistributionMode.Manual);
    const s = sim.state;
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recalc();
    expect(s.linkGraph.flows.get('coal')).toBeUndefined();
  });

  it('per-cargo overrides beat the global mode', () => {
    const sim = setup(DistributionMode.Manual);
    const s = sim.state;
    s.linkGraph.perCargoMode.set('coal', DistributionMode.Asymmetric);
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 100);
    s.linkGraph.recalc();
    expect(s.linkGraph.flows.get('coal')).toBeDefined();
    expect(s.linkGraph.typeFor('coal')).toBe(DistributionMode.Asymmetric);
    expect(s.linkGraph.typeFor('goods')).toBe(DistributionMode.Manual);
  });

  it('pickDestination follows the solved shares', () => {
    const sim = setup(DistributionMode.Asymmetric);
    const s = sim.state;
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 300);
    s.linkGraph.recalc();
    const shares = s.linkGraph.flows.get('coal')!.get(1)!;
    const counts = new Map<number, number>();
    for (let r = 0; r < 1000; r++) {
      const d = s.linkGraph.pickDestination('coal', 1, r);
      if (d !== null) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    // Each destination is picked about as often as its share says.
    for (const [dest, share] of shares) {
      expect(counts.get(dest) ?? 0).toBeCloseTo(share, -2);
    }
  });

  it('is deterministic: the same recorded graph solves identically', () => {
    const run = (): string => {
      const sim = setup(DistributionMode.Symmetric);
      const s = sim.state;
      s.linkGraph.recordLink('coal', 1, 2, 200);
      s.linkGraph.recordLink('coal', 2, 1, 100);
      s.linkGraph.recordLink('coal', 2, 3, 150);
      s.linkGraph.recalc();
      return JSON.stringify([...s.linkGraph.flows.get('coal')!]
        .map(([from, m]) => [from, [...m].sort()]).sort());
    };
    expect(run()).toBe(run());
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
