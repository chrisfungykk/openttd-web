/**
 * Tile array + slope fixtures.
 * Upstream refs: tile_map.cpp:23-48 (slope algorithm), map.cpp:37-61 (allocate).
 */

import { describe, expect, it } from 'vitest';
import { GameMap, Slope, TileType } from '../../src/sim/map';

describe('GameMap', () => {
  it('rejects invalid sizes', () => {
    expect(() => new GameMap(63, 64)).toThrow();
    expect(() => new GameMap(64, 100)).toThrow();
    expect(() => new GameMap(8192, 64)).toThrow();
  });

  it('tileXY/tileX/tileY round-trip', () => {
    const m = new GameMap(256, 128);
    expect(m.logX).toBe(8);
    const t = m.tileXY(37, 91);
    expect(t).toBe((91 << 8) + 37);
    expect(m.tileX(t)).toBe(37);
    expect(m.tileY(t)).toBe(91);
  });

  it('type bits store in high nibble', () => {
    const m = new GameMap(64, 64);
    const t = m.tileXY(3, 3);
    m.setTileType(t, TileType.Water);
    expect(m.getTileType(t)).toBe(TileType.Water);
    expect(m.type[t]! >> 4).toBe(6);
  });

  describe('tileSlope (tile_map.cpp:23-48 fixtures)', () => {
    // Corner layout for tile (x,y): N=(x,y) W=(x+1,y) E=(x,y+1) S=(x+1,y+1)
    function slopeOf(hN: number, hW: number, hE: number, hS: number): { slope: Slope; minH: number } {
      const m = new GameMap(64, 64);
      m.setTileHeight(m.tileXY(1, 1), hN);
      m.setTileHeight(m.tileXY(2, 1), hW);
      m.setTileHeight(m.tileXY(1, 2), hE);
      m.setTileHeight(m.tileXY(2, 2), hS);
      return m.tileSlope(m.tileXY(1, 1));
    }

    it('flat', () => {
      expect(slopeOf(2, 2, 2, 2)).toEqual({ slope: Slope.Flat, minH: 2, maxH: 2 });
    });
    // R3: `maxH` is upstream's GetTileMaxZ (tile_map.cpp:70). It was always
    // computed here — the steep test needs it — and simply not returned; town
    // house placement needs it, because a multi-tile house may sit on a slope
    // with a foundation but not span differing max heights (town_cmd.cpp:2612).
    it('reports the max corner height alongside the min', () => {
      expect(slopeOf(2, 2, 2, 2)).toMatchObject({ minH: 2, maxH: 2 });
      expect(slopeOf(3, 2, 2, 2)).toMatchObject({ minH: 2, maxH: 3 });
      expect(slopeOf(2, 4, 2, 2)).toMatchObject({ minH: 2, maxH: 4 });
      expect(slopeOf(3, 3, 3, 2)).toMatchObject({ minH: 2, maxH: 3 });
    });
    it('single raised corners', () => {
      expect(slopeOf(3, 2, 2, 2).slope).toBe(Slope.N);
      expect(slopeOf(2, 3, 2, 2).slope).toBe(Slope.W);
      expect(slopeOf(2, 2, 3, 2).slope).toBe(Slope.E);
      expect(slopeOf(2, 2, 2, 3).slope).toBe(Slope.S);
    });
    it('inclines (two corners)', () => {
      expect(slopeOf(3, 3, 2, 2).slope).toBe(Slope.N | Slope.W);
      expect(slopeOf(3, 2, 3, 2).slope).toBe(Slope.N | Slope.E);
    });
    it('three corners raised', () => {
      expect(slopeOf(3, 3, 3, 2).slope).toBe(Slope.N | Slope.W | Slope.E);
    });
    it('steep: one corner two levels up', () => {
      const r = slopeOf(4, 3, 3, 2);
      expect(r.slope & Slope.Steep).toBe(Slope.Steep);
      expect(r.minH).toBe(2);
    });
  });
});
