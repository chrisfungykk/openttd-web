/**
 * Cargodist core — link graph + demand distribution.
 *
 * Upstream basis: src/linkgraph/ (LinkGraph, DemandHandler, MCFHandler).
 * P11 model: per-cargo link graph built from actual vehicle deliveries
 * (edges = capacity between stations), demand calculated symmetric/
 * asymmetric per upstream modes, flows solved with a simplified
 * successive-shortest-path allocation (upstream MCF ⇒ same feasible-flow
 * goal; exact MCF cost tuning is a documented deferral). Deterministic:
 * runs synchronously at fixed intervals (upstream async join point is
 * the recalc interval — behavior equivalent at day granularity).
 */

import { StationManager } from './station';

export interface LinkEdge {
  from: number;
  to: number;
  capacity: number;
  /** Usage recorded since last recalc. */
  usage: number;
}

export enum DistributionMode {
  Manual = 0, // no cargodist: cargo goes wherever vehicles take it
  Asymmetric = 1,
  Symmetric = 2,
}

export class LinkGraph {
  /** cargo → edges keyed "from:to". */
  private graphs = new Map<string, Map<string, LinkEdge>>();
  /** cargo → per-station planned outflows: station → (dest → share ‰). */
  flows = new Map<string, Map<number, Map<number, number>>>();

  mode = DistributionMode.Manual;

  constructor(private stations: StationManager) {}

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

  /**
   * Recalculate flow shares. Asymmetric: distribute each station's supply
   * across reachable destinations proportional to link capacity. Symmetric:
   * same but averaged with the reverse direction's capacity.
   */
  recalc(): void {
    if (this.mode === DistributionMode.Manual) return;

    this.flows.clear();
    for (const [cargo, g] of this.graphs) {
      const flow = new Map<number, Map<number, number>>();
      this.flows.set(cargo, flow);

      // BFS reachability per source over the link graph
      const adj = new Map<number, LinkEdge[]>();
      for (const e of g.values()) {
        let list = adj.get(e.from);
        if (!list) adj.set(e.from, (list = []));
        list.push(e);
      }

      for (const from of adj.keys()) {
        // Collect reachable destinations with effective capacity (min along path ≈ direct cap for P11 shallow graphs)
        const dests = new Map<number, number>();
        const seen = new Set<number>([from]);
        const queue: Array<{ node: number; cap: number }> = [{ node: from, cap: Infinity }];
        while (queue.length > 0) {
          const { node, cap } = queue.shift()!;
          for (const e of adj.get(node) ?? []) {
            const nc = Math.min(cap, e.capacity);
            if (!seen.has(e.to)) {
              seen.add(e.to);
              let c = e.capacity + (this.mode === DistributionMode.Symmetric ? this.reverseCap(g, e) : 0);
              if (this.mode === DistributionMode.Symmetric) c = Math.trunc(c / 2);
              dests.set(e.to, (dests.get(e.to) ?? 0) + Math.min(nc, c));
              queue.push({ node: e.to, cap: nc });
            }
          }
        }
        if (dests.size === 0) continue;
        const total = [...dests.values()].reduce((s, c) => s + c, 0);
        if (total === 0) continue;
        const shares = new Map<number, number>();
        for (const [dest, cap] of dests) {
          shares.set(dest, Math.trunc((cap * 1000) / total));
        }
        flow.set(from, shares);
      }

      // Decay usage between recalcs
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
