/**
 * Clear-land tile encoding + clear cost.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/clear_map.h (ground encoding: m5 bits — GetClearGround GB(m5,2,3),
 *   density GB(m5,0,2), counter GB(m5,5,3))
 *   src/clear_cmd.cpp:26-51 (ClearTile_Clear cost)
 * Spec: docs/spec/03-terraform.md
 */

import { GameMap, TileType } from './map';
import { Prices } from './prices';

/** Upstream ClearGround (clear_map.h). */
export enum ClearGround {
  Grass = 0,
  Rough = 1,
  Rocks = 2,
  Fields = 3,
  Snow = 4,
  Desert = 5,
}

export function getClearGround(map: GameMap, t: number): ClearGround {
  return ((map.m5[t]! >> 2) & 0x7) as ClearGround;
}

export function getClearDensity(map: GameMap, t: number): number {
  return map.m5[t]! & 0x3;
}

/** MakeClear (clear_map.h) — m5 = counter 0, ground, density. */
export function makeClear(map: GameMap, t: number, ground: ClearGround, density: number): void {
  map.setTileType(t, TileType.Clear);
  map.m1[t] = 0;
  map.m2[t] = 0;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = (ground << 2) | density;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/** Snow is modeled as ClearGround.Snow directly in P2 (arctic pass in P8). */
export function isSnowTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Clear && getClearGround(map, t) === ClearGround.Snow;
}

const CLEAR_PRICE_TABLE: Record<ClearGround, 'clearGrass' | 'clearRough' | 'clearRocks' | 'clearFields'> = {
  [ClearGround.Grass]: 'clearGrass',
  [ClearGround.Rough]: 'clearRough',
  [ClearGround.Rocks]: 'clearRocks',
  [ClearGround.Fields]: 'clearFields',
  [ClearGround.Snow]: 'clearRough',
  [ClearGround.Desert]: 'clearRough',
};

/**
 * Cost of clearing a clear-land tile — clear_cmd.cpp:26-51.
 * Full-density-0 grass is free; snow adds |rough - grass|.
 */
export function clearTileClearCost(map: GameMap, t: number, prices: Prices): number {
  const ground = getClearGround(map, t);
  const density = getClearDensity(map, t);
  let cost = 0;
  if (isSnowTile(map, t)) {
    cost += prices.get(CLEAR_PRICE_TABLE[ground]);
    cost += Math.abs(prices.get('clearRough') - prices.get('clearGrass'));
  } else if (ground !== ClearGround.Grass || density !== 0) {
    cost += prices.get(CLEAR_PRICE_TABLE[ground]);
  }
  return cost;
}
