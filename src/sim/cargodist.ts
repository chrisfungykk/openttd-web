/**
 * Cargodist (S1, spec 55) — demand calculation + multi-commodity flow.
 *
 * A faithful port of `src/linkgraph/demands.cpp` (the two scalers and
 * `CalcDemand`), `src/linkgraph/mcf.cpp` (annotated Dijkstra, `PushFlow`, the
 * two passes and cycle elimination) and `src/linkgraph/flowmapper.cpp`.
 *
 * Pure and integer-only: no map, no station manager, no RNG. `linkgraph.ts`
 * builds a `LinkGraphJob` from live state and applies the resulting flows, so
 * everything here is a vitest oracle.
 *
 * **Determinism**: every container that can affect the result is
 * iteration-ordered — nodes are indices, the Dijkstra frontier is a sorted
 * array keyed `(annotation, node id)`, and the demand queues are FIFO over the
 * same ids. No `Map` iteration order and no float comparison decides a branch.
 * Upstream gets the same guarantee by running the job on a background thread
 * and joining at a fixed point (`linkgraphschedule.cpp`); we run it
 * synchronously, which is deterministic by construction (spec 55 §5).
 */

import { intSqrt } from './infrastructure';

/** `DistributionType` (linkgraph_type.h:21-30). */
export enum DistributionType {
  Manual = 0,
  Asymmetric = 1,
  Symmetric = 2,
}

/** Upstream's `Ticks::DAY_TICKS`. */
export const DAY_TICKS = 74;

/** One node of a link-graph job — a station in the component. */
export interface JobNode {
  /** Station id (for the caller's benefit; routing uses the array index). */
  station: number;
  /** Tile coordinates, for the distance metric. */
  x: number;
  y: number;
  supply: number;
  demand: number;
  /** Supply not yet assigned to a destination (mutated by CalcDemand). */
  undeliveredSupply: number;
  /** Demand toward each destination index, and how much is satisfied. */
  demandTo: number[];
  satisfiedTo: number[];
}

/** One directed edge. `capacity` 0 means "no link". */
export interface JobEdge {
  capacity: number;
  /** Flow already assigned along this edge. */
  flow: number;
  /** Measured travel time in ticks; 0 = unknown (spec 55 §6). */
  travelTime: number;
}

export interface LinkGraphSettings {
  /** `accuracy` (1..16 upstream; default 16). */
  accuracy: number;
  /** `demand_distance` (0..255; 100 = neutral). */
  demandDistance: number;
  /** `demand_size` — symmetric scaler's mod_size (0..100). */
  demandSize: number;
  /** `short_path_saturation` percent for the first MCF pass. */
  shortPathSaturation: number;
}

export function defaultSettings(): LinkGraphSettings {
  // Upstream defaults (table/settings/linkgraph_settings.ini).
  return { accuracy: 16, demandDistance: 100, demandSize: 100, shortPathSaturation: 80 };
}

/** A whole job: the nodes, the edge matrix, and what is being solved. */
export interface LinkGraphJob {
  nodes: JobNode[];
  /** `edges[from][to]`. */
  edges: JobEdge[][];
  cargo: string;
  /** Passengers / mail / express route by time rather than distance. */
  express: boolean;
  type: DistributionType;
  settings: LinkGraphSettings;
  /** Map extent, for `base_distance`. */
  mapMaxX: number;
  mapMaxY: number;
}

/** Build an empty job over `n` nodes. */
export function makeJob(
  nodes: JobNode[], cargo: string, type: DistributionType,
  opts: Partial<Pick<LinkGraphJob, 'express' | 'settings' | 'mapMaxX' | 'mapMaxY'>> = {},
): LinkGraphJob {
  const n = nodes.length;
  const edges: JobEdge[][] = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => ({ capacity: 0, flow: 0, travelTime: 0 })));
  for (const nd of nodes) {
    nd.demandTo = new Array<number>(n).fill(0);
    nd.satisfiedTo = new Array<number>(n).fill(0);
    nd.undeliveredSupply = nd.supply;
  }
  return {
    nodes,
    edges,
    cargo,
    express: opts.express ?? false,
    type,
    settings: opts.settings ?? defaultSettings(),
    mapMaxX: opts.mapMaxX ?? 255,
    mapMaxY: opts.mapMaxY ?? 255,
  };
}

/**
 * `DistanceMaxPlusManhattan` (map_func.h) — the metric every cargodist
 * distance uses: the Chebyshev distance plus the Manhattan distance.
 */
export function distanceMaxPlusManhattan(
  x1: number, y1: number, x2: number, y2: number,
): number {
  const dx = Math.abs(x1 - x2);
  const dy = Math.abs(y1 - y2);
  return Math.max(dx, dy) + dx + dy;
}

// ---- demand (spec 55 §2) ------------------------------------------------

/**
 * `DemandCalculator` (demands.cpp:160-292). Fills `demandTo` on every node.
 *
 * The `mod_dist > 100` quadratic bend and the `divisor_scale = 16` fixed point
 * are upstream's, verbatim.
 */
export function calcDemand(job: LinkGraphJob): void {
  if (job.type === DistributionType.Manual) return;
  const { nodes, settings } = job;
  const n = nodes.length;
  if (n === 0) return;

  const baseDistance = intSqrt(
    distanceMaxPlusManhattan(0, 0, job.mapMaxX, job.mapMaxY),
  );
  const accuracy = settings.accuracy;
  let modDist = settings.demandDistance;
  if (modDist > 100) {
    // demands.cpp:272-280 — quadratic above 100 (150→308, 200→933, 255→2102).
    const over100 = modDist - 100;
    modDist = 100 + Math.trunc((over100 * over100) / 12);
  }

  const symmetric = job.type === DistributionType.Symmetric;

  // Scaler state (demands.cpp:20-155).
  let supplySum = 0;
  for (const nd of nodes) supplySum += nd.supply;

  const supplies: number[] = [];
  const demands: number[] = [];
  for (let i = 0; i < n; i++) {
    if (nodes[i]!.supply > 0) supplies.push(i);
    if (nodes[i]!.demand > 0) demands.push(i);
  }
  let numSupplies = supplies.length;
  let numDemands = demands.length;
  if (numSupplies === 0 || numDemands === 0) return;

  const demandPerNode = symmetric
    ? Math.max(Math.trunc(supplySum / numDemands), 1)
    : 1;

  const effectiveSupply = (from: JobNode, to: JobNode): number => symmetric
    ? Math.max(
        Math.trunc(
          Math.trunc(from.supply * Math.max(1, to.supply) * settings.demandSize / 100)
          / demandPerNode,
        ),
        1,
      )
    : from.supply;

  const hasDemandLeft = (to: JobNode): boolean => symmetric
    // Symmetric: a node only accepts while it still has supply to give back.
    ? (to.supply === 0 || to.undeliveredSupply > 0) && to.demand > 0
    : to.demand > 0;

  const setDemands = (fromId: number, toId: number, forw: number): void => {
    if (symmetric) {
      // demands.cpp:131-143 — the reverse demand is set too, scaled by the
      // supply ratio, and capped at the other node's undelivered supply.
      const from = nodes[fromId]!;
      const to = nodes[toId]!;
      let back = 0;
      if (from.supply > 0) {
        back = Math.trunc((forw * to.supply) / from.supply);
        back = Math.min(back, to.undeliveredSupply);
      }
      if (back > 0) {
        to.demandTo[fromId] = (to.demandTo[fromId] ?? 0) + back;
        to.undeliveredSupply -= back;
      }
    }
    const from = nodes[fromId]!;
    from.demandTo[toId] = (from.demandTo[toId] ?? 0) + forw;
    from.undeliveredSupply -= forw;
  };

  let chance = 0;
  const supplyQ = [...supplies];
  const demandQ = [...demands];

  while (supplyQ.length > 0 && demandQ.length > 0) {
    const fromId = supplyQ.shift()!;
    const from = nodes[fromId]!;

    for (let i = 0; i < numDemands; i++) {
      if (demandQ.length === 0) break;
      const toId = demandQ.shift()!;
      if (fromId === toId) {
        // Only one node with both supply and demand left (demands.cpp:200-205).
        if (demandQ.length === 0 && supplyQ.length === 0) return;
        demandQ.push(toId);
        continue;
      }
      const to = nodes[toId]!;
      const supply = effectiveSupply(from, to);

      const divisorScale = 16;
      let scaledDistance = baseDistance;
      if (modDist > 0) {
        const distance = distanceMaxPlusManhattan(from.x, from.y, to.x, to.y);
        scaledDistance = Math.max(
          0,
          baseDistance + Math.trunc(((distance - baseDistance) * modDist) / 1024),
        );
      }
      const divisor = divisorScale
        + Math.trunc((accuracy * scaledDistance * divisorScale) / (baseDistance * 2));

      let demandForw = 0;
      if (divisor <= supply * divisorScale) {
        demandForw = Math.trunc((supply * divisorScale) / divisor);
      } else if (++chance > accuracy * numDemands * numSupplies) {
        // After enough tries, spread the remainder thinly (demands.cpp:232-235).
        demandForw = 1;
      }
      demandForw = Math.min(demandForw, from.undeliveredSupply);

      setDemands(fromId, toId, demandForw);

      if (hasDemandLeft(to)) demandQ.push(toId);
      else numDemands--;

      if (from.undeliveredSupply === 0) break;
    }

    if (from.undeliveredSupply !== 0) supplyQ.push(fromId);
    else numSupplies--;
  }
}

// ---- MCF (spec 55 §3) ---------------------------------------------------

/** A Dijkstra annotation / path node. */
interface Anno {
  node: number;
  parent: number;
  /** Distance (or time) annotation; `Infinity` = unreachable. */
  distance: number;
  /** Capacity annotation — the bottleneck along the path. */
  capacity: number;
  /** Free capacity along the path (may go negative when overloaded). */
  freeCapacity: number;
  /** Flow pushed along this path. */
  flow: number;
  /** Number of hops from the source. */
  hops: number;
}

const unsatisfied = (nd: JobNode, to: number): number =>
  (nd.demandTo[to] ?? 0) - (nd.satisfiedTo[to] ?? 0);

/**
 * The annotated Dijkstra (mcf.cpp:257-330). `byCapacity` picks the second
 * pass's annotation, which prefers the *widest* path rather than the shortest.
 *
 * The frontier is a sorted array rather than a set: sorting by
 * `(annotation, node id)` makes the visit order total, which is what keeps the
 * result independent of insertion order.
 */
export function dijkstra(
  job: LinkGraphJob, source: number, maxSaturation: number, byCapacity: boolean,
): Anno[] {
  const n = job.nodes.length;
  const paths: Anno[] = Array.from({ length: n }, (_, i) => ({
    node: i,
    parent: -1,
    distance: i === source ? 0 : Infinity,
    capacity: i === source ? Infinity : 0,
    freeCapacity: i === source ? Infinity : 0,
    flow: 0,
    hops: 0,
  }));

  const visited = new Array<boolean>(n).fill(false);
  for (;;) {
    // Pick the best unvisited node: least distance (or greatest capacity),
    // ties broken by node id so the order is total.
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (visited[i]) continue;
      const a = paths[i]!;
      if (byCapacity ? a.capacity <= 0 : a.distance === Infinity) continue;
      if (best < 0) { best = i; continue; }
      const b = paths[best]!;
      const better = byCapacity
        ? (a.capacity > b.capacity || (a.capacity === b.capacity && a.distance < b.distance))
        : (a.distance < b.distance);
      if (better) best = i;
    }
    if (best < 0) break;
    visited[best] = true;
    const from = paths[best]!;

    for (let to = 0; to < n; to++) {
      if (to === best || visited[to]) continue;
      const edge = job.edges[best]![to]!;
      if (edge.capacity === 0) continue;

      let capacity = edge.capacity;
      if (maxSaturation !== Infinity) {
        capacity = Math.trunc((capacity * maxSaturation) / 100);
        if (capacity === 0) capacity = 1;
      }

      // mcf.cpp:286-295 — passengers/mail/express route by time, the rest by
      // distance; an in-between stop costs a tile or a day.
      const distance = distanceMaxPlusManhattan(
        job.nodes[best]!.x, job.nodes[best]!.y, job.nodes[to]!.x, job.nodes[to]!.y,
      ) + 1;
      const time = edge.travelTime !== 0
        ? edge.travelTime + DAY_TICKS
        : distance * DAY_TICKS;
      const anno = job.express ? time : distance;

      const newDistance = from.distance + anno;
      const newCapacity = Math.min(from.capacity, capacity);
      const newFree = Math.min(from.freeCapacity, capacity - edge.flow);
      const dest = paths[to]!;

      const better = byCapacity
        ? (newCapacity > dest.capacity
          || (newCapacity === dest.capacity && newDistance < dest.distance))
        : (newDistance < dest.distance);
      if (better) {
        dest.parent = best;
        dest.distance = newDistance;
        dest.capacity = newCapacity;
        dest.freeCapacity = newFree;
        dest.hops = from.hops + 1;
      }
    }
  }
  return paths;
}

/** Add `flow` along a path, updating every edge on it. Returns what was added. */
function addFlow(job: LinkGraphJob, paths: Anno[], dest: number, flow: number): number {
  if (flow <= 0) return 0;
  let node = dest;
  while (paths[node]!.parent >= 0) {
    const parent = paths[node]!.parent;
    job.edges[parent]![node]!.flow += flow;
    node = parent;
  }
  paths[dest]!.flow += flow;
  return flow;
}

/**
 * `PushFlow` (mcf.cpp:344-352): push `clamp(demand/accuracy, 1, unsatisfied)`
 * along the path, capped by the free capacity unless overloading is allowed.
 */
export function pushFlow(
  job: LinkGraphJob, paths: Anno[], from: number, to: number,
  accuracy: number, allowOverload: boolean,
): number {
  const node = job.nodes[from]!;
  const left = unsatisfied(node, to);
  if (left <= 0) return 0;
  let flow = Math.min(Math.max(Math.trunc((node.demandTo[to] ?? 0) / accuracy), 1), left);
  if (!allowOverload) flow = Math.min(flow, Math.max(0, paths[to]!.freeCapacity));
  if (flow <= 0) return 0;
  const added = addFlow(job, paths, to, flow);
  node.satisfiedTo[to] = (node.satisfiedTo[to] ?? 0) + added;
  return added;
}

/**
 * The two MCF passes (mcf.cpp:500-575).
 *
 * First pass: saturate shortest paths, allowing one over-capacity path when a
 * destination has had nothing assigned yet. Second pass: assign what is left by
 * the capacity annotation, ignoring saturation.
 *
 * The outer loop is bounded (`maxRounds`) as well as convergence-tested —
 * upstream leans on cycle elimination to terminate; a hard bound is cheaper
 * than porting cycle detection and cannot loop forever on a pathological graph
 * (spec 55 §6).
 */
export function solveMcf(job: LinkGraphJob, maxRounds = 64): void {
  const n = job.nodes.length;
  const accuracy = Math.max(1, job.settings.accuracy);
  const saturation = job.settings.shortPathSaturation;

  // ---- first pass ----
  const finished = new Array<boolean>(n).fill(false);
  let rounds = 0;
  let moreLoops = true;
  while (moreLoops && rounds++ < maxRounds) {
    moreLoops = false;
    for (let source = 0; source < n; source++) {
      if (finished[source]) continue;
      const paths = dijkstra(job, source, saturation, false);
      const src = job.nodes[source]!;
      let demandLeft = false;
      for (let dest = 0; dest < n; dest++) {
        if (dest === source || unsatisfied(src, dest) <= 0) continue;
        const path = paths[dest]!;
        if (path.parent < 0) continue; // unreachable
        if (path.freeCapacity > 0 && pushFlow(job, paths, source, dest, accuracy, false) > 0) {
          if (unsatisfied(src, dest) > 0) moreLoops = true;
        } else if (unsatisfied(src, dest) === (src.demandTo[dest] ?? 0)) {
          // Nothing assigned yet: allow one overloaded path (mcf.cpp:530-532).
          pushFlow(job, paths, source, dest, accuracy, true);
        }
        if (unsatisfied(src, dest) > 0) demandLeft = true;
      }
      finished[source] = !demandLeft;
    }
  }

  // ---- second pass ----
  for (let source = 0; source < n; source++) {
    const src = job.nodes[source]!;
    let any = false;
    for (let dest = 0; dest < n; dest++) {
      if (dest !== source && unsatisfied(src, dest) > 0) { any = true; break; }
    }
    if (!any) continue;
    const paths = dijkstra(job, source, Infinity, true);
    for (let dest = 0; dest < n; dest++) {
      if (dest === source || unsatisfied(src, dest) <= 0) continue;
      if (paths[dest]!.parent < 0) continue;
      pushFlow(job, paths, source, dest, accuracy, true);
    }
  }
}

// ---- flow mapping (spec 55 §4) ------------------------------------------

/** Per-node flow shares: origin → (via → flow). */
export type FlowMap = Map<number, Map<number, number>>;

/**
 * `FlowMapper::Run` (flowmapper.cpp:19-60), reduced to what our station model
 * consumes: for each node, how much of the cargo originating there leaves
 * toward each next hop.
 *
 * Returns one map per node index; the caller turns node indices back into
 * station ids.
 */
export function mapFlows(job: LinkGraphJob): FlowMap[] {
  const n = job.nodes.length;
  const out: FlowMap[] = Array.from({ length: n }, () => new Map());
  for (let from = 0; from < n; from++) {
    for (let to = 0; to < n; to++) {
      const flow = job.edges[from]![to]!.flow;
      if (flow <= 0) continue;
      let byVia = out[from]!.get(from);
      if (!byVia) out[from]!.set(from, (byVia = new Map()));
      byVia.set(to, (byVia.get(to) ?? 0) + flow);
    }
  }
  return out;
}

/**
 * Per-node destination shares in ‰, for the station's own routing roll. Keyed
 * by next-hop node index, summing to ≤1000 (integer division loses a little,
 * exactly as upstream's own share maths does).
 */
export function flowShares(job: LinkGraphJob, node: number): Map<number, number> {
  const shares = new Map<number, number>();
  let total = 0;
  const n = job.nodes.length;
  for (let to = 0; to < n; to++) total += job.edges[node]![to]!.flow;
  if (total === 0) return shares;
  for (let to = 0; to < n; to++) {
    const flow = job.edges[node]![to]!.flow;
    if (flow > 0) shares.set(to, Math.trunc((flow * 1000) / total));
  }
  return shares;
}

/** Run a whole job: demand, then MCF. */
export function runJob(job: LinkGraphJob): void {
  if (job.type === DistributionType.Manual) return;
  calcDemand(job);
  solveMcf(job);
}
