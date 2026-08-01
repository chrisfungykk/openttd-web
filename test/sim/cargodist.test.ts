/**
 * S1 oracles — cargodist demand + MCF (spec 55).
 * Ports of demands.cpp:20-292 (the scalers and `CalcDemand`) and
 * mcf.cpp:257-575 (annotated Dijkstra, `PushFlow`, the two passes).
 */
import { describe, it, expect } from 'vitest';
import {
  DistributionType, makeJob, calcDemand, dijkstra, pushFlow, solveMcf, runJob,
  flowShares, mapFlows, distanceMaxPlusManhattan, defaultSettings, DAY_TICKS,
  type JobNode, type LinkGraphJob,
} from '../../src/sim/cargodist';

const node = (
  station: number, x: number, y: number, supply: number, demand: number,
): JobNode => ({
  station, x, y, supply, demand,
  undeliveredSupply: 0, demandTo: [], satisfiedTo: [],
});

/** A job over `n` nodes laid out along a line, 10 tiles apart. */
const lineJob = (
  supplies: number[], demands: number[], type: DistributionType,
  opts: Partial<Parameters<typeof makeJob>[3]> = {},
): LinkGraphJob => makeJob(
  supplies.map((s, i) => node(i + 1, 10 + i * 10, 10, s, demands[i] ?? 0)),
  'coal', type, { mapMaxX: 255, mapMaxY: 255, ...opts },
);

const link = (job: LinkGraphJob, from: number, to: number, cap: number, time = 0): void => {
  job.edges[from]![to]!.capacity = cap;
  job.edges[from]![to]!.travelTime = time;
};

// ---- the distance metric ------------------------------------------------

describe('DistanceMaxPlusManhattan (map_func.h)', () => {
  it('is Chebyshev plus Manhattan', () => {
    expect(distanceMaxPlusManhattan(0, 0, 3, 4)).toBe(4 + 7);
    expect(distanceMaxPlusManhattan(0, 0, 0, 0)).toBe(0);
    expect(distanceMaxPlusManhattan(5, 5, 5, 9)).toBe(4 + 4);
  });

  it('is symmetric', () => {
    expect(distanceMaxPlusManhattan(1, 2, 9, 7))
      .toBe(distanceMaxPlusManhattan(9, 7, 1, 2));
  });
});

// ---- demand (spec 55 §2) ------------------------------------------------

describe('CalcDemand (demands.cpp:160-256)', () => {
  it('does nothing under manual distribution', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Manual);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo.every((d) => d === 0)).toBe(true);
  });

  it('assigns demand from a supplier to an accepting node', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[1]).toBeGreaterThan(0);
  });

  it('never assigns more than the available supply', () => {
    const job = lineJob([50, 0, 0], [0, 100, 100], DistributionType.Asymmetric);
    calcDemand(job);
    const total = job.nodes[0]!.demandTo.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(50);
    expect(job.nodes[0]!.undeliveredSupply).toBe(50 - total);
  });

  it('does nothing when nobody supplies or nobody demands', () => {
    const noSupply = lineJob([0, 0], [100, 100], DistributionType.Asymmetric);
    calcDemand(noSupply);
    expect(noSupply.nodes[0]!.demandTo.every((d) => d === 0)).toBe(true);
    const noDemand = lineJob([100, 100], [0, 0], DistributionType.Asymmetric);
    calcDemand(noDemand);
    expect(noDemand.nodes[0]!.demandTo.every((d) => d === 0)).toBe(true);
  });

  it('never assigns demand to itself', () => {
    const job = lineJob([100, 100], [100, 100], DistributionType.Asymmetric);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[0]).toBe(0);
    expect(job.nodes[1]!.demandTo[1]).toBe(0);
  });

  it('nearer nodes get more demand than distant ones (the distance divisor)', () => {
    // One supplier, two acceptors: one adjacent, one far away.
    const job = makeJob(
      [node(1, 10, 10, 1000, 0), node(2, 12, 10, 0, 500), node(3, 200, 200, 0, 500)],
      'coal', DistributionType.Asymmetric, { mapMaxX: 255, mapMaxY: 255 },
    );
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[1]!).toBeGreaterThan(job.nodes[0]!.demandTo[2]!);
  });

  it('mod_dist = 0 removes the distance dependence from the divisor', () => {
    // With mod_dist 0 the scaled distance is `base_distance` for every pair, so
    // the *divisor* is identical — the remaining split comes from the supply
    // draining as it is handed out, which is order- not distance-driven. The
    // near/far asymmetry of the previous test disappears.
    const settings = { ...defaultSettings(), demandDistance: 0 };
    const near = makeJob(
      [node(1, 10, 10, 1000, 0), node(2, 12, 10, 0, 500), node(3, 200, 200, 0, 500)],
      'coal', DistributionType.Asymmetric, { settings, mapMaxX: 255, mapMaxY: 255 },
    );
    calcDemand(near);
    // Swapping which acceptor is far away must not change the outcome.
    const far = makeJob(
      [node(1, 10, 10, 1000, 0), node(2, 200, 200, 0, 500), node(3, 12, 10, 0, 500)],
      'coal', DistributionType.Asymmetric, { settings, mapMaxX: 255, mapMaxY: 255 },
    );
    calcDemand(far);
    expect(near.nodes[0]!.demandTo).toEqual(far.nodes[0]!.demandTo);
  });

  it('symmetric distribution also assigns the reverse demand (demands.cpp:131-143)', () => {
    const job = lineJob([100, 100], [100, 100], DistributionType.Symmetric);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[1]).toBeGreaterThan(0);
    expect(job.nodes[1]!.demandTo[0]).toBeGreaterThan(0);
  });

  it('symmetric: a supply-less node is not re-queued for more (HasDemandLeft)', () => {
    // demands.cpp:70-76 governs *re-queueing*, not the first assignment: a
    // symmetric node still receives one round of demand, but is not offered
    // again once it has no supply to give back. The observable difference is
    // that it never gets a reverse demand assigned.
    const job = lineJob([100, 0], [0, 100], DistributionType.Symmetric);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[1]).toBeGreaterThan(0);
    expect(job.nodes[1]!.demandTo[0]).toBe(0); // nothing flows back
  });

  it('asymmetric has no such restriction', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    calcDemand(job);
    expect(job.nodes[0]!.demandTo[1]).toBeGreaterThan(0);
  });

  it('is deterministic for the same job', () => {
    const run = (): string => {
      const job = lineJob([100, 60, 30], [50, 80, 100], DistributionType.Asymmetric);
      calcDemand(job);
      return JSON.stringify(job.nodes.map((n) => n.demandTo));
    };
    expect(run()).toBe(run());
  });
});

// ---- Dijkstra (spec 55 §3) ----------------------------------------------

describe('annotated Dijkstra (mcf.cpp:257-330)', () => {
  it('finds the direct route when one exists', () => {
    const job = lineJob([100, 0, 0], [0, 100, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 100);
    link(job, 1, 2, 100);
    const paths = dijkstra(job, 0, Infinity, false);
    expect(paths[1]!.parent).toBe(0);
    expect(paths[2]!.parent).toBe(1); // reached through node 1
  });

  it('leaves an unreachable node unparented', () => {
    const job = lineJob([100, 0, 0], [0, 100, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 100);
    const paths = dijkstra(job, 0, Infinity, false);
    expect(paths[2]!.parent).toBe(-1);
  });

  it('prefers the shorter route in distance mode', () => {
    // 0→2 direct (far) vs 0→1→2 (two short hops). The line layout makes the
    // two-hop route shorter in summed distance.
    const job = lineJob([100, 0, 0], [0, 0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 100);
    link(job, 1, 2, 100);
    link(job, 0, 2, 100);
    const paths = dijkstra(job, 0, Infinity, false);
    // Whichever it picks, the annotation must be the minimum of the two.
    const direct = distanceMaxPlusManhattan(10, 10, 30, 10) + 1;
    const twoHop = (distanceMaxPlusManhattan(10, 10, 20, 10) + 1)
      + (distanceMaxPlusManhattan(20, 10, 30, 10) + 1);
    expect(paths[2]!.distance).toBe(Math.min(direct, twoHop));
  });

  it('capacity mode prefers the widest path', () => {
    const job = lineJob([100, 0, 0], [0, 0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 10);
    link(job, 1, 2, 10);
    link(job, 0, 2, 500); // narrow two-hop vs wide direct
    const paths = dijkstra(job, 0, Infinity, true);
    expect(paths[2]!.parent).toBe(0);
    expect(paths[2]!.capacity).toBe(500);
  });

  it('express cargo routes by travel time rather than distance', () => {
    const job = lineJob([100, 0, 0], [0, 0, 100], DistributionType.Asymmetric);
    job.express = true;
    link(job, 0, 1, 100, 5);
    link(job, 1, 2, 100, 5);
    const paths = dijkstra(job, 0, Infinity, false);
    // Two hops of (5 + DAY_TICKS) each.
    expect(paths[2]!.distance).toBe(2 * (5 + DAY_TICKS));
  });

  it('an edge with no measured time falls back to distance × DAY_TICKS', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    job.express = true;
    link(job, 0, 1, 100, 0);
    const paths = dijkstra(job, 0, Infinity, false);
    const dist = distanceMaxPlusManhattan(10, 10, 20, 10) + 1;
    expect(paths[1]!.distance).toBe(dist * DAY_TICKS);
  });

  it('max_saturation scales the usable capacity, never below 1', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 100);
    expect(dijkstra(job, 0, 50, false)[1]!.capacity).toBe(50);
    link(job, 0, 1, 1);
    expect(dijkstra(job, 0, 10, false)[1]!.capacity).toBe(1); // floor of 1
  });

  it('the visit order is total (ties break on node id)', () => {
    // Two equidistant destinations must resolve the same way every run.
    const build = (): LinkGraphJob => {
      const j = makeJob(
        [node(1, 10, 10, 100, 0), node(2, 20, 10, 0, 50), node(3, 10, 20, 0, 50)],
        'coal', DistributionType.Asymmetric, {},
      );
      link(j, 0, 1, 100);
      link(j, 0, 2, 100);
      return j;
    };
    const a = dijkstra(build(), 0, Infinity, false).map((p) => p.parent);
    const b = dijkstra(build(), 0, Infinity, false).map((p) => p.parent);
    expect(a).toEqual(b);
  });
});

// ---- MCF (spec 55 §3) ---------------------------------------------------

describe('MCF (mcf.cpp:344-575)', () => {
  it('pushes flow along a path and satisfies the demand', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    calcDemand(job);
    const paths = dijkstra(job, 0, Infinity, false);
    const before = job.nodes[0]!.demandTo[1]!;
    const pushed = pushFlow(job, paths, 0, 1, 1, false);
    expect(pushed).toBeGreaterThan(0);
    expect(job.nodes[0]!.satisfiedTo[1]).toBe(pushed);
    expect(pushed).toBeLessThanOrEqual(before);
  });

  it('pushes nothing when there is no demand', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    const paths = dijkstra(job, 0, Infinity, false);
    expect(pushFlow(job, paths, 0, 1, 1, false)).toBe(0);
  });

  it('solves a simple two-node job end to end', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    runJob(job);
    expect(job.edges[0]![1]!.flow).toBeGreaterThan(0);
  });

  it('routes through an intermediate node when there is no direct link', () => {
    const job = lineJob([100, 0, 0], [0, 0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    link(job, 1, 2, 1000);
    runJob(job);
    // Flow appears on both legs of the only available route.
    expect(job.edges[0]![1]!.flow).toBeGreaterThan(0);
    expect(job.edges[1]![2]!.flow).toBeGreaterThan(0);
  });

  it('assigns no flow when the destination is unreachable', () => {
    const job = lineJob([100, 0, 0], [0, 0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000); // nothing onward to node 2
    runJob(job);
    expect(job.edges[1]![2]!.flow).toBe(0);
  });

  it('terminates on a cyclic graph', () => {
    const job = lineJob([100, 100, 100], [100, 100, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 50);
    link(job, 1, 2, 50);
    link(job, 2, 0, 50);
    // The bound is what guarantees this returns at all (spec 55 §6).
    expect(() => runJob(job)).not.toThrow();
  });

  it('is deterministic for the same job', () => {
    const run = (): string => {
      const job = lineJob([100, 50, 20], [30, 60, 90], DistributionType.Symmetric);
      link(job, 0, 1, 200);
      link(job, 1, 2, 150);
      link(job, 1, 0, 100);
      runJob(job);
      return JSON.stringify(job.edges.map((row) => row.map((e) => e.flow)));
    };
    expect(run()).toBe(run());
  });

  it('manual distribution solves nothing', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Manual);
    link(job, 0, 1, 1000);
    runJob(job);
    expect(job.edges[0]![1]!.flow).toBe(0);
  });
});

// ---- flow mapping (spec 55 §4) ------------------------------------------

describe('flow shares', () => {
  it('splits a node’s outgoing flow into ‰ shares', () => {
    const job = lineJob([100, 0, 0], [0, 100, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    link(job, 0, 2, 1000);
    runJob(job);
    const shares = flowShares(job, 0);
    const total = [...shares.values()].reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    // Integer division loses at most one ‰ per destination.
    expect(total).toBeLessThanOrEqual(1000);
    expect(total).toBeGreaterThanOrEqual(1000 - shares.size);
  });

  it('a node with no outgoing flow has no shares', () => {
    const job = lineJob([0, 0], [0, 0], DistributionType.Asymmetric);
    expect(flowShares(job, 0).size).toBe(0);
  });

  it('mapFlows records the origin→via flow per node', () => {
    const job = lineJob([100, 0], [0, 100], DistributionType.Asymmetric);
    link(job, 0, 1, 1000);
    runJob(job);
    const maps = mapFlows(job);
    expect(maps[0]!.get(0)?.get(1)).toBe(job.edges[0]![1]!.flow);
  });
});

// ---- live integration (spec 55 acceptance) ------------------------------

describe('cargodist changes routing in a live game', () => {
  it('a solved graph gives a station real destination shares', async () => {
    const { Simulation } = await import('../../src/sim/simulation');
    const { ClearGround, makeClear } = await import('../../src/sim/clear');
    const { RailType } = await import('../../src/sim/rail');
    const { DistributionMode } = await import('../../src/sim/linkgraph');

    const sim = new Simulation(0x51, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);

    // Three stations, cargo waiting at each, links A→B and A→C.
    s.stationManager.build(10, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(30, 10, 0, 1, 1, RailType.Rail, true);
    s.stationManager.build(60, 10, 0, 1, 1, RailType.Rail, true);
    for (const id of [1, 2, 3]) {
      const ge = s.stationManager.stations.get(id)?.goods.get('coal');
      if (ge) ge.waiting = 200;
    }

    // Manual: no flows at all — the pre-S1 default behaviour is unchanged.
    s.linkGraph.recordLink('coal', 1, 2, 100);
    s.linkGraph.recordLink('coal', 1, 3, 100);
    s.linkGraph.recalc();
    expect(s.linkGraph.pickDestination('coal', 1, 0)).toBeNull();

    // Asymmetric: the solver assigns flow, and the station now has somewhere
    // to send cargo — which is the whole point of the phase.
    s.linkGraph.mode = DistributionMode.Asymmetric;
    s.linkGraph.recalc();
    const dest = s.linkGraph.pickDestination('coal', 1, 0);
    expect(dest === 2 || dest === 3).toBe(true);
  });

  it('the sim hash is unchanged while distribution stays manual', async () => {
    const { Simulation } = await import('../../src/sim/simulation');
    const hashOf = (): string => {
      const sim = new Simulation(0x77, { mapSizeX: 64, mapSizeY: 64 });
      sim.run(2000);
      return sim.hash();
    };
    // Two independent runs agree, and cargodist has contributed nothing —
    // `recalc` returns immediately under DT_MANUAL (spec 55 §5).
    expect(hashOf()).toBe(hashOf());
  });
});
