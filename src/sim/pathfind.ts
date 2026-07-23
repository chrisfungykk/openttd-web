/**
 * Rail pathfinder — A* over (tile, trackdir) nodes, YAPF-style base costs.
 *
 * Upstream reference: src/pathfinder/yapf/ (cost model basis:
 * YAPF_TILE_LENGTH=100, YAPF_TILE_CORNER_LENGTH=71 — pathfinder_type.h:16-19;
 * 90° turns forbidden per _track_crosses_trackdirs semantics with
 * forbid_90_deg default true for trains... upstream default:
 * pf.forbid_90_deg def=false for rail? — world_settings: pf.forbid_90_deg
 * applies to trains+ships, def=false. We implement the flag, default false.)
 *
 * P4 scope: plain rail + depots. Signals/reservations arrive P5, stations P6.
 */

import { GameMap, TileType } from './map';
import {
  getRailType, getTrackBits, getRailTileType, isPlainRail, RailTileType,
  isCompatibleRail, RailType, getDepotDirection,
} from './rail';
import {
  DIAGDIR_DELTAS, EXITDIR_REACHES_TRACKDIRS, INVALID_TRACKDIR,
  TRACKDIR_TO_EXITDIR, Trackdir, pieceYapfCost, reverseTrackdir, trackdirToTrack,
} from './trackdir';

interface Node {
  tile: number;
  td: Trackdir;
  g: number;
  f: number;
  parent: number; // index into closed list, -1 root
}

export interface PathResult {
  found: boolean;
  /** Sequence of (tile, trackdir) from start to destination. */
  path: Array<{ tile: number; td: Trackdir }>;
  cost: number;
}

/** 90° turn check: track crosses (X↔Y, corner↔opposite corner). */
function is90DegTurn(prev: Trackdir, next: Trackdir): boolean {
  const a = trackdirToTrack(prev);
  const b = trackdirToTrack(next);
  if (a <= 1 && b <= 1) return a !== b; // X vs Y
  // corner pieces: UPPER/LOWER (2,3) cross LEFT/RIGHT (4,5)
  if (a >= 2 && b >= 2) {
    const aVert = a >= 4;
    const bVert = b >= 4;
    return aVert !== bVert;
  }
  return false;
}

export class RailPathfinder {
  constructor(
    private map: GameMap,
    private forbid90Deg = false,
    /**
     * Optional per-node path penalty (e.g. a red pre-signal cost). Added to `g`;
     * absent ⇒ the cost model is unchanged, so a map with no pre-signals is
     * byte-identical.
     */
    private signalCost?: (tile: number, td: Trackdir) => number,
  ) {}

  /** Trackdirs followable on `tile` when entering via `enterDir`, on compatible rail. */
  private followableTrackdirs(tile: number, enterDir: number, rt: RailType): Trackdir[] {
    const map = this.map;
    const type = map.getTileType(tile);

    if (type === TileType.Railway) {
      if (!isCompatibleRail(getRailType(map, tile), rt)) return [];
      if (getRailTileType(map, tile) === RailTileType.Depot) {
        // Depot enterable only through its door (exit dir reversed)
        const door = getDepotDirection(map, tile);
        if (enterDir === ((door + 2) % 4)) {
          return []; // stopping inside; handled as destination
        }
        return [];
      }
      if (!isPlainRail(map, tile)) return [];
      const bits = getTrackBits(map, tile);
      const out: Trackdir[] = [];
      for (const td of EXITDIR_REACHES_TRACKDIRS[enterDir]!) {
        if (bits & (1 << trackdirToTrack(td))) out.push(td);
      }
      return out;
    }

    if (type === TileType.Station) {
      // Rail station platform: straight track along its axis (m5 bit 0),
      // compatible railtype in m8 (station_map.h:743-748).
      if (!isCompatibleRail((map.m8[tile]! & 0x3f) as RailType, rt)) return [];
      const axis = map.m5[tile]! & 1;
      // axis 0 = X track, axis 1 = Y track; passable only along the axis
      const wanted = axis === 0 ? [0, 8] : [1, 9];
      const out: Trackdir[] = [];
      for (const td of EXITDIR_REACHES_TRACKDIRS[enterDir]!) {
        if (wanted.includes(td)) out.push(td);
      }
      return out;
    }
    return [];
  }

  /**
   * A* from (startTile, startTd) to a destination predicate.
   * destTest returns true when a node is the goal (e.g. specific depot tile).
   */
  find(
    startTile: number,
    startTd: Trackdir,
    destTest: (tile: number, td: Trackdir) => boolean,
    estimate: (tile: number) => number,
    rt: RailType,
    maxNodes = 10000,
  ): PathResult {
    const closed: Node[] = [];
    const seen = new Map<number, number>(); // (tile<<4|td) → best g
    // Simple binary heap
    const open: Node[] = [];
    const push = (n: Node): void => {
      open.push(n);
      let i = open.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (open[p]!.f <= open[i]!.f) break;
        const tmp = open[p]!;
        open[p] = open[i]!;
        open[i] = tmp;
        i = p;
      }
    };
    const pop = (): Node | undefined => {
      if (open.length === 0) return undefined;
      const top = open[0]!;
      const last = open.pop()!;
      if (open.length > 0) {
        open[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < open.length && open[l]!.f < open[m]!.f) m = l;
          if (r < open.length && open[r]!.f < open[m]!.f) m = r;
          if (m === i) break;
          const tmp = open[m]!;
          open[m] = open[i]!;
          open[i] = tmp;
          i = m; // continue sifting down from the swapped position
        }
      }
      return top;
    };

    push({ tile: startTile, td: startTd, g: 0, f: estimate(startTile), parent: -1 });
    let expanded = 0;

    while (expanded < maxNodes) {
      const cur = pop();
      if (!cur) break;
      expanded++;

      const key = (cur.tile << 4) | cur.td;
      const best = seen.get(key);
      if (best !== undefined && best < cur.g) continue;
      seen.set(key, cur.g);

      const closedIdx = closed.length;
      closed.push(cur);

      if (destTest(cur.tile, cur.td)) {
        // Reconstruct
        const path: Array<{ tile: number; td: Trackdir }> = [];
        let idx = closedIdx;
        while (idx >= 0) {
          const n = closed[idx]!;
          path.push({ tile: n.tile, td: n.td });
          idx = n.parent;
        }
        path.reverse();
        return { found: true, path, cost: cur.g };
      }

      // Expand: follow exit dir to next tile
      const exitDir = TRACKDIR_TO_EXITDIR[cur.td]!;
      const [dx, dy] = DIAGDIR_DELTAS[exitDir]!;
      const nx = this.map.tileX(cur.tile) + dx;
      const ny = this.map.tileY(cur.tile) + dy;
      if (!this.map.isValidXY(nx, ny)) continue;
      const nextTile = this.map.tileXY(nx, ny);

      for (const ntd of this.followableTrackdirs(nextTile, exitDir, rt)) {
        if (this.forbid90Deg && is90DegTurn(cur.td, ntd)) continue;
        const g = cur.g + pieceYapfCost(ntd) + (this.signalCost ? this.signalCost(nextTile, ntd) : 0);
        const nkey = (nextTile << 4) | ntd;
        const prevG = seen.get(nkey);
        if (prevG !== undefined && prevG <= g) continue;
        push({ tile: nextTile, td: ntd, g, f: g + estimate(nextTile), parent: closedIdx });
      }

      // Also allow depot destination check when next tile is a depot with door facing us
      const dt = this.map.getTileType(nextTile);
      if (dt === TileType.Railway && getRailTileType(this.map, nextTile) === RailTileType.Depot) {
        const door = getDepotDirection(this.map, nextTile);
        if (door === ((exitDir + 2) % 4) && isCompatibleRail(getRailType(this.map, nextTile), rt)) {
          // Entering the depot: node with special "in-depot" trackdir = door diag td
          const depotTd = door === 0 ? 0 : door === 1 ? 1 : door === 2 ? 8 : 9;
          if (destTest(nextTile, depotTd)) {
            const path: Array<{ tile: number; td: Trackdir }> = [];
            let idx = closedIdx;
            while (idx >= 0) {
              const n = closed[idx]!;
              path.push({ tile: n.tile, td: n.td });
              idx = n.parent;
            }
            path.reverse();
            path.push({ tile: nextTile, td: depotTd });
            return { found: true, path, cost: cur.g + 100 };
          }
        }
      }
    }

    return { found: false, path: [], cost: 0 };
  }

  /** Manhattan-distance estimate in YAPF units. */
  makeEstimateTo(destTile: number): (tile: number) => number {
    const dx0 = this.map.tileX(destTile);
    const dy0 = this.map.tileY(destTile);
    return (tile: number): number => {
      const dx = Math.abs(this.map.tileX(tile) - dx0);
      const dy = Math.abs(this.map.tileY(tile) - dy0);
      // YAPF estimate: min diag part costs 71 per unit? use consistent lower bound
      const diag = Math.min(dx, dy);
      const straight = Math.max(dx, dy) - diag;
      return diag * 142 + straight * 100;
    };
  }
}

export { INVALID_TRACKDIR, reverseTrackdir };
