/**
 * G6c cont — terrain detail-tile enumeration (pure, no three.js). Rocks / fields
 * (ClearGround) and river-class water tiles are collected for their instanced
 * detail geometry; other tiles are excluded.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { WaterClass } from '../../src/sim/water';
import { groundDetailTiles } from '../../src/render/terrain_detail';

describe('G6c terrain detail tiles', () => {
  it('collects rocks, fields and river tiles; ignores grass/sea', () => {
    const map = new GameMap(64, 64);
    makeClear(map, map.tileXY(2, 2), ClearGround.Rocks, 3);
    makeClear(map, map.tileXY(3, 3), ClearGround.Fields, 3);
    makeClear(map, map.tileXY(4, 4), ClearGround.Grass, 3);
    // a river-class water tile
    const river = map.tileXY(5, 5);
    map.setTileType(river, TileType.Water);
    map.m1[river] = WaterClass.River << 5;
    // a sea-class water tile
    const sea = map.tileXY(6, 6);
    map.setTileType(sea, TileType.Water);
    map.m1[sea] = WaterClass.Sea << 5;

    const d = groundDetailTiles(map);
    expect(d.rocks).toContain(map.tileXY(2, 2));
    expect(d.fields).toContain(map.tileXY(3, 3));
    expect(d.rivers).toContain(river);
    expect(d.rocks).not.toContain(map.tileXY(4, 4)); // grass excluded
    expect(d.rivers).not.toContain(sea); // sea excluded
  });
});
