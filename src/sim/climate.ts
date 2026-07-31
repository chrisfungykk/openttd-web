/**
 * Climate — tropic zones, snow line, and the per-climate ground transitions.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   src/landscape.cpp:978-1015   CreateDesertOrRainForest
 *   src/landscape.cpp:1521-1585  CalculateCoverageLine
 *   src/landscape.cpp:1587-1604  CalculateSnowLine / CalculateDesertLine
 *   src/landscape.cpp:596-641    GetSnowLine
 *   src/clear_cmd.cpp:188-256    TileLoopClearAlps / NeighbourIsNormal / TileLoopClearDesert
 *   src/tile_type.h:32-37        snow-line + coverage constants
 *   src/table/genland.h          _make_desert_or_rainforest_data
 * Spec: docs/spec/45-climate.md
 */

import { GameMap, TileType, TropicZone } from './map';
import {
  ClearGround,
  addClearDensity,
  clearSnow,
  getClearDensity,
  getClearGround,
  isSnowTile,
  makeSnow,
  setClearGroundDensity,
} from './clear';
import { getWaterClass, WaterClass } from './water';
import { DESERT_OR_RAINFOREST_OFFSETS } from './data/genland';
import type { LandscapeType } from './tgp';
import { MAX_TILE_HEIGHT } from './map';

/** tile_type.h:32-37. */
export const MIN_SNOWLINE_HEIGHT = 2;
export const DEF_SNOWLINE_HEIGHT = 10;
export const MAX_SNOWLINE_HEIGHT = MAX_TILE_HEIGHT - 2;
export const DEF_SNOW_COVERAGE = 40;
export const DEF_DESERT_COVERAGE = 50;

/** The 4 diagonal neighbours, DIAGDIR order NE/SE/SW/NW (direction_type.h). */
const DIAGDIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

/** AddTileIndexDiffCWrap — returns -1 (INVALID_TILE) when off-map. */
function addTileOffset(map: GameMap, t: number, dx: number, dy: number): number {
  const x = map.tileX(t) + dx;
  const y = map.tileY(t) + dy;
  if (!map.isValidXY(x, y)) return -1;
  return map.tileXY(x, y);
}

/**
 * CalculateCoverageLine — landscape.cpp:1521-1585.
 *
 * Picks the height level whose cumulative top-down tile count best matches
 * `coverage`% of the landmass. `edgeMultiplier` models tropic desert growing
 * inward from water and downward from mountains (0 for snow, 4 for desert).
 * Pure scan — consumes no RNG.
 */
export function calculateCoverageLine(
  map: GameMap,
  coverage: number,
  edgeMultiplier: number,
): number {
  const histogram = new Int32Array(MAX_TILE_HEIGHT + 1);
  const edgeHistogram = new Int32Array(MAX_TILE_HEIGHT + 1);

  for (let t = 0; t < map.size; t++) {
    const h = map.height[t]!;
    histogram[h]!++;

    if (edgeMultiplier !== 0) {
      for (const [dx, dy] of DIAGDIRS) {
        const n = addTileOffset(map, t, dx, dy);
        if (n >= 0 && map.height[n]! < h) edgeHistogram[h]!++;
      }
    }
  }

  const landTiles = map.size - histogram[0]!;
  let bestScore = landTiles;
  const goalTiles = Math.trunc((landTiles * coverage) / 100);

  let bestH = MAX_TILE_HEIGHT;
  let currentTiles = 0;
  for (let h = MAX_TILE_HEIGHT; h > 0; h--) {
    currentTiles += histogram[h]!;
    let currentScore = goalTiles - currentTiles;

    if (edgeMultiplier !== 0 && h > 1) {
      currentScore -= edgeHistogram[1]! * edgeMultiplier;
      currentScore -= edgeHistogram[h]! * edgeMultiplier;
    }

    // Always scan every level: h == 1 can still win (e.g. at 0% coverage).
    if (Math.abs(currentScore) < Math.abs(bestScore)) {
      bestScore = currentScore;
      bestH = h;
    }
  }

  return bestH;
}

/**
 * CalculateSnowLine — landscape.cpp:1587-1593. Clamped to 2 because there are
 * no snow sprites on coastal tiles.
 */
export function calculateSnowLine(map: GameMap, snowCoverage: number): number {
  return Math.max(calculateCoverageLine(map, snowCoverage, 0), MIN_SNOWLINE_HEIGHT);
}

/**
 * CalculateDesertLine — landscape.cpp:1595-1604. The coverage is inverted
 * because CalculateCoverageLine scans top-down.
 */
export function calculateDesertLine(map: GameMap, desertCoverage: number): number {
  return calculateCoverageLine(map, 100 - desertCoverage, 4);
}

/**
 * CreateDesertOrRainForest — landscape.cpp:978-1015.
 *
 * Pass 1 zones desert, pass 2 runs the tile loop 256 times (which is what
 * actually paints CLEAR_DESERT ground via `tileLoopClearDesert`), pass 3 zones
 * rainforest on tiles surrounded entirely by non-desert ground.
 *
 * @param runTileLoop one upstream `RunTileLoop()` call, invoked 256 times.
 */
export function createDesertOrRainForest(
  map: GameMap,
  desertTropicLine: number,
  runTileLoop: (tick: number) => void,
): void {
  for (let t = 0; t < map.size; t++) {
    let allowsDesert = true;
    for (const [dx, dy] of DESERT_OR_RAINFOREST_OFFSETS) {
      const n = addTileOffset(map, t, dx, dy);
      if (n < 0) continue; // INVALID_TILE always allows
      if (map.height[n]! >= desertTropicLine || map.getTileType(n) === TileType.Water) {
        allowsDesert = false;
        break;
      }
    }
    if (allowsDesert) map.setTropicZone(t, TropicZone.Desert);
  }

  // TILE_UPDATE_FREQUENCY iterations; tick 0 hits upstream's tile-0 special case.
  for (let i = 0; i < 256; i++) runTileLoop(i);

  for (let t = 0; t < map.size; t++) {
    let allowsRainforest = true;
    for (const [dx, dy] of DESERT_OR_RAINFOREST_OFFSETS) {
      const n = addTileOffset(map, t, dx, dy);
      if (n < 0) continue;
      if (map.getTileType(n) === TileType.Clear && getClearGround(map, n) === ClearGround.Desert) {
        allowsRainforest = false;
        break;
      }
    }
    if (allowsRainforest) map.setTropicZone(t, TropicZone.Rainforest);
  }
}

/**
 * TileLoopClearAlps — clear_cmd.cpp:188-216. Snow fades in/out one density
 * level per tile-loop visit as the tile's height straddles the snow line.
 */
export function tileLoopClearAlps(map: GameMap, t: number, snowLine: number): void {
  const k = map.tileSlope(t).minH - snowLine + 1; // GetTileZ

  if (!isSnowTile(map, t)) {
    // Below the snow line with no snow: nothing to do. At or above: start snow.
    if (k >= 0) makeSnow(map, t, 0);
    return;
  }

  const currentDensity = getClearDensity(map, t);
  const reqDensity = k < 0 ? 0 : Math.min(k, 3);

  if (currentDensity === reqDensity) {
    if (k >= 0) return;
    clearSnow(map, t);
  } else {
    addClearDensity(map, t, currentDensity < reqDensity ? 1 : -1);
  }
}

/**
 * NeighbourIsNormal — clear_cmd.cpp:218-231. Off-map neighbours are skipped,
 * so a tile with no valid neighbours reads as fully surrounded by desert.
 */
export function neighbourIsNormal(map: GameMap, t: number): boolean {
  for (const [dx, dy] of DIAGDIRS) {
    const n = addTileOffset(map, t, dx, dy);
    if (n < 0) continue;
    if (map.getTropicZone(n) !== TropicZone.Desert) return true;
    if (map.getTileType(n) === TileType.Water && getWaterClass(map, n) === WaterClass.Sea) {
      return true;
    }
  }
  return false;
}

/**
 * TileLoopClearDesert — clear_cmd.cpp:233-256. Density 1 at the fringe where
 * desert meets water/normal, 3 inland. The transition is deliberately hard.
 */
export function tileLoopClearDesert(map: GameMap, t: number): void {
  let current = 0;
  if (getClearGround(map, t) === ClearGround.Desert) current = getClearDensity(map, t);

  let expected = 0;
  if (map.getTropicZone(t) === TropicZone.Desert) {
    expected = neighbourIsNormal(map, t) ? 1 : 3;
  }

  if (current === expected) return;

  if (expected === 0) {
    setClearGroundDensity(map, t, ClearGround.Grass, 3);
  } else {
    setClearGroundDensity(map, t, ClearGround.Desert, expected);
  }
}

/** Whether a landscape has a runtime snow line (arctic only). */
export function hasSnowLine(landscape: LandscapeType): boolean {
  return landscape === 'arctic';
}

/** ScaleBySize — map_func.h:340-345. */
function scaleBySize(map: GameMap, n: number): number {
  const shift = map.logX + (31 - Math.clz32(map.sizeY)) - 12;
  return Math.ceil((n << shift) / 16);
}

/**
 * GenerateClearTile — clear_cmd.cpp:316-355. Scatters rough tiles, then grows
 * rocky patches by random-walking from each seed. Consumes RNG; the inner walk
 * draws once per rejected candidate, so the draw count is data-dependent.
 */
export function generateClearTile(map: GameMap, next: () => number): void {
  const isPlainClear = (t: number): boolean =>
    map.getTileType(t) === TileType.Clear && getClearGround(map, t) !== ClearGround.Desert;

  let i = scaleBySize(map, (next() & 0x3ff) + 0x400);
  const gi = scaleBySize(map, (next() & 0x7f) + 0x80);

  // Rough tiles.
  do {
    const tile = next() & (map.size - 1); // RandomTile
    if (isPlainClear(tile)) setClearGroundDensity(map, tile, ClearGround.Rough, 3);
  } while (--i);

  // Rocky patches.
  i = gi;
  do {
    const r = next();
    let tile = r & (map.size - 1); // RandomTileSeed

    if (isPlainClear(tile)) {
      let j = ((r >>> 16) & 0xf) + 5;
      for (;;) {
        setClearGroundDensity(map, tile, ClearGround.Rocks, 3);
        let tileNew: number;
        do {
          if (--j === 0) break;
          const [dx, dy] = DIAGDIRS[next() & 0x3]!;
          tileNew = addTileOffset(map, tile, dx, dy);
        } while (tileNew < 0 || !isPlainClear(tileNew));
        if (j === 0) break;
        tile = tileNew!;
      }
    }
  } while (--i);
}
