/**
 * UI1 — minimap view-mode colour mapping (smallmap_gui.cpp). Pure integer→RGB,
 * so each mode's colour rule is unit-tested independent of the canvas render.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { minimapColor, MinimapMode, MINIMAP_MODE_NAMES } from '../../src/ui/minimap_modes';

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
