/**
 * PNG-heightmap import (E2). Pure, DOM-free, integer-only conversion of a
 * greyscale image into map tile heights + water — the `src/app` layer decodes
 * the PNG via a canvas and passes the raw 0..255 grey array here.
 *
 * Faithful port of GreyscaleToMapHeights (ref/openttd @ 15.3 14ec60f2,
 * heightmap.cpp:307-390), fixed to the HM_COUNTER_CLOCKWISE rotation +
 * freeform edges (matching DEFAULT_TGP). Integer num_div=16384 aspect math
 * preserved verbatim so the resample is bit-reproducible.
 */

import { GameMap, TileType, Slope } from './map';

/** heightmap.cpp:310 — aspect-ratio detail divisor (avoids floating point). */
const NUM_DIV = 16384;

export interface HeightmapOptions {
  /** Max target height a full-white (255) pixel maps to (heightmap_height). */
  heightmapHeight: number;
  /** Freeform edges void the N/W borders (heightmap.cpp:344). Default true. */
  freeformEdges?: boolean;
}

/**
 * Write `grey` (row-major, imgHeight×imgWidth, each 0..255) into `map` as tile
 * heights, then clear inner tiles and flood z=0 land to sea/shore. Returns the
 * number of tiles set (for oracle assertions). Consumes no RNG.
 */
export function applyHeightmap(
  map: GameMap,
  grey: Uint8Array | number[],
  imgWidth: number,
  imgHeight: number,
  opts: HeightmapOptions,
): number {
  const freeform = opts.freeformEdges ?? true;
  const width = map.sizeX; // HM_COUNTER_CLOCKWISE: width=SizeX, height=SizeY
  const height = map.sizeY;

  // heightmap.cpp:334-342 — nearest-neighbour scale + centring pad.
  let imgScale: number;
  let rowPad = 0;
  let colPad = 0;
  if ((imgWidth * NUM_DIV) / imgHeight > (width * NUM_DIV) / height) {
    imgScale = Math.trunc((width * NUM_DIV) / imgWidth);
    rowPad = Math.trunc((1 + height - Math.trunc((imgHeight * imgScale) / NUM_DIV)) / 2);
  } else {
    imgScale = Math.trunc((height * NUM_DIV) / imgHeight);
    colPad = Math.trunc((1 + width - Math.trunc((imgWidth * imgScale) / NUM_DIV)) / 2);
  }

  // heightmap.cpp:344-347 — void the north borders under freeform edges.
  if (freeform) {
    for (let x = 0; x < map.sizeX; x++) map.setTileType(map.tileXY(x, 0), TileType.Void);
    for (let y = 0; y < map.sizeY; y++) map.setTileType(map.tileXY(0, y), TileType.Void);
  }

  let count = 0;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const tile = map.tileXY(col, row); // CCW: TileXY(col, row)
      const edge = row < rowPad || row >= height - rowPad - (freeform ? 0 : 1) ||
        col < colPad || col >= width - colPad - (freeform ? 0 : 1);
      if (edge) {
        map.setTileHeight(tile, 0);
      } else {
        // Nearest-neighbour resample; CCW mirrors the column (heightmap.cpp:366-374).
        const imgRow = Math.trunc(((row - rowPad) * NUM_DIV) / imgScale);
        const imgCol = Math.trunc(((width - 1 - col - colPad) * NUM_DIV) / imgScale);
        const ir = imgRow < imgHeight ? imgRow : imgHeight - 1;
        const ic = imgCol < imgWidth ? imgCol : imgWidth - 1;
        let hh = grey[ir * imgWidth + ic]!;
        if (hh > 0) {
          // heightmap.cpp:386 — grey>0 scaled evenly across levels ≥1.
          hh = 1 + Math.trunc(((hh - 1) * opts.heightmapHeight) / 255);
        }
        map.setTileHeight(tile, hh);
      }
      // heightmap.cpp:392-393 — clear inner tiles only (borders stay void).
      const inner = col < map.sizeX - 1 && row < map.sizeY - 1 &&
        (!freeform || (col > 0 && row > 0));
      if (inner) {
        map.setTileType(tile, TileType.Clear);
        map.m5[tile] = 3; // MakeClear grass density 3
        count++;
      } else if (!freeform) {
        map.setTileType(tile, TileType.Void);
      }
    }
  }

  // ConvertGroundTilesIntoWaterTiles (water_cmd.cpp:1324-1352) — same pass TGP
  // runs: flat z=0 clear → sea, simple z=0 slope → shore.
  for (let t = 0; t < map.size; t++) {
    if (map.getTileType(t) !== TileType.Clear) continue;
    const { slope, minH } = map.tileSlope(t);
    if (minH !== 0) continue;
    if (slope === Slope.Flat) {
      map.setTileType(t, TileType.Water);
      map.m5[t] = 0;
    } else if (slope === Slope.N || slope === Slope.E || slope === Slope.S || slope === Slope.W) {
      map.setTileType(t, TileType.Water);
      map.m5[t] = 1;
    }
  }
  return count;
}
