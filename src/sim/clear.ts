/**
 * Clear-land tile encoding + clear cost.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/clear_map.h (ground encoding: m5 bits — GetClearGround GB(m5,2,3),
 *   density GB(m5,0,2), counter GB(m5,5,3); snow overlay bit m3 bit 4)
 *   src/clear_cmd.cpp:26-51 (ClearTile_Clear cost)
 * Spec: docs/spec/03-terraform.md, docs/spec/45-climate.md §4
 */

import { GameMap, TileType } from './map';
import { Prices } from './prices';

/**
 * Upstream ClearGround (clear_map.h:19-26). Note `Snow` is never stored in m5
 * — upstream documents it "Not stored in map"; snow is the m3 bit-4 overlay
 * (see `isSnowTile`). The value survives for sprite/price lookups.
 */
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

/** SetClearDensity — clear_map.h:98-102. */
export function setClearDensity(map: GameMap, t: number, d: number): void {
  map.m5[t] = (map.m5[t]! & ~0x3) | (d & 0x3);
}

/** AddClearDensity — clear_map.h:87-91 (raw m5 += d, as upstream). */
export function addClearDensity(map: GameMap, t: number, d: number): void {
  map.m5[t] = (map.m5[t]! + d) & 0xff;
}

/** GetClearCounter — clear_map.h:104-108, m5 bits 5..7. */
export function getClearCounter(map: GameMap, t: number): number {
  return (map.m5[t]! >> 5) & 0x7;
}

/** AddClearCounter — clear_map.h:110-114. */
export function addClearCounter(map: GameMap, t: number, c: number): void {
  map.m5[t] = (map.m5[t]! + (c << 5)) & 0xff;
}

/** SetClearCounter — clear_map.h:116-120. */
export function setClearCounter(map: GameMap, t: number, c: number): void {
  map.m5[t] = (map.m5[t]! & ~0xe0) | ((c & 0x7) << 5);
}

/**
 * SetClearGroundDensity — clear_map.h:122-126.
 * `m5 = 0 << 5 | type << 2 | density` — note this zeroes the counter.
 */
export function setClearGroundDensity(
  map: GameMap,
  t: number,
  ground: ClearGround,
  density: number,
): void {
  map.m5[t] = ((ground & 0x7) << 2) | (density & 0x3);
}

/** GetFieldType — clear_map.h:128-132, m3 bits 0..3. */
export function getFieldType(map: GameMap, t: number): number {
  return map.m3[t]! & 0xf;
}

/** SetFieldType — clear_map.h:134-138. */
export function setFieldType(map: GameMap, t: number, f: number): void {
  map.m3[t] = (map.m3[t]! & ~0xf) | (f & 0xf);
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

/**
 * IsSnowTile — clear_map.h:28-32. Snow is an overlay bit (m3 bit 4), not a
 * ground type: the tile keeps its grass/rough/rocks ground underneath and can
 * shed the snow again when the snow line moves.
 */
export function isSnowTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Clear && (map.m3[t]! & 0x10) !== 0;
}

/**
 * MakeSnow — clear_map.h:290-299. Density starts at 0 so `TileLoopClearAlps`
 * can ramp it up. Fields don't survive snow: they revert to grass.
 */
export function makeSnow(map: GameMap, t: number, density = 0): void {
  map.m3[t] = map.m3[t]! | 0x10;
  if (getClearGround(map, t) === ClearGround.Fields) {
    setClearGroundDensity(map, t, ClearGround.Grass, density);
  } else {
    setClearDensity(map, t, density);
  }
}

/** ClearSnow — clear_map.h:301-306. */
export function clearSnow(map: GameMap, t: number): void {
  map.m3[t] = map.m3[t]! & ~0x10;
  setClearDensity(map, t, 3);
}

/**
 * K1: fences on farmland (ClearGround.Fields only) — GetFence/SetFence
 * (clear_map.h:195-238). Each of the 4 borders packs a 3-bit fence type into
 * an existing byte: SE -> m4[2:5), SW -> m4[5:8), NE -> m3[5:8),
 * NW -> m6[2:5). 0 = no fence. This doesn't collide with getFieldType/
 * setFieldType (m3[0:4)) or the snow overlay (m3 bit 4), since NE's 3 bits
 * start at m3 bit 5.
 */
export enum FenceSide {
  NE = 0,
  SE = 1,
  SW = 2,
  NW = 3,
}

/** GetFence — clear_map.h:203-212. Only meaningful on a Fields tile. */
export function getFence(map: GameMap, t: number, side: FenceSide): number {
  switch (side) {
    case FenceSide.SE: return (map.m4[t]! >> 2) & 0x7;
    case FenceSide.SW: return (map.m4[t]! >> 5) & 0x7;
    case FenceSide.NE: return (map.m3[t]! >> 5) & 0x7;
    case FenceSide.NW: return (map.m6[t]! >> 2) & 0x7;
    default: return 0;
  }
}

/** SetFence — clear_map.h:220-229. */
export function setFence(map: GameMap, t: number, side: FenceSide, h: number): void {
  switch (side) {
    case FenceSide.SE: map.m4[t] = (map.m4[t]! & ~(0x7 << 2)) | ((h & 0x7) << 2); break;
    case FenceSide.SW: map.m4[t] = (map.m4[t]! & ~(0x7 << 5)) | ((h & 0x7) << 5); break;
    case FenceSide.NE: map.m3[t] = (map.m3[t]! & ~(0x7 << 5)) | ((h & 0x7) << 5); break;
    case FenceSide.NW: map.m6[t] = (map.m6[t]! & ~(0x7 << 2)) | ((h & 0x7) << 2); break;
    default: break;
  }
}

/**
 * DiagDirection tile deltas, indexed NE/SE/SW/NW. Duplicated (rather than
 * imported from trackdir.ts) to avoid a clear.ts -> trackdir.ts -> rail.ts ->
 * clear.ts import cycle (rail.ts already imports ClearGround/makeClear from
 * this file).
 */
const FENCE_DIAGDIR_DELTA: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], // NE
  [0, 1], // SE
  [1, 0], // SW
  [0, -1], // NW
];

/**
 * UpdateFences — clear_cmd.cpp:170-184. Its only call site upstream is inside
 * TileLoop_Clear's CLEAR_FIELDS case (clear_cmd.cpp:288) — a periodic tile-loop
 * effect, never command-driven. A border grows a fence exactly when it doesn't
 * already have one and the neighbour isn't itself a Fields tile (so adjoining
 * fields share an open border, and the map edge / any non-field tile fences
 * off). Gated by GameState.fencesEnabled at the call site (tileloop.ts).
 */
export function updateFences(map: GameMap, t: number): void {
  const x = map.tileX(t);
  const y = map.tileY(t);
  for (let side: FenceSide = FenceSide.NE; side <= FenceSide.NW; side++) {
    if (getFence(map, t, side) !== 0) continue;
    const [dx, dy] = FENCE_DIAGDIR_DELTA[side]!;
    const nx = x + dx;
    const ny = y + dy;
    if (map.isValidXY(nx, ny)) {
      const nt = map.tileXY(nx, ny);
      if (map.getTileType(nt) === TileType.Clear && getClearGround(map, nt) === ClearGround.Fields) continue;
    }
    setFence(map, t, side, 3);
  }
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
