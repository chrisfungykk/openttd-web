/**
 * UI1 — minimap view-mode colour mapping (smallmap_gui.cpp). Pure integer→RGB,
 * so each mode's colour rule is unit-tested independent of the canvas render.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  minimapColor,
  minimapClickToTile,
  minimapViewRect,
  MinimapMode,
  MINIMAP_MODE_NAMES,
} from '../../src/ui/minimap_modes';

function map(): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return m;
}

describe('UI1 minimap modes', () => {
  it('exposes 7 view modes', () => {
    expect(MINIMAP_MODE_NAMES).toHaveLength(7);
    expect(MinimapMode.Owner).toBe(5);
  });

  it('water is blue in every mode', () => {
    const m = map();
    const t = m.tileXY(10, 10);
    m.setTileType(t, TileType.Water);
    for (let mode = 0; mode < 7; mode++) {
      const [r, g, b] = minimapColor(m, t, mode as MinimapMode);
      expect(b).toBeGreaterThan(r); // blue-dominant
      expect(b).toBeGreaterThan(g);
    }
  });

  it('vegetation mode makes trees green, industry mode makes industry orange', () => {
    const m = map();
    const trees = m.tileXY(5, 5); m.setTileType(trees, TileType.Trees);
    const [tr, tg, tb] = minimapColor(m, trees, MinimapMode.Vegetation);
    expect(tg).toBeGreaterThan(tr); expect(tg).toBeGreaterThan(tb); // green

    const ind = m.tileXY(6, 6); m.setTileType(ind, TileType.Industry);
    const [ir, , ib] = minimapColor(m, ind, MinimapMode.Industry);
    expect(ir).toBeGreaterThan(ib); expect(ir).toBeGreaterThan(150); // orange, bright red channel
  });

  it('routes mode highlights transport, dims the rest', () => {
    const m = map();
    const rail = m.tileXY(7, 7); m.setTileType(rail, TileType.Railway);
    const bright = minimapColor(m, rail, MinimapMode.Routes);
    const clear = minimapColor(m, m.tileXY(8, 8), MinimapMode.Routes);
    const sum = (c: number[]) => c[0]! + c[1]! + c[2]!;
    expect(sum(bright)).toBeGreaterThan(sum(clear)); // transport brighter than dim land
  });

  it('owner mode colours by tile owner deterministically', () => {
    const m = map();
    const a = m.tileXY(9, 9); m.setTileType(a, TileType.House); m.m1[a] = 1;
    const b = m.tileXY(10, 9); m.setTileType(b, TileType.House); m.m1[b] = 2;
    const ca = minimapColor(m, a, MinimapMode.Owner);
    const cb = minimapColor(m, b, MinimapMode.Owner);
    expect(ca).not.toEqual(cb); // different owners → different hues
    expect(minimapColor(m, a, MinimapMode.Owner)).toEqual(ca); // deterministic
  });
});

describe('UI1 minimap click-to-scroll', () => {
  // A 256-px stretched display over a 64×64 map.
  it('centre click → centre tile', () => {
    expect(minimapClickToTile(128, 128, 256, 256, 64, 64)).toEqual({ tileX: 32, tileY: 32 });
  });

  it('top-left corner → tile (0,0)', () => {
    expect(minimapClickToTile(0, 0, 256, 256, 64, 64)).toEqual({ tileX: 0, tileY: 0 });
  });

  it('far corner clamps to the last tile (no overshoot)', () => {
    expect(minimapClickToTile(256, 256, 256, 256, 64, 64)).toEqual({ tileX: 63, tileY: 63 });
    // beyond the edge stays clamped
    expect(minimapClickToTile(999, -20, 256, 256, 64, 64)).toEqual({ tileX: 63, tileY: 0 });
  });

  it('maps each axis independently for a non-square map + stretch', () => {
    // 128×256 display over a 32×128 map: x uses 128 wide, y uses 256 tall.
    expect(minimapClickToTile(64, 64, 128, 256, 32, 128)).toEqual({ tileX: 16, tileY: 32 });
  });

  it('degenerate zero-size display → tile 0', () => {
    expect(minimapClickToTile(10, 10, 0, 0, 64, 64)).toEqual({ tileX: 0, tileY: 0 });
  });
});

describe('UI1 minimap view-box overlay', () => {
  it('centres a small view rect on the camera target', () => {
    // 64-tile map, 256px canvas → 4px/tile. Camera at (32,32), 16-tile span.
    const r = minimapViewRect(32, 32, 16, 16, 64, 64, 256, 256);
    expect(r.w).toBe(64); // 16 tiles × 4px
    expect(r.h).toBe(64);
    expect(r.x).toBe((32 - 8) * 4); // 96
    expect(r.y).toBe(96);
  });

  it('clamps a view larger than the map to the full canvas', () => {
    const r = minimapViewRect(32, 32, 200, 200, 64, 64, 256, 256);
    expect(r).toEqual({ x: 0, y: 0, w: 256, h: 256 });
  });

  it('clamps a corner view to the canvas edge (no negative origin)', () => {
    const r = minimapViewRect(0, 0, 16, 16, 64, 64, 256, 256);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.w).toBe(32); // half the 64px span is off the top-left → clipped
    expect(r.h).toBe(32);
  });
});
