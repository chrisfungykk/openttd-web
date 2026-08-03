/**
 * Tile array — identical encoding to upstream OpenTTD.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   src/map_func.h:32-52 (TileBase/TileExtended layout)
 *   src/map_type.h:37-40 (size limits)
 *   src/tile_type.h:15-34,47-59 (tile constants, TileType)
 *   src/map.cpp:37-61 (Allocate)
 *   src/tile_map.cpp:23-48 (GetTileSlopeGivenHeight)
 * Spec: docs/spec/01-map.md
 */

export const MIN_MAP_SIZE_BITS = 6;
export const MAX_MAP_SIZE_BITS = 12;
export const MIN_MAP_SIZE = 1 << MIN_MAP_SIZE_BITS; // 64
export const MAX_MAP_SIZE = 1 << MAX_MAP_SIZE_BITS; // 4096
export const TILE_SIZE = 16;
export const TILE_HEIGHT = 8;
export const MAX_TILE_HEIGHT = 255;

/** Upstream TileType — stored in bits 4..7 of `type` (tile_type.h:47-59). */
export enum TileType {
  Clear = 0,
  Railway = 1,
  Road = 2,
  House = 3,
  Trees = 4,
  Station = 5,
  Water = 6,
  Void = 7,
  Industry = 8,
  TunnelBridge = 9,
  Object = 10,
}

/**
 * Upstream TropicZone — stored in bits 0..1 of `type` (tile_type.h:76-80,
 * tile_map.h:225-242). Only meaningful on tropic maps.
 */
export enum TropicZone {
  Normal = 0,
  Desert = 1,
  Rainforest = 2,
}

/** Slope bits (slope_type.h). */
export enum Slope {
  Flat = 0,
  W = 1,
  S = 2,
  E = 4,
  N = 8,
  Steep = 16,
}

export type TileIndex = number;

/**
 * The map: SoA typed arrays with upstream's exact per-tile fields.
 * Power-of-2 dimensions, 64..4096 per axis.
 */
export class GameMap {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly logX: number;
  readonly size: number;

  readonly type: Uint8Array;
  readonly height: Uint8Array;
  readonly m1: Uint8Array;
  readonly m2: Uint16Array;
  readonly m3: Uint8Array;
  readonly m4: Uint8Array;
  readonly m5: Uint8Array;
  readonly m6: Uint8Array;
  readonly m7: Uint8Array;
  readonly m8: Uint16Array;

  constructor(sizeX: number, sizeY: number) {
    if (
      sizeX < MIN_MAP_SIZE || sizeX > MAX_MAP_SIZE || (sizeX & (sizeX - 1)) !== 0 ||
      sizeY < MIN_MAP_SIZE || sizeY > MAX_MAP_SIZE || (sizeY & (sizeY - 1)) !== 0
    ) {
      throw new Error(`invalid map size ${sizeX}x${sizeY}`);
    }
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.logX = 31 - Math.clz32(sizeX);
    this.size = sizeX * sizeY;

    this.type = new Uint8Array(this.size);
    this.height = new Uint8Array(this.size);
    this.m1 = new Uint8Array(this.size);
    this.m2 = new Uint16Array(this.size);
    this.m3 = new Uint8Array(this.size);
    this.m4 = new Uint8Array(this.size);
    this.m5 = new Uint8Array(this.size);
    this.m6 = new Uint8Array(this.size);
    this.m7 = new Uint8Array(this.size);
    this.m8 = new Uint16Array(this.size);
  }

  /** TileXY — map_func.h: (y << log_x) + x. */
  tileXY(x: number, y: number): TileIndex {
    return (y << this.logX) + x;
  }

  tileX(t: TileIndex): number {
    return t & (this.sizeX - 1);
  }

  tileY(t: TileIndex): number {
    return t >> this.logX;
  }

  isValidXY(x: number, y: number): boolean {
    return x >= 0 && x < this.sizeX && y >= 0 && y < this.sizeY;
  }

  getTileType(t: TileIndex): TileType {
    return (this.type[t]! >> 4) as TileType;
  }

  setTileType(t: TileIndex, tt: TileType): void {
    this.type[t] = (this.type[t]! & 0x0f) | (tt << 4);
  }

  /** GetTropicZone — tile_map.h:236-242, bits 0..1 of the type byte. */
  getTropicZone(t: TileIndex): TropicZone {
    return (this.type[t]! & 0x3) as TropicZone;
  }

  /** SetTropicZone — tile_map.h:225-234. Void tiles stay Normal. */
  setTropicZone(t: TileIndex, zone: TropicZone): void {
    this.type[t] = (this.type[t]! & 0xfc) | zone;
  }

  /** Height of the north corner of tile (x,y); clamped reads at map edge. */
  tileHeight(t: TileIndex): number {
    return this.height[t]!;
  }

  setTileHeight(t: TileIndex, h: number): void {
    this.height[t] = h;
  }

  /**
   * Slope + min/max height of a tile from its four corner heights.
   * Corners: N=(x,y), W=(x+1,y), E=(x,y+1), S=(x+1,y+1) — tile_map.cpp:55-68,
   * with x+1/y+1 clamped to the map maximum.
   *
   * R3: `maxH` is upstream's `GetTileMaxZ` (tile_map.cpp:70). It was already
   * computed here for the steep-slope test and simply not returned; town house
   * placement needs it, because a multi-tile house may sit on a slope with a
   * levelling foundation but not span differing *max* heights
   * (`CheckBuildHouseSameZ`, town_cmd.cpp:2612).
   */
  tileSlope(t: TileIndex): { slope: Slope; minH: number; maxH: number } {
    const x1 = this.tileX(t);
    const y1 = this.tileY(t);
    const x2 = Math.min(x1 + 1, this.sizeX - 1);
    const y2 = Math.min(y1 + 1, this.sizeY - 1);

    const hN = this.height[this.tileXY(x1, y1)]!;
    const hW = this.height[this.tileXY(x2, y1)]!;
    const hE = this.height[this.tileXY(x1, y2)]!;
    const hS = this.height[this.tileXY(x2, y2)]!;

    // tile_map.cpp:23-48
    const hmin = Math.min(hN, hW, hE, hS);
    const hmax = Math.max(hN, hW, hE, hS);
    let r = Slope.Flat;
    if (hN !== hmin) r |= Slope.N;
    if (hW !== hmin) r |= Slope.W;
    if (hE !== hmin) r |= Slope.E;
    if (hS !== hmin) r |= Slope.S;
    if (hmax - hmin === 2) r |= Slope.Steep;
    return { slope: r, minH: hmin, maxH: hmax };
  }
}
