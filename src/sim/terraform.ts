/**
 * Terraforming — CmdTerraformLand / CmdLevelLand port.
 *
 * Upstream: ref/openttd @ 15.3, src/terraform_cmd.cpp (entire file).
 * Spec: docs/spec/03-terraform.md
 *
 * P2 scope: clear/water/tree/void tiles. Bridge/tunnel/object checks arrive
 * with their subsystems (P3+). Company terraform limits arrive in P6.
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { clearTileClearCost, ClearGround, makeClear } from './clear';

export interface TerraformResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
  /** Staged height changes (applied when execute=true). */
  changed: Map<number, number>;
}

/** DiagDirection order NE,SE,SW,NW with TileIndexDiffC per upstream tables. */
const DIAGDIR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], // NE
  [0, 1], // SE
  [1, 0], // SW
  [0, -1], // NW
];

export class Terraformer {
  constructor(
    private map: GameMap,
    private prices: Prices,
    /** construction.map_height_limit; 0 = auto → use MIN_MAP_HEIGHT_LIMIT default 15 until P13 GUI. */
    private maxHeightLimit = 15,
    private freeformEdges = true,
  ) {}

  private getStagedHeight(staged: Map<number, number>, t: number): number {
    return staged.get(t) ?? this.map.tileHeight(t);
  }

  /**
   * TerraformTileHeight (terraform_cmd.cpp:99-159): stage a corner to
   * `height`, recursing into neighbors that would exceed 1 level diff.
   */
  private terraformTileHeight(
    staged: Map<number, number>,
    dirty: Set<number>,
    t: number,
    height: number,
  ): { ok: boolean; cost: number; error?: string } {
    if (height < 0) return { ok: false, cost: 0, error: 'already at sea level' };
    if (height > this.maxHeightLimit) return { ok: false, cost: 0, error: 'too high' };
    if (height === this.getStagedHeight(staged, t)) return { ok: false, cost: 0, error: 'no-op' };

    const x = this.map.tileX(t);
    const y = this.map.tileY(t);
    if (
      !this.freeformEdges &&
      (x <= 1 || y <= 1 || x >= this.map.sizeX - 2 || y >= this.map.sizeY - 2)
    ) {
      return { ok: false, cost: 0, error: 'too close to edge of map' };
    }

    // Dirty: this tile + NW/N/W incident neighbors (terraform_cmd.cpp:82-89)
    if (y >= 1) dirty.add(this.map.tileXY(x, y - 1));
    if (y >= 1 && x >= 1) dirty.add(this.map.tileXY(x - 1, y - 1));
    if (x >= 1) dirty.add(this.map.tileXY(x - 1, y));
    dirty.add(t);

    staged.set(t, height);

    let totalCost = this.prices.get('terraform');

    // Recurse to neighboured corners (terraform_cmd.cpp:138-156)
    for (const [dx, dy] of DIAGDIR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!this.map.isValidXY(nx, ny)) continue;
      const nt = this.map.tileXY(nx, ny);

      const r = this.getStagedHeight(staged, nt);
      let heightDiff = height - r;
      if (Math.abs(heightDiff) > 1) {
        heightDiff += heightDiff < 0 ? 1 : -1;
        const res = this.terraformTileHeight(staged, dirty, nt, r + heightDiff);
        if (!res.ok) return res;
        totalCost += res.cost;
      }
    }

    return { ok: true, cost: totalCost };
  }

  /**
   * CmdTerraformLand (terraform_cmd.cpp:169-303).
   * @param slope corner bits to move; @param up raise (true) or lower.
   */
  terraform(tile: number, slope: Slope, up: boolean, execute: boolean): TerraformResult {
    const direction = up ? 1 : -1;
    const staged = new Map<number, number>();
    const dirty = new Set<number>();
    let totalCost = 0;

    const x = this.map.tileX(tile);
    const y = this.map.tileY(tile);

    // Corner→tile: W=(+1,0), S=(+1,+1), E=(0,+1), N=(0,0) — lines 176-202
    const corners: Array<[number, number, number]> = [];
    if (slope & Slope.W) corners.push([x + 1, y, 0]);
    if (slope & Slope.S) corners.push([x + 1, y + 1, 0]);
    if (slope & Slope.E) corners.push([x, y + 1, 0]);
    if (slope & Slope.N) corners.push([x, y, 0]);

    for (const [cx, cy] of corners) {
      if (!this.map.isValidXY(cx, cy)) continue;
      const t = this.map.tileXY(cx, cy);
      const res = this.terraformTileHeight(staged, dirty, t, this.getStagedHeight(staged, t) + direction);
      if (!res.ok) return { ok: false, cost: 0, error: res.error, changed: staged };
      totalCost += res.cost;
    }

    // Per-dirty-tile validation + clear cost (lines 207-276)
    for (const t of dirty) {
      if (this.map.getTileType(t) === TileType.Void) continue;

      const tx = this.map.tileX(t);
      const ty = this.map.tileY(t);
      const hN = this.getStagedHeight(staged, t);
      const hW = this.map.isValidXY(tx + 1, ty) ? this.getStagedHeight(staged, this.map.tileXY(tx + 1, ty)) : hN;
      const hS = this.map.isValidXY(tx + 1, ty + 1) ? this.getStagedHeight(staged, this.map.tileXY(tx + 1, ty + 1)) : hN;
      const hE = this.map.isValidXY(tx, ty + 1) ? this.getStagedHeight(staged, this.map.tileXY(tx, ty + 1)) : hN;

      const type = this.map.getTileType(t);
      // Terraforming a water/tree/clear tile forces a landscape clear.
      // Water: clearing sea costs PR_CLEAR_WATER (landscape.cpp:679-713).
      if (type === TileType.Water) {
        totalCost += this.prices.get('clearWater');
      } else if (type === TileType.Trees) {
        totalCost += this.prices.get('clearTrees');
      } else if (type === TileType.Clear) {
        totalCost += clearTileClearCost(this.map, t, this.prices);
      } else {
        return { ok: false, cost: 0, error: 'tile occupied', changed: staged };
      }
      void hW; void hS; void hE; // slope revalidation used from P3 (bridges/tunnels)
    }

    if (execute) {
      for (const [t, h] of staged) {
        this.map.setTileHeight(t, h);
      }
      // Terraformed tiles become bare clear land (upstream DoClearSquare via
      // terraform procs); water tiles above sea revert to clear too.
      for (const t of dirty) {
        const type = this.map.getTileType(t);
        if (type === TileType.Water || type === TileType.Trees) {
          makeClear(this.map, t, ClearGround.Grass, 0);
        } else if (type === TileType.Clear) {
          makeClear(this.map, t, ClearGround.Grass, 0);
        }
      }
      // Re-flood: clear tiles fully at sea level become water again
      for (const t of dirty) {
        if (this.map.getTileType(t) !== TileType.Clear) continue;
        const { slope: sl, minH } = this.map.tileSlope(t);
        if (minH === 0 && sl === Slope.Flat) {
          this.map.setTileType(t, TileType.Water);
          this.map.m5[t] = 0;
        }
      }
    }

    return { ok: true, cost: totalCost, changed: staged };
  }

  /**
   * CmdLevelLand (terraform_cmd.cpp:315-387) over a rectangle.
   * mode: 0=level to start-tile height, 1=raise target, -1=lower target.
   */
  levelLand(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    mode: 0 | 1 | -1,
    execute: boolean,
  ): TerraformResult {
    const startT = this.map.tileXY(x0, y0);
    const oldh = this.map.tileHeight(startT);
    const h = oldh + mode;
    if (h < 0 || h > this.maxHeightLimit) {
      return { ok: false, cost: 0, error: oldh === 0 ? 'already at sea level' : 'too high', changed: new Map() };
    }

    let cost = 0;
    let hadSuccess = false;
    const allChanged = new Map<number, number>();

    const xMin = Math.min(x0, x1);
    const xMax = Math.max(x0, x1);
    const yMin = Math.min(y0, y1);
    const yMax = Math.max(y0, y1);

    for (let ty = yMin; ty <= yMax; ty++) {
      for (let tx = xMin; tx <= xMax; tx++) {
        const t = this.map.tileXY(tx, ty);
        let curh = this.map.tileHeight(t);
        while (curh !== h) {
          const res = this.terraform(t, Slope.N, curh <= h, execute);
          if (!res.ok) break;
          cost += res.cost;
          for (const [ct, ch] of res.changed) allChanged.set(ct, ch);
          curh += curh > h ? -1 : 1;
          hadSuccess = true;
        }
      }
    }

    return hadSuccess
      ? { ok: true, cost, changed: allChanged }
      : { ok: false, cost: 0, error: 'already levelled', changed: allChanged };
  }
}
