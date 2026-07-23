/**
 * UI-I2 click-object→window: map a viewport-picked tile to the object-view
 * window it should open. OTTD routes a left-click on a station/town/industry
 * tile to that object's window (station_gui/town_gui/industry_gui). We key off
 * the tile type + the id the sim stores in `m2` (getStationId / getHouseTownId /
 * industry id), keeping the type→kind decision a pure, testable function.
 */

import { TileType } from '../sim/map';
import type { GameMap } from '../sim/map';
import { getStationId } from '../sim/station';
import { getHouseTownId } from '../sim/town';

export type PickKind = 'station' | 'town' | 'industry';

export interface PickedObject {
  kind: PickKind;
  id: number;
}

/** The object-window kind a tile of this type opens, or null (no view). */
export function pickKindForTileType(type: TileType): PickKind | null {
  switch (type) {
    case TileType.Station:
      return 'station';
    case TileType.House:
      return 'town';
    case TileType.Industry:
      return 'industry';
    default:
      return null;
  }
}

/**
 * Resolve the object under a tile (station platform / town house / industry
 * footprint), or null for terrain/rail/road/water. The id is read from the
 * sim's per-tile `m2` field via the subsystem accessors.
 */
export function objectAtTile(map: GameMap, tile: number): PickedObject | null {
  const kind = pickKindForTileType(map.getTileType(tile));
  if (!kind) return null;
  const id =
    kind === 'station'
      ? getStationId(map, tile)
      : kind === 'town'
        ? getHouseTownId(map, tile)
        : map.m2[tile]!; // industry id (industry.ts makeIndustryTile)
  return { kind, id };
}
