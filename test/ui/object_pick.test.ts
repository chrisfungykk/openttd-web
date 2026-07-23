/**
 * UI-I2 — click-object→window tile resolver. Pure mapping from a picked tile to
 * the object-view window it opens (station / town / industry), keyed off tile
 * type + the id the sim stores in m2.
 */

import { describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { makeRailStation } from '../../src/sim/station';
import { makeHouseTile } from '../../src/sim/town';
import { makeIndustryTile } from '../../src/sim/industry';
import { pickKindForTileType, objectAtTile } from '../../src/app/object_pick';

describe('UI-I2 objectAtTile', () => {
  it('maps tile types to the object-view kind', () => {
    expect(pickKindForTileType(TileType.Station)).toBe('station');
    expect(pickKindForTileType(TileType.House)).toBe('town');
    expect(pickKindForTileType(TileType.Industry)).toBe('industry');
    expect(pickKindForTileType(TileType.Clear)).toBeNull();
    expect(pickKindForTileType(TileType.Railway)).toBeNull();
    expect(pickKindForTileType(TileType.Water)).toBeNull();
  });

  it('resolves a station platform tile to its station id', () => {
    const map = new GameMap(64, 64);
    const t = map.tileXY(4, 4);
    makeRailStation(map, t, 7, 0, 0);
    expect(objectAtTile(map, t)).toEqual({ kind: 'station', id: 7 });
  });

  it('resolves a house tile to its town id', () => {
    const map = new GameMap(64, 64);
    const t = map.tileXY(5, 6);
    makeHouseTile(map, t, 3, 0);
    expect(objectAtTile(map, t)).toEqual({ kind: 'town', id: 3 });
  });

  it('resolves an industry tile to its industry id', () => {
    const map = new GameMap(64, 64);
    const t = map.tileXY(8, 8);
    makeIndustryTile(map, t, 12);
    expect(objectAtTile(map, t)).toEqual({ kind: 'industry', id: 12 });
  });

  it('returns null for plain terrain', () => {
    const map = new GameMap(64, 64);
    const t = map.tileXY(2, 2);
    map.setTileType(t, TileType.Clear);
    expect(objectAtTile(map, t)).toBeNull();
  });
});
