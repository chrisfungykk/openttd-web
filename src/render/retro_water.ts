/**
 * Retro-tier water / coast sprite selection (V1c, spec 41 §6) — pure,
 * three.js-free. Transcribed from OpenTTD 15.3 (`ref/openttd`, commit 14ec60f2).
 */

/** `SPR_FLAT_WATER_TILE` — table/sprites.h:611. Flat open water. */
export const SPR_FLAT_WATER_TILE = 4061;
/** `SPR_FLAT_GRASS_TILE` — table/sprites.h:603. */
export const SPR_FLAT_GRASS_TILE = 3981;
/** `SPR_ORIGINALSHORE_START` — table/sprites.h:228 (legacy base-set shore run). */
export const SPR_ORIGINALSHORE_START = 4062;

/**
 * `tileh_to_shoresprite` — water_cmd.cpp:927-930. Indexed by the raw `Slope`
 * bitmask (0-31); the value is an offset from `SPR_SHORE_BASE`.
 */
export const TILEH_TO_SHORESPRITE: readonly number[] = [
  0, 1, 2, 3, 4, 16, 6, 7, 8, 9, 17, 11, 12, 13, 14, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 10, 15, 0,
];

/**
 * `SPR_SHORE_BASE + n` → the actual base-set sprite it resolves to.
 *
 * `SPR_SHORE_BASE` is 5936, but no art ships at that id: it's filled in at load
 * time by duplicating base-set sprites (`newgrf.cpp:1434-1457`). Offsets
 * 1/2/3/4/6/8/9/12 come from the first `DupSprite` block (which runs unless a
 * loaded GRF replaced shores via Action 5) and point into the legacy
 * `SPR_ORIGINALSHORE_START` run; the rest come from the `SHORE_REPLACE_ACTION_A`
 * block and point into the flat-grass run. Applying the mapping directly means
 * the base GRF alone is enough — we never need `ogfxe_extra.grf`.
 */
export const SHORE_OFFSET_TO_SPRITE: readonly number[] = [
  SPR_FLAT_GRASS_TILE + 16, // 0  STEEP_S
  SPR_ORIGINALSHORE_START + 1, // 1  W
  SPR_ORIGINALSHORE_START + 2, // 2  S
  SPR_ORIGINALSHORE_START + 6, // 3  SW
  SPR_ORIGINALSHORE_START + 0, // 4  E
  SPR_FLAT_GRASS_TILE + 17, // 5  STEEP_W
  SPR_ORIGINALSHORE_START + 4, // 6  SE
  SPR_FLAT_GRASS_TILE + 7, // 7  WSE
  SPR_ORIGINALSHORE_START + 3, // 8  N
  SPR_ORIGINALSHORE_START + 7, // 9  NW
  SPR_FLAT_GRASS_TILE + 15, // 10 STEEP_N
  SPR_FLAT_GRASS_TILE + 11, // 11 NWS
  SPR_ORIGINALSHORE_START + 5, // 12 NE
  SPR_FLAT_GRASS_TILE + 13, // 13 ENW
  SPR_FLAT_GRASS_TILE + 14, // 14 SEN
  SPR_FLAT_GRASS_TILE + 18, // 15 STEEP_E
  SPR_FLAT_GRASS_TILE + 5, // 16 EW (unused upstream)
  SPR_FLAT_GRASS_TILE + 10, // 17 NS (unused upstream)
];

/**
 * Ground sprite for a water or coast tile.
 *
 * Flat water (and any water tile whose slope has no shore sprite) uses
 * `SPR_FLAT_WATER_TILE`; a sloped coast tile resolves through
 * `tileh_to_shoresprite` and then the shore→base-sprite mapping
 * (`DrawShoreTile`, water_cmd.cpp:923-937).
 */
export function waterSprite(slope: number): number {
  if (slope === 0) return SPR_FLAT_WATER_TILE;
  const off = TILEH_TO_SHORESPRITE[slope & 31] ?? 0;
  // Offset 0 is the "no shore sprite for this slope" hole in the table (upstream
  // asserts those slopes never reach DrawShoreTile), so fall back to flat water.
  if (off === 0) return SPR_FLAT_WATER_TILE;
  return SHORE_OFFSET_TO_SPRITE[off] ?? SPR_FLAT_WATER_TILE;
}
