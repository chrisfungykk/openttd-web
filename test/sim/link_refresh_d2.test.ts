/**
 * D2 (spec 66) — the link refresher and the edge update arithmetic.
 *
 * Expected values are the upstream formulas: `LinkRefresher::RefreshLinks`
 * (refresh.cpp:247-315), `RefreshStats` (:179-234), `PredictNextOrder`
 * (:140-173) and `LinkGraph::BaseEdge::Update` (linkgraph.cpp:217-244).
 */

import { describe, expect, it } from 'vitest';
import {
  refreshLinks, travelTimeEstimate,
  type PredictedLink, type RefreshConsist, type RefreshOrder, type RefreshWorld,
} from '../../src/sim/link_refresh';
import { updateEdge, edgeTravelTime, type LinkEdge } from '../../src/sim/linkgraph';

/** Stations laid out on a line, 10 tiles apart, so distance is easy to state. */
const world = (links: PredictedLink[]): RefreshWorld => ({
  distance: (a, b) => Math.abs(a - b) * 10,
  emit: (l) => { links.push(l); },
});

const st = (station: number, over: Partial<RefreshOrder> = {}): RefreshOrder =>
  ({ kind: 'station', station, ...over });
const depot = (): RefreshOrder => ({ kind: 'depot' });
const cond = (skipTo: number): RefreshOrder => ({ kind: 'conditional', skipTo });

const consist = (over: Partial<RefreshConsist> = {}): RefreshConsist => ({
  capacities: new Map([['coal', 40]]), maxSpeed: 100, ...over,
});

const run = (orders: RefreshOrder[], c = consist(), start = 0): PredictedLink[] => {
  const links: PredictedLink[] = [];
  refreshLinks(orders, c, world(links), start);
  return links;
};

const pairs = (links: PredictedLink[]): string[] => links.map((l) => `${l.from}->${l.to}`);

describe('D2 travel-time estimate (refresh.cpp:206-209)', () => {
  it('is distance × 4096 / max speed — the time at half max speed', () => {
    expect(travelTimeEstimate(10, 100)).toBe(Math.trunc((10 * 4096) / 100));
    expect(travelTimeEstimate(50, 128)).toBe(1600);
  });

  it('is zero for a consist that cannot move', () => {
    expect(travelTimeEstimate(10, 0)).toBe(0);
  });

  it('truncates rather than rounds', () => {
    expect(travelTimeEstimate(1, 3)).toBe(1365); // 4096/3 = 1365.33
  });
});

describe('D2 RefreshLinks over a plain route', () => {
  it('creates an edge for each consecutive station pair', () => {
    expect(pairs(run([st(1), st(2), st(3)]))).toEqual(['1->2', '2->3', '3->1']);
  });

  it('closes the loop, because an order list is circular', () => {
    expect(pairs(run([st(1), st(2)]))).toEqual(['1->2', '2->1']);
  });

  it('predicts capacity with usage zero — nothing has moved yet (§4)', () => {
    const links = run([st(1), st(2)]);
    expect(links[0]!.capacity).toBe(40);
    expect(links[0]!.cargo).toBe('coal');
    expect(links[0]!.mode.increase).toBe(false); // Refresh, so it is idempotent
  });

  it('carries the estimated travel time on every link', () => {
    const links = run([st(1), st(3)]);
    // Distance 20 at max speed 100.
    expect(links[0]!.time).toBe(travelTimeEstimate(20, 100));
  });

  it('creates one edge per cargo the consist carries', () => {
    const links = run([st(1), st(2)], consist({
      capacities: new Map([['coal', 40], ['mail', 10]]),
    }));
    expect(links.filter((l) => l.from === 1).map((l) => [l.cargo, l.capacity]))
      .toEqual([['coal', 40], ['mail', 10]]);
  });

  it('creates nothing for a cargo with zero capacity', () => {
    expect(run([st(1), st(2)], consist({ capacities: new Map([['coal', 0]]) }))).toEqual([]);
  });

  it('creates nothing for a consist that cannot move (:195)', () => {
    expect(run([st(1), st(2)], consist({ maxSpeed: 0 }))).toEqual([]);
  });

  it('creates nothing from an order list with one station', () => {
    // The only pair would be 1->1, and a self-link is not a link (:187).
    expect(run([st(1)])).toEqual([]);
  });

  it('never creates a self-link when two orders name the same station', () => {
    expect(pairs(run([st(1), st(1), st(2)]))).toEqual(['1->2', '2->1']);
  });

  it('creates nothing from an empty order list', () => {
    expect(run([])).toEqual([]);
  });
});

describe('D2 non-station orders (refresh.cpp:294, :312-314)', () => {
  it('steps over a depot without ending the route', () => {
    // Cargo does travel A → B, the depot visit notwithstanding.
    expect(pairs(run([st(1), depot(), st(2)]))).toEqual(['1->2', '2->1']);
  });

  it('steps over several depots in a row', () => {
    expect(pairs(run([st(1), depot(), depot(), st(2)]))).toEqual(['1->2', '2->1']);
  });

  it('creates nothing from a route of depots only', () => {
    expect(run([depot(), depot()])).toEqual([]);
  });
});

describe('D2 CanLeaveWithCargo (refresh.cpp:304)', () => {
  it('breaks the chain at an unload-all + no-load stop', () => {
    // The consist arrives at 2, empties, cannot reload — so no 2->3 link.
    expect(pairs(run([st(1), st(2, { noLoad: true }), st(3)])))
      .toEqual(['1->2', '3->1']);
  });

  it('keeps the chain when the stop forbids loading but also unloading', () => {
    // It leaves with what it kept, so the onward link exists.
    const links = run([st(1), st(2, { noLoad: true, noUnload: true }), st(3)]);
    expect(pairs(links)).toEqual(['1->2', '2->3', '3->1']);
  });

  it('marks a link restricted when its source cannot be loaded at (:204)', () => {
    const links = run([st(1, { noLoad: true, noUnload: true }), st(2)],
      consist({ hasCargo: true }));
    expect(links[0]!.mode.restricted).toBe(true);
  });

  it('marks an ordinary link unrestricted', () => {
    expect(run([st(1), st(2)])[0]!.mode.restricted).toBe(false);
  });
});

describe('D2 conditional orders (PredictNextOrder, refresh.cpp:140-173)', () => {
  it('creates links for both sides of a conditional jump', () => {
    // 0: station 1, 1: conditional -> 3, 2: station 2, 3: station 3.
    const p = pairs(run([st(1), cond(3), st(2), st(3)]));
    expect(p).toContain('1->2'); // fall-through
    expect(p).toContain('1->3'); // taken branch
  });

  it('steps over a conditional whose target is out of range', () => {
    expect(pairs(run([st(1), cond(99), st(2)]))).toEqual(['1->2', '2->1']);
  });

  it('terminates on a conditional that jumps to itself', () => {
    // The hop set is the termination proof (refresh.h:51-56).
    expect(() => run([st(1), cond(1), st(2)])).not.toThrow();
  });

  it('terminates on a pair of conditionals jumping to each other', () => {
    expect(() => run([st(1), cond(2), cond(1), st(2)])).not.toThrow();
  });
});

describe('D2 the hop set terminates cyclic routes (refresh.h:51-56)', () => {
  it('visits each hop once on a plain loop', () => {
    const p = pairs(run([st(1), st(2), st(3), st(4)]));
    expect(p).toEqual(['1->2', '2->3', '3->4', '4->1']);
    expect(new Set(p).size).toBe(p.length);
  });

  it('does not loop forever on a long route', () => {
    const orders = Array.from({ length: 20 }, (_, i) => st(i + 1));
    expect(pairs(run(orders))).toHaveLength(20);
  });

  it('starts from the given order and still covers the whole loop', () => {
    const from2 = pairs(run([st(1), st(2), st(3)], consist(), 1));
    expect(from2).toEqual(['2->3', '3->1', '1->2']);
  });
});

describe('D2 BaseEdge::Update — Increase (linkgraph.cpp:222-231)', () => {
  const edge = (over: Partial<LinkEdge> = {}): LinkEdge => ({
    from: 1, to: 2, capacity: 10, usage: 4, travelTimeSum: 0,
    unrestricted: true, restricted: false, ...over,
  });

  it('applies a first measurement to the whole resulting capacity', () => {
    const e = edge({ capacity: 10, travelTimeSum: 0 });
    updateEdge(e, 5, 5, 100, { increase: true, restricted: false });
    expect(e.travelTimeSum).toBe((10 + 5) * 100);
    expect(e.capacity).toBe(15);
  });

  it('extends the existing average when the update has no measurement', () => {
    // sum 1000 over capacity 10 = 100/unit; adding 5 units keeps that average.
    const e = edge({ capacity: 10, travelTimeSum: 1000 });
    updateEdge(e, 5, 0, 0, { increase: true, restricted: false });
    expect(e.travelTimeSum).toBe(1000 + 100 * 5);
    expect(edgeTravelTime(e)).toBe(100);
  });

  it('weights a new measurement by the capacity it applies to', () => {
    const e = edge({ capacity: 10, travelTimeSum: 1000 });
    updateEdge(e, 10, 0, 200, { increase: true, restricted: false });
    expect(e.travelTimeSum).toBe(1000 + 200 * 10);
    expect(edgeTravelTime(e)).toBe(150); // the average of 100 and 200
  });

  it('adds capacity and usage rather than raising them', () => {
    const e = edge({ capacity: 10, usage: 4 });
    updateEdge(e, 3, 2, 50, { increase: true, restricted: false });
    expect([e.capacity, e.usage]).toEqual([13, 6]);
  });
});

describe('D2 BaseEdge::Update — Refresh (linkgraph.cpp:232-238)', () => {
  const edge = (over: Partial<LinkEdge> = {}): LinkEdge => ({
    from: 1, to: 2, capacity: 10, usage: 4, travelTimeSum: 0,
    unrestricted: true, restricted: false, ...over,
  });

  it('raises capacity to the maximum rather than adding', () => {
    const e = edge({ capacity: 10 });
    updateEdge(e, 6, 0, 0, { increase: false, restricted: false });
    expect(e.capacity).toBe(10);
    updateEdge(e, 16, 0, 0, { increase: false, restricted: false });
    expect(e.capacity).toBe(16);
  });

  it('applies a first measurement to the resulting capacity', () => {
    const e = edge({ capacity: 10, travelTimeSum: 0 });
    updateEdge(e, 20, 0, 30, { increase: false, restricted: false });
    expect(e.capacity).toBe(20);
    expect(e.travelTimeSum).toBe(30 * 20);
    expect(edgeTravelTime(e)).toBe(30);
  });

  it('scales the sum when capacity grows, so the average is preserved', () => {
    // This is the guard the whole weighted-sum design exists for: raising
    // capacity without a new measurement must not drop the average.
    const e = edge({ capacity: 10, travelTimeSum: 1000 });
    updateEdge(e, 20, 0, 999, { increase: false, restricted: false });
    expect(e.capacity).toBe(20);
    expect(edgeTravelTime(e)).toBe(100); // unchanged
  });

  it('leaves the sum alone when capacity does not grow', () => {
    const e = edge({ capacity: 10, travelTimeSum: 1000 });
    updateEdge(e, 5, 0, 999, { increase: false, restricted: false });
    expect(e.travelTimeSum).toBe(1000);
  });

  it('raises usage to the maximum', () => {
    const e = edge({ usage: 4 });
    updateEdge(e, 10, 2, 0, { increase: false, restricted: false });
    expect(e.usage).toBe(4);
    updateEdge(e, 10, 9, 0, { increase: false, restricted: false });
    expect(e.usage).toBe(9);
  });

  it('is idempotent — the property that lets the refresher run every recalc', () => {
    const e = edge({ capacity: 10, travelTimeSum: 1000 });
    const snapshot = { ...e };
    for (let i = 0; i < 5; i++) updateEdge(e, 10, 0, 100, { increase: false, restricted: false });
    expect(e).toEqual(snapshot);
  });
});

describe('D2 edge restriction flags (linkgraph.cpp:241-242)', () => {
  const edge = (): LinkEdge => ({
    from: 1, to: 2, capacity: 10, usage: 0, travelTimeSum: 0,
    unrestricted: false, restricted: false,
  });

  it('stamps unrestricted for an ordinary update', () => {
    const e = edge();
    updateEdge(e, 10, 0, 0, { increase: false, restricted: false });
    expect([e.unrestricted, e.restricted]).toEqual([true, false]);
  });

  it('stamps restricted for a no-load source', () => {
    const e = edge();
    updateEdge(e, 10, 0, 0, { increase: false, restricted: true });
    expect([e.unrestricted, e.restricted]).toEqual([false, true]);
  });

  it('carries both once both kinds have touched the edge', () => {
    const e = edge();
    updateEdge(e, 10, 0, 0, { increase: false, restricted: true });
    updateEdge(e, 10, 0, 0, { increase: false, restricted: false });
    expect([e.unrestricted, e.restricted]).toEqual([true, true]);
  });
});

describe('D2 TravelTime (linkgraph.h:60)', () => {
  it('is the sum divided by capacity, truncated', () => {
    expect(edgeTravelTime({ from: 1, to: 2, capacity: 3, usage: 0,
      travelTimeSum: 100, unrestricted: true, restricted: false })).toBe(33);
  });

  it('is zero for an edge with no capacity', () => {
    expect(edgeTravelTime({ from: 1, to: 2, capacity: 0, usage: 0,
      travelTimeSum: 100, unrestricted: true, restricted: false })).toBe(0);
  });
});
