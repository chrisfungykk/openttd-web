/**
 * G6a — shore-tile detection (pure geometry, no three.js). A water tile is a
 * shore tile iff an in-bounds orthogonal neighbour is land; interior water and
 * land tiles are not, and the map edge (void) does not induce foam.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { isShoreTile, shoreTiles } from '../../src/render/water';

function waterBlock(map: GameMap, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) map.setTileType(map.tileXY(x, y), TileType.Water);
  }
}

describe('G6a shore detection', () => {
  it('a water tile touching land is shore; interior water is not', () => {
    const map = new GameMap(64, 64);
    waterBlock(map, 10, 10, 3, 3); // 3×3 pond in a sea of clear land
    // centre (11,11): all four neighbours are water → not shore
    expect(isShoreTile(map, map.tileXY(11, 11))).toBe(false);
    // edge (10,11): west neighbour (9,11) is land → shore
    expect(isShoreTile(map, map.tileXY(10, 11))).toBe(true);
    // corner (10,10): land to the west + north → shore
    expect(isShoreTile(map, map.tileXY(10, 10))).toBe(true);
  });

  it('a land tile is never shore', () => {
    const map = new GameMap(64, 64);
    waterBlock(map, 10, 10, 3, 3);
    expect(isShoreTile(map, map.tileXY(5, 5))).toBe(false); // clear land
  });

  it('map-edge water with no land neighbour is not shore (void does not foam)', () => {
    const map = new GameMap(64, 64);
    // flood the whole left column: (0,y) neighbours are OOB west + water elsewhere
    for (let y = 0; y < 64; y++) map.setTileType(map.tileXY(0, y), TileType.Water);
    // (0,32): east neighbour (1,32) is land → shore
    expect(isShoreTile(map, map.tileXY(0, 32))).toBe(true);
    // make (1,32) water too → now (0,32) has only water + OOB neighbours → not shore
    map.setTileType(map.tileXY(1, 32), TileType.Water);
    expect(isShoreTile(map, map.tileXY(0, 32))).toBe(false);
  });

  it('shoreTiles enumerates the ring of a pond', () => {
    const map = new GameMap(64, 64);
    waterBlock(map, 20, 20, 3, 3);
    const shore = shoreTiles(map);
    // 3×3 pond: 8 outer tiles are shore, the centre is not
    expect(shore.length).toBe(8);
    expect(shore).not.toContain(map.tileXY(21, 21));
  });
});
