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
import { CARGO_SPECS } from './data/cargo';

export interface LinkEdge {
  from: number;
  to: number;
  capacity: number;
  /** Usage recorded since last recalc. */
  usage: number;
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

  constructor(private stations: StationManager, private map: GameMap) {}

  /** Record a delivery (vehicle moved cargo from A to B with capacity). */
  recordLink(cargo: string, from: number, to: number, capacity: number): void {
    let g = this.graphs.get(cargo);
    if (!g) this.graphs.set(cargo, (g = new Map()));
    const key = `${from}:${to}`;
    const edge = g.get(key);
    if (edge) {
      edge.capacity = Math.max(edge.capacity, capacity);
      edge.usage += capacity;
    } else {
      g.set(key, { from, to, capacity, usage: capacity });
    }
  }

  edgesFor(cargo: string): LinkEdge[] {
    return [...(this.graphs.get(cargo)?.values() ?? [])];
  }

  /** The distribution type in force for a cargo. */
  typeFor(cargo: string): DistributionType {
    return this.perCargoMode.get(cargo) ?? this.mode;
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
        // Upstream routes Passengers/Mail/Express by time; our cargo table has
        // `freight`, which is the same partition for the default set (§6).
        express: spec ? !spec.freight : false,
        settings: this.settings,
        mapMaxX: this.mapMaxX,
        mapMaxY: this.mapMaxY,
      });
      for (const e of g.values()) {
        const from = index.get(e.from);
        const to = index.get(e.to);
        if (from === undefined || to === undefined) continue;
        job.edges[from]![to]!.capacity = e.capacity;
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
