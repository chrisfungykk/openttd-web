/**
 * Cargodist — link graph, and the bridge to the real solver.
 *
 * S1 (spec 55) replaced this file's own share-splitting heuristic with a
 * faithful port of upstream's demand calculator and multi-commodity flow
 * solver, which live in `cargodist.ts` (pure). What stays here is the *live*
 * half: recording links from deliveries, projecting them into a job, and
 * turning the solved flows back into per-station destination shares.
 *
 * Determinism: the job is built from station ids in ascending order and solved
 * synchronously, so the whole recalc is a pure function of the recorded edges.
 * Upstream reaches the same guarantee by joining its background job at a fixed
 * point (`linkgraphschedule.cpp`); see spec 55 §5.
 */

import { StationManager } from './station';
import type { GameMap } from './map';
import {
  DistributionType, makeJob, runJob, flowShares, defaultSettings,
  type JobNode, type LinkGraphSettings,
} from './cargodist';
import { CARGO_SPECS, isExpressCargo } from './data/cargo';
import {
  refreshLinks, type PredictedLink, type RefreshConsist, type RefreshOrder,
} from './link_refresh';

export type { PredictedLink, RefreshConsist, RefreshOrder } from './link_refresh';

export interface LinkEdge {
  from: number;
  to: number;
  capacity: number;
  /** Usage recorded since last recalc. */
  usage: number;
  /**
   * D2 (spec 66 §2): capacity-weighted sum of travel times, in ticks.
   * `travelTime()` is `travelTimeSum / capacity` — the average per *unit of
   * capacity*, not per update, which is why every update path scales by
   * capacity. 0 means nothing has ever measured this edge.
   */
  travelTimeSum: number;
  /** Has an unrestricted update ever touched this edge (linkgraph.h:44-45)? */
  unrestricted: boolean;
  /** Has a restricted one? A link both kinds touched carries both flags. */
  restricted: boolean;
}

/** D2: an edge's average travel time in ticks (`TravelTime()`, linkgraph.h:60). */
export function edgeTravelTime(e: LinkEdge): number {
  return e.capacity > 0 ? Math.trunc(e.travelTimeSum / e.capacity) : 0;
}

/**
 * `LinkGraph::BaseEdge::Update` (linkgraph.cpp:217-244) — D2, spec 66 §2.
 *
 * The two zero-guards are not symmetric and both matter. A `travelTimeSum` of 0
 * means nothing has ever measured this edge, so the new time applies to the
 * *whole* resulting capacity; a `time` of 0 means this update carries no
 * measurement, so the existing average is extended over the added capacity.
 */
export function updateEdge(
  e: LinkEdge, capacity: number, usage: number, time: number,
  mode: { increase: boolean; restricted: boolean },
): void {
  if (mode.increase) {
    if (e.travelTimeSum === 0) {
      e.travelTimeSum = (e.capacity + capacity) * time;
    } else if (time === 0) {
      e.travelTimeSum += Math.trunc(e.travelTimeSum / e.capacity) * capacity;
    } else {
      e.travelTimeSum += time * capacity;
    }
    e.capacity += capacity;
    e.usage += usage;
  } else {
    if (e.travelTimeSum === 0) {
      e.capacity = Math.max(e.capacity, capacity);
      e.travelTimeSum = time * e.capacity;
    } else if (capacity > e.capacity) {
      e.travelTimeSum = Math.trunc(e.travelTimeSum / e.capacity) * capacity;
      e.capacity = capacity;
    }
    e.usage = Math.max(e.usage, usage);
  }
  if (mode.restricted) e.restricted = true;
  else e.unrestricted = true;
}

/**
 * Re-exported under the pre-S1 name so existing callers keep working; the
 * values are upstream's `DistributionType` (linkgraph_type.h:21-30).
 */
export { DistributionType as DistributionMode } from './cargodist';

export class LinkGraph {
  /** cargo → edges keyed "from:to". */
  private graphs = new Map<string, Map<string, LinkEdge>>();
  /** cargo → per-station planned outflows: station → (dest → share ‰). */
  flows = new Map<string, Map<number, Map<number, number>>>();

  /** Distribution type; `Manual` (the default) runs no calculation at all. */
  mode: DistributionType = DistributionType.Manual;
  /** Per-cargo override of `mode`, as upstream's per-cargo-class setting is. */
  perCargoMode = new Map<string, DistributionType>();
  settings: LinkGraphSettings = defaultSettings();
  /** Map extent, for the demand calculator's `base_distance`. */
  mapMaxX = 255;
  mapMaxY = 255;
  /**
   * D2 (spec 66): predict links from vehicle orders as well as recording them
   * from deliveries. Off by default — a predicted edge changes the flow
   * solution, so every existing game and determinism fixture stays as it was.
   */
  refreshEnabled = false;

  constructor(private stations: StationManager, private map: GameMap) {}

  /**
   * Record a delivery: a vehicle moved cargo from A to B. This is the
   * `Increase` path (spec 66 §2) — real capacity, real usage, and a measured
   * travel time when the caller has one.
   */
  recordLink(cargo: string, from: number, to: number, capacity: number, time = 0): void {
    // The measurement is part of D2's opt-in: a non-zero travel time changes
    // which path the MCF picks for time-routed cargo, so a game that has not
    // enabled the refresher keeps the pre-D2 `distance × DAY_TICKS` fallback
    // and its flow solution byte for byte.
    const measured = this.refreshEnabled ? time : 0;
    this.applyEdge(cargo, from, to, capacity, capacity, measured, { increase: true, restricted: false });
  }

  /**
   * D2 (spec 66): a link the refresher *predicted* from a vehicle's orders,
   * before anything has moved over it. Usage is 0 — that is the whole
   * distinction from `recordLink` — and the update is `Refresh`, so repeated
   * predictions of the same route are idempotent rather than cumulative.
   */
  refreshLink(link: PredictedLink): void {
    this.applyEdge(link.cargo, link.from, link.to, link.capacity, 0, link.time, link.mode);
  }

  private applyEdge(
    cargo: string, from: number, to: number, capacity: number, usage: number,
    time: number, mode: { increase: boolean; restricted: boolean },
  ): void {
    if (capacity <= 0) return;
    let g = this.graphs.get(cargo);
    if (!g) this.graphs.set(cargo, (g = new Map()));
    const key = `${from}:${to}`;
    let edge = g.get(key);
    if (!edge) {
      // AddEdge (linkgraph.cpp:160-179): travel_time_sum = time * capacity.
      edge = {
        from, to, capacity, usage, travelTimeSum: time * capacity,
        unrestricted: !mode.restricted, restricted: mode.restricted,
      };
      g.set(key, edge);
      return;
    }
    updateEdge(edge, capacity, usage, time, mode);
  }

  /**
   * D2: run the link refresher over one vehicle's orders, folding every
   * predicted link into the graph. Pure in the vehicle's state — no RNG, no
   * clock — so the recalc stays a function of recorded state (spec 55 §5).
   */
  refreshVehicle(
    orders: readonly RefreshOrder[], consist: RefreshConsist, startOrder = 0,
  ): void {
    refreshLinks(orders, consist, {
      distance: (a, b) => {
        const sa = this.stations.stations.get(a);
        const sb = this.stations.stations.get(b);
        return sa && sb ? this.stations.distance(sa, sb) : null;
      },
      emit: (link) => this.refreshLink(link),
    }, startOrder);
  }

  edgesFor(cargo: string): LinkEdge[] {
    return [...(this.graphs.get(cargo)?.values() ?? [])];
  }

  /** The distribution type in force for a cargo. */
  typeFor(cargo: string): DistributionType {
    return this.perCargoMode.get(cargo) ?? this.mode;
  }

  /**
   * D2 (spec 66 §6): predict links for every train with orders, before the
   * recalc reads the edge map.
   *
   * Upstream runs the refresher when a vehicle *leaves* a station; running it
   * once per recalc as well is idempotent (every predicted update is `Refresh`,
   * which is max-based) and makes a save loaded mid-route converge without
   * waiting for a departure.
   *
   * Off unless `refreshEnabled`, so an existing game's edge map — and therefore
   * every determinism fixture — is unchanged.
   */
  refreshFleet(fleet: Iterable<{
    orders: readonly RefreshOrder[]; consist: RefreshConsist; currentOrder?: number;
  }>): void {
    if (!this.refreshEnabled) return;
    for (const v of fleet) {
      if (v.orders.length === 0) continue;
      this.refreshVehicle(v.orders, v.consist, v.currentOrder ?? 0);
    }
  }

  /**
   * Recalculate the flows (S1, spec 55).
   *
   * For each cargo with a non-manual distribution type: project the recorded
   * edges into a job, run upstream's demand calculator and MCF solver, then
   * read the per-node shares back out. Node order is ascending station id, so
   * the whole pass is deterministic.
   */
  recalc(): void {
    this.flows.clear();
    for (const [cargo, g] of this.graphs) {
      const type = this.typeFor(cargo);
      if (type === DistributionType.Manual) continue;

      // Nodes: every station mentioned by an edge, in ascending id order.
      const ids = new Set<number>();
      for (const e of g.values()) { ids.add(e.from); ids.add(e.to); }
      const order = [...ids].sort((a, b) => a - b).filter((id) => this.stations.stations.has(id));
      if (order.length < 2) continue;
      const index = new Map<number, number>();
      order.forEach((id, i) => index.set(id, i));

      const nodes: JobNode[] = order.map((id) => {
        const st = this.stations.stations.get(id)!;
        const ge = st.goods.get(cargo);
        return {
          station: id,
          x: this.map.tileX(st.signTile),
          y: this.map.tileY(st.signTile),
          // Supply is what is waiting to leave; demand is the station's rating
          // for the cargo, which is our stand-in for its acceptance weight.
          supply: ge?.waiting ?? 0,
          demand: ge ? Math.max(1, ge.rating) : 0,
          undeliveredSupply: 0,
          demandTo: [],
          satisfiedTo: [],
        };
      });

      const spec = CARGO_SPECS[cargo];
      const job = makeJob(nodes, cargo, type, {
        // D6 (spec 70 §2): the real class test (mcf.cpp:288-290). S1 used
        // `!freight`, which disagrees on **goods** — freight *and* Express, so
        // upstream routes it by time and we routed it by distance. Gated on the
        // same opt-in as D2, since it changes the flow solution.
        express: this.refreshEnabled
          ? isExpressCargo(cargo)
          : (spec ? !spec.freight : false),
        settings: this.settings,
        mapMaxX: this.mapMaxX,
        mapMaxY: this.mapMaxY,
      });
      for (const e of g.values()) {
        const from = index.get(e.from);
        const to = index.get(e.to);
        if (from === undefined || to === undefined) continue;
        job.edges[from]![to]!.capacity = e.capacity;
        // D2 (spec 66 §6): the measured average feeds the MCF's time metric.
        // An edge nothing has measured keeps travelTime 0, and spec 55 §4's
        // Dijkstra falls back to `distance × DAY_TICKS` for it.
        job.edges[from]![to]!.travelTime = edgeTravelTime(e);
      }

      runJob(job);

      // Read the solved flows back as per-station destination shares.
      const flow = new Map<number, Map<number, number>>();
      for (let i = 0; i < order.length; i++) {
        const shares = flowShares(job, i);
        if (shares.size === 0) continue;
        const byStation = new Map<number, number>();
        for (const [nodeIdx, share] of shares) byStation.set(order[nodeIdx]!, share);
        flow.set(order[i]!, byStation);
      }
      this.flows.set(cargo, flow);

      // Decay usage between recalcs.
      for (const e of g.values()) e.usage = Math.trunc(e.usage / 2);
    }
  }

  /** Pick destination station for cargo loaded at `from` (per flows). */
  pickDestination(cargo: string, from: number, rand: number): number | null {
    const shares = this.flows.get(cargo)?.get(from);
    if (!shares || shares.size === 0) return null;
    const roll = rand % 1000;
    let acc = 0;
    for (const [dest, share] of shares) {
      acc += share;
      if (roll < acc) return dest;
    }
    return [...shares.keys()][0] ?? null;
  }

  private reverseCap(g: Map<string, LinkEdge>, e: LinkEdge): number {
    return g.get(`${e.to}:${e.from}`)?.capacity ?? 0;
  }

  stationExists(id: number): boolean {
    return this.stations.stations.has(id);
  }
}

// --- Fleet management -----------------------------------------------------

export interface SharedOrderGroup {
  id: number;
  /** Serialized order list (station ids). */
  stops: number[];
  members: number[]; // train/vehicle ids
}

export class FleetManager {
  groups = new Map<number, SharedOrderGroup>();
  private nextGroupId = 1;

  createGroup(stops: number[]): SharedOrderGroup {
    const g = { id: this.nextGroupId++, stops: [...stops], members: [] };
    this.groups.set(g.id, g);
    return g;
  }

  addMember(groupId: number, vehicleId: number): boolean {
    const g = this.groups.get(groupId);
    if (!g) return false;
    if (!g.members.includes(vehicleId)) g.members.push(vehicleId);
    return true;
  }

  /** Update stops for a group — all members inherit on their next order fetch. */
  updateStops(groupId: number, stops: number[]): boolean {
    const g = this.groups.get(groupId);
    if (!g) return false;
    g.stops = [...stops];
    return true;
  }
}
