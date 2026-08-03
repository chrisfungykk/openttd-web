/**
 * V1d (spec 42): retro-tier ground sprites for Clear/Trees tiles, and the
 * original-house draw-table lookup — the terrain layer that was still 3D-flat
 * under the V1a-V1c sprites.
 *
 * Upstream:
 *   src/landscape.cpp:84-87       `_slope_to_sprite_offset[32]`
 *   src/clear_cmd.cpp:53-65       DrawClearLandTile / DrawHillyLandTile
 *   src/clear_cmd.cpp:117-163     DrawTile_Clear (per-ClearGround dispatch)
 *   src/table/clear_land.h:12-78  rough / fence / farmland / snow_desert tables
 *   src/tree_cmd.cpp (DrawTile_Trees) tree-ground dispatch
 *   src/tile_map.h:324-345        TileHash / TileHash2Bit
 *   src/town_cmd.cpp:264-303      DrawTile_Town (table indexing)
 *   src/table/sprites.h:600-630   flat-land sprite ids
 *
 * All sprite ids are upstream SpriteIDs; `grf_assets.ts` applies the +1 data-id
 * offset (V1c finding).
 */

import { TOWN_DRAW_TILE_DATA } from './data/town_land';

/** `_slope_to_sprite_offset[32]` — landscape.cpp:84-87. */
export const SLOPE_TO_SPRITE_OFFSET: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0,
  0, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0, 17, 0, 15, 18, 0,
];

// table/sprites.h:600-615
const SPR_FLAT_BARE_LAND = 3924;
const SPR_FLAT_ROUGH_LAND = 4000;
const SPR_FLAT_ROCKY_LAND_1 = 4023;
const SPR_FARMLAND_BARE = 4126;
const SPR_FLAT_1_QUART_SNOW_DESERT_TILE = 4493;

/** `_landscape_clear_sprites_rough[8]` — table/clear_land.h:12-21. */
export const ROUGH_LAND_SPRITES: readonly number[] = [
  4000, 4019, 4020, 4021, 4022, 4000, 4019, 4020,
];

/**
 * `_clear_land_sprites_snow_desert[8]` — table/clear_land.h:73-78 (4 entries,
 * indexed by density 0-3; each base spans 19 slope sprites).
 */
export const SNOW_DESERT_SPRITES: readonly number[] = [
  SPR_FLAT_1_QUART_SNOW_DESERT_TILE, 4512, 4531, 4550,
];

/**
 * `_clear_land_sprites_farmland[16]` — table/clear_land.h:61-71 (9 initializers,
 * remainder zero-filled by C++ aggregate init).
 */
export const FARMLAND_SPRITES: readonly number[] = [
  4126, 4145, 4164, 4183, 4202, 4221, 4240, 4259, 4278, 0, 0, 0, 0, 0, 0, 0,
];

/** TileHash — tile_map.h:324-332 (uint arithmetic, result masked by caller). */
export function tileHash(x: number, y: number): number {
  let hash = x >> 4;
  hash ^= x >> 6;
  hash ^= y >> 4;
  hash = (hash - (y >> 6)) >>> 0;
  return hash;
}

/** TileHash2Bit — tile_map.h:342-345. */
export function tileHash2Bit(x: number, y: number): number {
  return tileHash(x, y) & 0x3;
}

/** DrawClearLandTile — clear_cmd.cpp:53-56: bare→grass by density (`set` 0-3). */
export function clearLandSprite(slope: number, density: number): number {
  return SPR_FLAT_BARE_LAND + SLOPE_TO_SPRITE_OFFSET[slope & 0x1f]! + density * 19;
}

/** DrawHillyLandTile — clear_cmd.cpp:58-65. */
export function hillyLandSprite(slope: number, x: number, y: number): number {
  if ((slope & 0x1f) !== 0) return SPR_FLAT_ROUGH_LAND + SLOPE_TO_SPRITE_OFFSET[slope & 0x1f]!;
  return ROUGH_LAND_SPRITES[tileHash(x, y) & 0x7]!;
}

/**
 * DrawTile_Clear — clear_cmd.cpp:117-163. `ground` is our sim's ClearGround
 * (clear.ts: 0 Grass, 1 Rough, 2 Rocks, 3 Fields, 4 Snow, 5 Desert). The GRF
 * second-rocky-set bit is NewGRF-only, so rocks always use set 1.
 *
 * V4: `snow` is the m3 bit-4 overlay (clear_map.h:28-32). Upstream substitutes
 * CLEAR_SNOW for the real ground when it is set (`:119`), so a snowy tile draws
 * the snow art at its snow density regardless of what lies underneath.
 */
export function clearGroundSprite(
  ground: number,
  density: number,
  slope: number,
  x: number,
  y: number,
  snow = false,
): number {
  const s = slope & 0x1f;
  if (snow) return SNOW_DESERT_SPRITES[density & 0x3]! + SLOPE_TO_SPRITE_OFFSET[s]!;
  switch (ground) {
    case 1: return hillyLandSprite(s, x, y); // Rough
    case 2: return SPR_FLAT_ROCKY_LAND_1 + SLOPE_TO_SPRITE_OFFSET[s]!; // Rocks
    case 3: return SPR_FARMLAND_BARE + SLOPE_TO_SPRITE_OFFSET[s]!; // Fields (type 0; field art needs per-tile field state)
    case 4: // Snow (never stored in m5; kept for callers passing the enum value)
    case 5: // Desert
      return SNOW_DESERT_SPRITES[density & 0x3]! + SLOPE_TO_SPRITE_OFFSET[s]!;
    default: return clearLandSprite(s, density); // Grass
  }
}

// The snowy-rocks overlay (clear_cmd.cpp:143-147) is deliberately skipped:
// SPR_OVERLAY_ROCKS_BASE lives in the OpenTTD extra GRF (sprites.h:321), which
// we never load — see the base-GRF-only note in retro_water.ts. Snowy rock
// draws the plain snow art, as it did before NewGRF overlays existed.

/**
 * Tree-tile ground — DrawTile_Trees dispatch (tree_cmd.cpp): TreeGround
 * (trees.ts: 0 Grass, 1 Rough, 2 SnowDesert, 3 Shore, 4 RoughSnow). Shore is
 * handled by the caller (water layer owns shore sprites).
 */
export function treeGroundSprite(
  ground: number,
  density: number,
  slope: number,
  x: number,
  y: number,
): number | null {
  switch (ground) {
    case 3: return null; // Shore — caller uses retro_water's shoreSprite
    case 1: return hillyLandSprite(slope, x, y); // Rough
    case 2:
    case 4:
      return SNOW_DESERT_SPRITES[density & 0x3]! + SLOPE_TO_SPRITE_OFFSET[slope & 0x1f]!;
    default: return clearLandSprite(slope, density); // Grass
  }
}

/**
 * Closed set of every ground sprite the selectors above can emit (all slope
 * offsets × densities per family) plus every completed-stage house row —
 * packed into the atlas at build time so tiles that appear *between* rebuilds
 * (grass regrowing density 0→3 in the tile loop, towns building new house
 * types) always find their sprite. Mirrors V1c's `vehicleSpriteIds` pattern.
 */
export function groundSpriteIds(): number[] {
  const ids = new Set<number>();
  const addSpan = (base: number, count = 19): void => {
    for (let i = 0; i < count; i++) ids.add(base + i);
  };
  for (let d = 0; d < 4; d++) addSpan(SPR_FLAT_BARE_LAND + d * 19); // grass densities
  addSpan(SPR_FLAT_ROUGH_LAND); // rough sloped
  for (const s of ROUGH_LAND_SPRITES) ids.add(s); // rough flat picks
  addSpan(SPR_FLAT_ROCKY_LAND_1); // rocks
  for (const base of SNOW_DESERT_SPRITES) addSpan(base); // snow/desert densities
  for (const base of FARMLAND_SPRITES) if (base !== 0) addSpan(base); // field states
  for (let houseId = 0; houseId < NEW_HOUSE_OFFSET; houseId++) {
    for (let hash = 0; hash < 4; hash++) {
      const row = TOWN_DRAW_TILE_DATA[(houseId << 4) | (hash << 2) | TOWN_HOUSE_COMPLETED]!;
      ids.add(row[0]);
      if (row[2] !== 0) ids.add(row[2]);
    }
  }
  return [...ids];
}

export interface HouseDraw {
  /** Ground sprite (upstream SpriteID). */
  ground: number;
  /** Building sprite, 0 = ground-only row (town_cmd.cpp:292 `image != 0`). */
  building: number;
}

const TOWN_HOUSE_COMPLETED = 3; // town_map.h GetHouseBuildingStage
const NEW_HOUSE_OFFSET = 110; // house.h:28

/**
 * DrawTile_Town — town_cmd.cpp:281: index = house_id << 4 | hash2bit << 2 | stage.
 *
 * R4: `stage` is a real argument now. The draw table has carried four stages
 * per house per hash since spec 10 — 1760 rows, of which we were drawing 440 —
 * and R3 gave the tile the stage bits to index them with. A house under
 * construction draws its scaffolding; a completed one short-circuits to stage 3
 * exactly as `GetHouseBuildingStage` does, which is why this used to look
 * correct while ignoring three quarters of the table.
 */
export function houseDraw(
  houseId: number, x: number, y: number, stage: number = TOWN_HOUSE_COMPLETED,
): HouseDraw | null {
  if (houseId >= NEW_HOUSE_OFFSET) return null; // NewGRF house — no original art
  const s = Math.max(0, Math.min(TOWN_HOUSE_COMPLETED, stage | 0));
  const row = TOWN_DRAW_TILE_DATA[(houseId << 4) | (tileHash2Bit(x, y) << 2) | s];
  if (!row) return null;
  return { ground: row[0], building: row[2] };
}
