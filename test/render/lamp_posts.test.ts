/**
 * G6b — streetlight-post placement (pure geometry, no three.js). A Normal road
 * tile on the edge of the road network gets one lamp (at the verge corner); a
 * road tile fully surrounded by road gets none; count is deterministic.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { makeRoadNormal, RoadBits } from '../../src/sim/road';
import { lampPostPlacements } from '../../src/render/road';

/** Lay a horizontal road strip of `len` tiles from (x0,y0). */
function roadStrip(map: GameMap, x0: number, y0: number, len: number): void {
  for (let i = 0; i < len; i++) {
    makeRoadNormal(map, map.tileXY(x0 + i, y0), RoadBits.NW | RoadBits.SW | RoadBits.SE | RoadBits.NE, 0);
  }
}

describe('G6b lamp-post placement', () => {
  it('places one lamp per edge road tile, none on plain land', () => {
    const map = new GameMap(64, 64);
    roadStrip(map, 10, 10, 3); // a 3-tile strip in open land
    const lamps = lampPostPlacements(map);
    // every tile in a thin strip has a non-road neighbour (N or S) → all 3 get a lamp
    expect(lamps.length).toBe(3);
    // lamps sit off-centre toward the verge, carrying the verge direction
    for (const l of lamps) {
      expect(Number.isInteger(l.x) || Number.isInteger(l.z)).toBe(false);
      expect(Math.abs(l.dx) + Math.abs(l.dz)).toBe(1); // a unit verge direction
    }
  });

  it('a road tile fully surrounded by road gets no lamp', () => {
    const map = new GameMap(64, 64);
    // 3×3 road block: the centre (21,21) has road on all 4 sides
    for (let y = 20; y < 23; y++) roadStrip(map, 20, y, 3);
    const lamps = lampPostPlacements(map);
    const centre = map.tileXY(21, 21);
    expect(lamps.some((l) => l.tile === centre)).toBe(false);
    // the 8 ring tiles each still have an outward verge
    expect(lamps.length).toBe(8);
  });

  it('non-road tiles never place a lamp', () => {
    const map = new GameMap(64, 64);
    map.setTileType(map.tileXY(5, 5), TileType.House);
    expect(lampPostPlacements(map).length).toBe(0);
  });
});
