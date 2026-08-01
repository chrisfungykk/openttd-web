/**
 * D2 (spec 66 §6) — the refresher wired into the live link graph: a route
 * predicted from orders routes cargo before any delivery, the opt-in leaves an
 * unconfigured game untouched, and repeated refreshes are idempotent.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation, trainRefreshInputs } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { DistributionMode, edgeTravelTime } from '../../src/sim/linkgraph';
import { RailType } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

/** Three stations with coal waiting, cargodist on, refresher opt-in per test. */
function setup(refresh: boolean): Simulation {
  const sim = new Simulation(0xeeee, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  s.linkGraph.mode = DistributionMode.Asymmetric;
  s.linkGraph.refreshEnabled = refresh;
  s.stationManager.build(10, 10, 0, 1, 1, RailType.Rail, true);
  s.stationManager.build(30, 10, 0, 1, 1, RailType.Rail, true);
  s.stationManager.build(50, 10, 0, 1, 1, RailType.Rail, true);
  for (const id of [1, 2, 3]) {
    const ge = s.stationManager.stations.get(id)?.goods.get('coal');
    if (ge) ge.waiting = 100;
  }
  return sim;
}

/** One "train": the refresher only reads orders, capacities and max speed. */
const fleet = (stations: number[], capacity = 40, maxSpeed = 100): {
  orders: { kind: 'station'; station: number }[];
  consist: { capacities: Map<string, number>; maxSpeed: number };
}[] => [{
  orders: stations.map((station) => ({ kind: 'station' as const, station })),
  consist: { capacities: new Map([['coal', capacity]]), maxSpeed },
}];

describe('D2 predicted links reach the solver', () => {
  it('routes cargo over a route no vehicle has yet run', () => {
    // This is the whole point: before D2 the 1→2 edge did not exist until a
    // delivery created it, and the recalc that ran in between saw nothing.
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2]));
    s.linkGraph.recalc();
    expect(s.linkGraph.flows.get('coal')?.get(1)?.has(2)).toBe(true);
  });

  it('creates the edges with the predicted capacity and no usage', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2, 3], 55));
    const edges = s.linkGraph.edgesFor('coal');
    expect(edges.map((e) => [e.from, e.to, e.capacity, e.usage]))
      .toEqual([[1, 2, 55, 0], [2, 3, 55, 0], [3, 1, 55, 0]]);
  });

  it('carries the estimated travel time onto the edge', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2]));
    const e = s.linkGraph.edgesFor('coal').find((x) => x.from === 1 && x.to === 2)!;
    // Stations 20 tiles apart at max speed 100 → 20*4096/100.
    expect(edgeTravelTime(e)).toBe(Math.trunc((20 * 4096) / 100));
  });

  it('is idempotent across repeated refreshes', () => {
    const s = setup(true).state;
    for (let i = 0; i < 4; i++) s.linkGraph.refreshFleet(fleet([1, 2]));
    const e = s.linkGraph.edgesFor('coal').find((x) => x.from === 1 && x.to === 2)!;
    expect([e.capacity, e.usage]).toEqual([40, 0]);
  });

  it('raises a predicted edge when a bigger consist appears', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2], 40));
    s.linkGraph.refreshFleet(fleet([1, 2], 90));
    expect(s.linkGraph.edgesFor('coal')[0]!.capacity).toBe(90);
  });

  it('does not lower a predicted edge for a smaller consist', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2], 90));
    s.linkGraph.refreshFleet(fleet([1, 2], 40));
    expect(s.linkGraph.edgesFor('coal')[0]!.capacity).toBe(90);
  });

  it('skips a consist that cannot move', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2], 40, 0));
    expect(s.linkGraph.edgesFor('coal')).toEqual([]);
  });

  it('skips a station that no longer exists', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 99]));
    expect(s.linkGraph.edgesFor('coal')).toEqual([]);
  });
});

describe('D2 the opt-in leaves an unconfigured game untouched', () => {
  it('predicts nothing when the refresher is off', () => {
    const s = setup(false).state;
    s.linkGraph.refreshFleet(fleet([1, 2]));
    expect(s.linkGraph.edgesFor('coal')).toEqual([]);
  });

  it('records no measured travel time when the refresher is off', () => {
    // A non-zero time changes which path the MCF picks for time-routed cargo,
    // so a pre-D2 game keeps the `distance × DAY_TICKS` fallback exactly.
    const s = setup(false).state;
    s.linkGraph.recordLink('coal', 1, 2, 40, 500);
    expect(edgeTravelTime(s.linkGraph.edgesFor('coal')[0]!)).toBe(0);
  });

  it('records the measured travel time once the refresher is on', () => {
    const s = setup(true).state;
    s.linkGraph.recordLink('coal', 1, 2, 40, 500);
    expect(edgeTravelTime(s.linkGraph.edgesFor('coal')[0]!)).toBe(500);
  });
});

describe('D2 deliveries and predictions combine', () => {
  it('a delivery adds usage to a predicted edge without duplicating it', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2], 40));
    s.linkGraph.recordLink('coal', 1, 2, 30, 200);
    const edges = s.linkGraph.edgesFor('coal').filter((e) => e.from === 1 && e.to === 2);
    expect(edges).toHaveLength(1);
    // Increase adds: capacity 40 + 30, usage 0 + 30.
    expect([edges[0]!.capacity, edges[0]!.usage]).toEqual([70, 30]);
  });

  it('a measured delivery pulls the average toward its own time', () => {
    const s = setup(true).state;
    s.linkGraph.refreshFleet(fleet([1, 2], 40)); // estimate 819 over 40 units
    const predicted = edgeTravelTime(s.linkGraph.edgesFor('coal')[0]!);
    s.linkGraph.recordLink('coal', 1, 2, 40, 100);
    const after = edgeTravelTime(s.linkGraph.edgesFor('coal')[0]!);
    expect(after).toBeLessThan(predicted);
    expect(after).toBeGreaterThan(100);
  });
});

describe('D2 trainRefreshInputs projects the fleet', () => {
  it('produces nothing for a fleet with no trains', () => {
    expect(trainRefreshInputs(setup(true).state)).toEqual([]);
  });
});
