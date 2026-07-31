/**
 * V1d oracles — retro ground + original-house draw table vs upstream:
 *   landscape.cpp:84-87 `_slope_to_sprite_offset`, clear_cmd.cpp:53-163,
 *   table/clear_land.h:12-78, tree_cmd.cpp DrawTile_Trees,
 *   tile_map.h:324-345 TileHash/TileHash2Bit, town_cmd.cpp:281,
 *   table/town_land.h `_town_draw_tile_data` (1760 rows).
 */
import { describe, expect, it } from 'vitest';
import {
  SLOPE_TO_SPRITE_OFFSET, ROUGH_LAND_SPRITES, SNOW_DESERT_SPRITES, FARMLAND_SPRITES,
  tileHash, tileHash2Bit, clearLandSprite, hillyLandSprite, clearGroundSprite,
  treeGroundSprite, houseDraw,
} from '../../src/render/retro_ground';
import { TOWN_DRAW_TILE_DATA } from '../../src/render/data/town_land';

describe('slope offset table', () => {
  it('matches landscape.cpp:84-87 (32 entries, steep remaps)', () => {
    expect(SLOPE_TO_SPRITE_OFFSET).toHaveLength(32);
    expect(SLOPE_TO_SPRITE_OFFSET[0]).toBe(0);
    expect(SLOPE_TO_SPRITE_OFFSET[14]).toBe(14);
    expect(SLOPE_TO_SPRITE_OFFSET[15]).toBe(0); // SLOPE_ELEVATED invalid
    expect(SLOPE_TO_SPRITE_OFFSET[23]).toBe(16); // steep W
    expect(SLOPE_TO_SPRITE_OFFSET[27]).toBe(17); // steep S
    expect(SLOPE_TO_SPRITE_OFFSET[29]).toBe(15); // steep E
    expect(SLOPE_TO_SPRITE_OFFSET[30]).toBe(18); // steep N
  });
});

describe('clear land (clear_cmd.cpp:53-65)', () => {
  it('grass: SPR_FLAT_BARE_LAND + slope + density*19', () => {
    expect(clearLandSprite(0, 0)).toBe(3924); // bare
    expect(clearLandSprite(0, 1)).toBe(3943); // 1/3 grass
    expect(clearLandSprite(0, 2)).toBe(3962); // 2/3 grass
    expect(clearLandSprite(0, 3)).toBe(3981); // full grass
    expect(clearLandSprite(3, 3)).toBe(3984); // full grass, slope offset 3
  });

  it('rough: sloped uses SPR_FLAT_ROUGH_LAND + offset, flat uses TileHash pick', () => {
    expect(hillyLandSprite(5, 0, 0)).toBe(4005);
    // flat: _landscape_clear_sprites_rough[GB(TileHash(x,y),0,3)]
    const idx = tileHash(100, 200) & 0x7;
    expect(hillyLandSprite(0, 100, 200)).toBe(ROUGH_LAND_SPRITES[idx]);
  });

  it('rocks / fields / snow / desert dispatch (clear_cmd.cpp:117-163)', () => {
    expect(clearGroundSprite(2, 0, 0, 0, 0)).toBe(4023); // rocks set 1
    expect(clearGroundSprite(3, 0, 0, 0, 0)).toBe(4126); // farmland bare
    expect(clearGroundSprite(4, 3, 0, 0, 0)).toBe(4550); // full snow
    expect(clearGroundSprite(5, 1, 0, 0, 0)).toBe(4512); // desert density 1
    expect(clearGroundSprite(0, 3, 0, 0, 0)).toBe(3981); // grass full
  });

  it('table shapes match clear_land.h', () => {
    expect(ROUGH_LAND_SPRITES).toHaveLength(8);
    expect(ROUGH_LAND_SPRITES.slice(0, 5)).toEqual([4000, 4019, 4020, 4021, 4022]);
    expect(SNOW_DESERT_SPRITES).toEqual([4493, 4512, 4531, 4550]);
    expect(FARMLAND_SPRITES).toHaveLength(16);
    expect(FARMLAND_SPRITES[8]).toBe(4278); // haypacks
    expect(FARMLAND_SPRITES[9]).toBe(0); // zero-filled tail
  });
});

describe('tree ground (tree_cmd.cpp DrawTile_Trees)', () => {
  it('grass / rough / snow-desert / shore dispatch', () => {
    expect(treeGroundSprite(0, 3, 0, 0, 0)).toBe(3981); // grass full density
    expect(treeGroundSprite(1, 0, 5, 0, 0)).toBe(4005); // rough sloped
    expect(treeGroundSprite(2, 2, 0, 0, 0)).toBe(4531); // snow density 2
    expect(treeGroundSprite(4, 3, 0, 0, 0)).toBe(4550); // rough-snow density 3
    expect(treeGroundSprite(3, 0, 0, 0, 0)).toBeNull(); // shore -> water layer
  });
});

describe('TileHash (tile_map.h:324-345)', () => {
  it('matches the shift/xor/sub formula', () => {
    const ref = (x: number, y: number): number =>
      ((((x >> 4) ^ (x >> 6) ^ (y >> 4)) - (y >> 6)) >>> 0);
    for (const [x, y] of [[0, 0], [16, 16], [100, 200], [255, 31], [64, 64]] as const) {
      expect(tileHash(x, y)).toBe(ref(x, y));
      expect(tileHash2Bit(x, y)).toBe(ref(x, y) & 3);
    }
  });
});

describe('house draw table (town_land.h + town_cmd.cpp:281)', () => {
  it('has NEW_HOUSE_OFFSET(110) * 4 * 4 = 1760 rows', () => {
    expect(TOWN_DRAW_TILE_DATA).toHaveLength(1760);
  });

  it('house 0 stage rows match town_land.h:28-31 (bare land + 0x58d-0x590)', () => {
    // hash2bit 0: stages 0..3
    expect(TOWN_DRAW_TILE_DATA[0]).toEqual([3924, 0, 0x58d, 0]);
    expect(TOWN_DRAW_TILE_DATA[1]).toEqual([3924, 0, 0x58e, 0]);
    expect(TOWN_DRAW_TILE_DATA[2]).toEqual([3924, 0, 0x58f, 0]);
    expect(TOWN_DRAW_TILE_DATA[3]).toEqual([0x590, 0, 0x58f, 0]);
  });

  it('houseDraw uses completed stage and TileHash2Bit variant', () => {
    const h = houseDraw(0, 0, 0); // hash2bit(0,0) = 0 -> row 3
    expect(h).toEqual({ ground: 0x590, building: 0x58f });
    // A different hash bucket picks a different variant row for house 0.
    const idx = tileHash2Bit(100, 200);
    const row = TOWN_DRAW_TILE_DATA[(0 << 4) | (idx << 2) | 3]!;
    expect(houseDraw(0, 100, 200)).toEqual({ ground: row[0], building: row[2] });
  });

  it('NewGRF house ids (>= 110) return null', () => {
    expect(houseDraw(110, 0, 0)).toBeNull();
    expect(houseDraw(300, 0, 0)).toBeNull();
  });

  it('every row has a plausible ground sprite (no zero grounds)', () => {
    for (const row of TOWN_DRAW_TILE_DATA) expect(row[0]).toBeGreaterThan(0);
  });
});

describe('groundSpriteIds (closed atlas set)', () => {
  it('contains every selector output for grass/rough/rocks/snow + house rows', async () => {
    const { groundSpriteIds } = await import('../../src/render/retro_ground');
    const ids = new Set(groundSpriteIds());
    // All grass density spans
    for (let d = 0; d < 4; d++) for (let s = 0; s < 19; s++) expect(ids.has(3924 + d * 19 + s)).toBe(true);
    // Rough flat picks + sloped span, rocks, snow full
    for (const s of ROUGH_LAND_SPRITES) expect(ids.has(s)).toBe(true);
    expect(ids.has(4023 + 18)).toBe(true);
    expect(ids.has(4550 + 16)).toBe(true);
    // Every completed-stage house row (ground + nonzero building)
    for (let h = 0; h < 110; h++) {
      for (let v = 0; v < 4; v++) {
        const row = TOWN_DRAW_TILE_DATA[(h << 4) | (v << 2) | 3]!;
        expect(ids.has(row[0])).toBe(true);
        if (row[2] !== 0) expect(ids.has(row[2])).toBe(true);
      }
    }
  });
});
