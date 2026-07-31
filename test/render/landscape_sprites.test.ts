/**
 * V4 climate art overlay — the per-landscape sprite replacement tables.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2)
 *   src/gfxinit.cpp:82-105, 186-197 (LoadGrfFileIndexed + the climate branch)
 *   src/table/landscape_sprite.h (the replacement ranges)
 * Spec: docs/spec/45-climate.md §9
 *
 * Why this matters: snow and desert index the *same* sprite ids
 * (`_clear_land_sprites_snow_desert`, table/clear_land.h:73-78). Only the
 * loaded climate GRF distinguishes them, so a missing overlay renders tropical
 * deserts snow-white — exactly the bug this phase's QA caught.
 */

import { describe, expect, it } from 'vitest';
import {
  LANDSCAPE_SPRITES_ARCTIC,
  LANDSCAPE_SPRITES_TROPIC,
  LANDSCAPE_SPRITES_TOYLAND,
  landscapeSpriteSet,
  type SpriteRange,
} from '../../src/render/data/landscape_sprites';
import { SNOW_DESERT_SPRITES } from '../../src/render/retro_ground';

const TABLES: Array<[string, readonly SpriteRange[], number]> = [
  ['arctic', LANDSCAPE_SPRITES_ARCTIC, 22],
  ['tropic', LANDSCAPE_SPRITES_TROPIC, 33],
  ['toyland', LANDSCAPE_SPRITES_TOYLAND, 66],
];

describe('landscape sprite replacement tables', () => {
  it.each(TABLES)('%s has the upstream range count and valid ranges', (_name, table, count) => {
    expect(table).toHaveLength(count);
    for (const [first, last] of table) {
      expect(last).toBeGreaterThanOrEqual(first);
      expect(first).toBeGreaterThan(0);
    }
  });

  it('replaces the snow/desert ground art for tropic but not arctic', () => {
    // The base set's art at these ids is already *snow*, which is why arctic
    // leaves them alone and why a tropic map with no overlay renders its
    // deserts white. Tropic's `{0x118D, 0x11D8}` range is the one that swaps
    // that art for sand — every density (each base spans 19 slope sprites).
    const covers = (table: readonly SpriteRange[], id: number): boolean =>
      table.some(([first, last]) => id >= first && id <= last);

    for (const base of SNOW_DESERT_SPRITES) {
      for (const id of [base, base + 18]) {
        expect(covers(LANDSCAPE_SPRITES_TROPIC, id)).toBe(true);
        expect(covers(LANDSCAPE_SPRITES_ARCTIC, id)).toBe(false);
      }
    }
  });

  it('maps each landscape to its OpenGFX climate file', () => {
    expect(landscapeSpriteSet('arctic')?.file).toBe('ogfxc_arctic.grf');
    expect(landscapeSpriteSet('tropic')?.file).toBe('ogfxh_tropical.grf');
    expect(landscapeSpriteSet('toyland')?.file).toBe('ogfxt_toyland.grf');
    // Temperate is the base set — no overlay (gfxinit.cpp:191).
    expect(landscapeSpriteSet('temperate')).toBeNull();
  });

  it('exposes enough replacement slots for the ranges it declares', () => {
    for (const [, table] of TABLES) {
      const slots = table.reduce((n, [first, last]) => n + (last - first + 1), 0);
      expect(slots).toBeGreaterThan(0);
    }
    // Toyland replaces the most (it restyles the whole world), arctic the least.
    const total = (t: readonly SpriteRange[]): number =>
      t.reduce((n, [first, last]) => n + (last - first + 1), 0);
    expect(total(LANDSCAPE_SPRITES_TOYLAND)).toBeGreaterThan(total(LANDSCAPE_SPRITES_TROPIC));
    expect(total(LANDSCAPE_SPRITES_TROPIC)).toBeGreaterThan(total(LANDSCAPE_SPRITES_ARCTIC));
  });
});
