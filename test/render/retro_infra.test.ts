/**
 * V1b (spec 40) oracles — retro-tier infrastructure sprite selection. Expected
 * values are transcribed from upstream OpenTTD 15.3 (`ref/openttd`, commit
 * 14ec60f2): sprite ids from `table/sprites.h`, index arithmetic from
 * `rail_cmd.cpp` / `road_cmd.cpp` / `tunnelbridge_cmd.cpp`, tables from
 * `table/track_land.h` / `road_land.h` / `station_land.h` / `bridge_land.h`.
 */

import { describe, expect, it } from 'vitest';
import {
  railTrackSprite, junctionGroundOffset, railDepotPieces,
  roadSprite, roadDepotPieces, railStationPieces, tunnelPieces,
  bridgeRampSpriteId, bridgeMiddlePieces,
  TRACK_SLOPED_SPRITES, ROAD_FLAT_OFFSETS, BRIDGE_RAMP_DIR_OFFSETS,
  SPR_RAIL_TRACK_Y, SPR_RAIL_TRACK_N_S, SPR_RAIL_TRACK_BASE, SPR_RAIL_SNOW_OFFSET,
  SPR_ROAD_Y, SPR_ROAD_SNOW_OFFSET, SPR_FLAT_GRASS_TILE,
  SPR_TUNNEL_ENTRY_REAR_RAIL, SPR_TUNNEL_ENTRY_REAR_ROAD, TUNNEL_SNOW_OFFSET,
} from '../../src/render/retro_infra';
import { TrackBits } from '../../src/sim/rail';
import { RoadBits } from '../../src/sim/road';
import { Slope } from '../../src/sim/map';

describe('V1b rail track ground sprites (rail_cmd.cpp:2294-2313)', () => {
  it('each single/double TrackBits case picks its exact upstream sprite', () => {
    const flat = Slope.Flat;
    expect(railTrackSprite(TrackBits.Y, flat)).toBe(1011); // track_y + 0
    expect(railTrackSprite(TrackBits.X, flat)).toBe(1012); // + 1
    expect(railTrackSprite(TrackBits.Upper, flat)).toBe(1013); // + 2
    expect(railTrackSprite(TrackBits.Lower, flat)).toBe(1014); // + 3
    expect(railTrackSprite(TrackBits.Right, flat)).toBe(1015); // + 4
    expect(railTrackSprite(TrackBits.Left, flat)).toBe(1016); // + 5
    expect(railTrackSprite(TrackBits.Cross, flat)).toBe(1017); // + 6
    expect(railTrackSprite(TrackBits.Horz, flat)).toBe(SPR_RAIL_TRACK_N_S); // 1035
    expect(railTrackSprite(TrackBits.Vert, flat)).toBe(SPR_RAIL_TRACK_N_S + 1); // 1036
  });

  it('junctions fall back to the ground base + open-corner offset', () => {
    // TRACK_BIT_3WAY_NE = X|UPPER|RIGHT (track_type.h:46). A tile made only of
    // Y|LOWER|LEFT reaches none of those, so the NE corner is open -> offset 0.
    const noNE = TrackBits.Y | TrackBits.Lower | TrackBits.Left;
    expect(junctionGroundOffset(noNE)).toBe(0);
    expect(railTrackSprite(noNE, Slope.Flat)).toBe(SPR_RAIL_TRACK_BASE + 0);
    // All six pieces present -> every corner covered -> offset 4.
    expect(junctionGroundOffset(TrackBits.All)).toBe(4);
    expect(railTrackSprite(TrackBits.All, Slope.Flat)).toBe(SPR_RAIL_TRACK_BASE + 4);
  });

  it('each open corner maps to its upstream offset (3WAY masks, checked in order)', () => {
    // junctionGroundOffset tests NE, SW, NW, SE in that order and returns on the
    // first *unreached* direction, so each case here is the complement of that
    // direction's 3WAY arrow while still reaching the earlier-tested ones.
    // NE arrow = X|UPPER|RIGHT: a Y|LOWER|LEFT tile misses it entirely.
    expect(junctionGroundOffset(TrackBits.Y | TrackBits.Lower | TrackBits.Left)).toBe(0);
    // SW arrow = X|LOWER|LEFT: reach NE (via UPPER) but not SW.
    expect(junctionGroundOffset(TrackBits.Y | TrackBits.Upper | TrackBits.Right)).toBe(1);
    // NW arrow = Y|UPPER|LEFT: reach NE (X) and SW (X) but not NW.
    expect(junctionGroundOffset(TrackBits.X | TrackBits.Lower | TrackBits.Right)).toBe(2);
    // SE arrow = Y|LOWER|RIGHT: reach NE/SW/NW but not SE.
    expect(junctionGroundOffset(TrackBits.X | TrackBits.Upper | TrackBits.Left)).toBe(3);
  });

  it('sloped tiles use _track_sloped_sprites + track_y', () => {
    // Slope.W = 1 -> table[0] = 14 -> 1011 + 14 = 1025.
    expect(TRACK_SLOPED_SPRITES[0]).toBe(14);
    expect(railTrackSprite(TrackBits.X, Slope.W)).toBe(SPR_RAIL_TRACK_Y + 14);
    // Slope.W|E = 5 -> table[4] = 0 -> no sloped art, falls back to flat.
    expect(TRACK_SLOPED_SPRITES[4]).toBe(0);
    expect(railTrackSprite(TrackBits.X, Slope.W | Slope.E)).toBe(1012);
  });

  it('snow adds SPR_RAIL_SNOW_OFFSET (26)', () => {
    expect(SPR_RAIL_SNOW_OFFSET).toBe(26);
    expect(railTrackSprite(TrackBits.Y, Slope.Flat, true)).toBe(1011 + 26);
    expect(railTrackSprite(TrackBits.X, Slope.W, true)).toBe(1011 + 14 + 26);
  });
});

describe('V1b rail depot (table/track_land.h:31-36)', () => {
  it('each DiagDirection gets its upstream ground + building sprites', () => {
    // NE=0, SE=1, SW=2, NW=3 (direction_type.h:80).
    expect(railDepotPieces(0)).toEqual([
      { spriteId: SPR_FLAT_GRASS_TILE, kind: 'ground' },
      { spriteId: 1067, kind: 'billboard' },
    ]);
    expect(railDepotPieces(1)).toEqual([
      { spriteId: 1011, kind: 'ground' }, // SPR_RAIL_TRACK_Y
      { spriteId: 1063, kind: 'billboard' },
      { spriteId: 1064, kind: 'billboard' },
    ]);
    expect(railDepotPieces(2)).toEqual([
      { spriteId: 1012, kind: 'ground' }, // SPR_RAIL_TRACK_X
      { spriteId: 1065, kind: 'billboard' },
      { spriteId: 1066, kind: 'billboard' },
    ]);
    expect(railDepotPieces(3)[1]).toEqual({ spriteId: 1068, kind: 'billboard' });
  });
});

describe('V1b road ground sprites (road_cmd.cpp:1323-1342)', () => {
  it('the flat offset table matches upstream exactly', () => {
    expect([...ROAD_FLAT_OFFSETS]).toEqual([0, 18, 17, 7, 16, 0, 10, 5, 15, 8, 1, 4, 9, 3, 6, 2]);
  });

  it('each RoadBits mask resolves to SPR_ROAD_Y + its offset', () => {
    expect(roadSprite(RoadBits.X, null)).toBe(SPR_ROAD_Y + ROAD_FLAT_OFFSETS[RoadBits.X]!);
    expect(roadSprite(RoadBits.Y, null)).toBe(SPR_ROAD_Y + ROAD_FLAT_OFFSETS[RoadBits.Y]!);
    expect(roadSprite(RoadBits.All, null)).toBe(SPR_ROAD_Y + 2); // mask 15 -> offset 2
    expect(roadSprite(RoadBits.None, null)).toBe(SPR_ROAD_Y); // mask 0 -> offset 0
  });

  it('sloped roads use the DiagDirection offsets 11..14', () => {
    expect(roadSprite(RoadBits.X, 0)).toBe(SPR_ROAD_Y + 11); // NE
    expect(roadSprite(RoadBits.X, 1)).toBe(SPR_ROAD_Y + 12); // SE
    expect(roadSprite(RoadBits.X, 2)).toBe(SPR_ROAD_Y + 13); // SW
    expect(roadSprite(RoadBits.X, 3)).toBe(SPR_ROAD_Y + 14); // NW
  });

  it('snow adds 19 (SPR_ROAD_Y_SNOW 1351 - SPR_ROAD_Y 1332)', () => {
    expect(SPR_ROAD_SNOW_OFFSET).toBe(19);
    expect(roadSprite(RoadBits.X, null, true)).toBe(SPR_ROAD_Y + ROAD_FLAT_OFFSETS[RoadBits.X]! + 19);
  });

  it('road depot pieces match _road_depot (table/road_land.h:12-35)', () => {
    expect(railDepotPieces(0)[0]!.kind).toBe('ground');
    expect(roadDepotPieces(0).map((p) => p.spriteId)).toEqual([2634, 1412]); // NE
    expect(roadDepotPieces(1).map((p) => p.spriteId)).toEqual([2634, 1408, 1409]); // SE
    expect(roadDepotPieces(2).map((p) => p.spriteId)).toEqual([2634, 1410, 1411]); // SW
    expect(roadDepotPieces(3).map((p) => p.spriteId)).toEqual([2634, 1413]); // NW
  });
});

describe('V1b rail station (table/station_land.h:683-692)', () => {
  it('X axis (gfx 0/2) uses the X track ground + X platform pieces', () => {
    expect(railStationPieces(0, false).map((p) => p.spriteId)).toEqual([1012, 1070, 1072]);
    expect(railStationPieces(0, true).map((p) => p.spriteId)).toEqual([1012, 1073, 1072]);
  });

  it('Y axis (gfx 1/3) uses the Y track ground + Y platform pieces', () => {
    expect(railStationPieces(1, false).map((p) => p.spriteId)).toEqual([1011, 1071, 1069]);
    expect(railStationPieces(1, true).map((p) => p.spriteId)).toEqual([1011, 1074, 1069]);
  });

  it('only the track sprite is a ground quad', () => {
    const kinds = railStationPieces(0, false).map((p) => p.kind);
    expect(kinds).toEqual(['ground', 'billboard', 'billboard']);
  });
});

describe('V1b tunnel portals (tunnelbridge_cmd.cpp:1339-1356)', () => {
  it('rail portals step by 2 per DiagDirection with a +1 front piece', () => {
    for (const dir of [0, 1, 2, 3]) {
      const [rear, front] = tunnelPieces(dir, false);
      expect(rear!.spriteId).toBe(SPR_TUNNEL_ENTRY_REAR_RAIL + dir * 2);
      expect(front!.spriteId).toBe(rear!.spriteId + 1);
    }
  });

  it('road portals use their own base (2389)', () => {
    expect(tunnelPieces(2, true)[0]!.spriteId).toBe(SPR_TUNNEL_ENTRY_REAR_ROAD + 4);
  });

  it('snow adds 32', () => {
    expect(TUNNEL_SNOW_OFFSET).toBe(32);
    expect(tunnelPieces(0, false, true)[0]!.spriteId).toBe(SPR_TUNNEL_ENTRY_REAR_RAIL + 32);
  });

  it('both portal pieces stand up (no ground quad)', () => {
    expect(tunnelPieces(0, false).map((p) => p.kind)).toEqual(['billboard', 'billboard']);
  });
});

describe('V1b bridges (bridge_land.h + tunnelbridge_cmd.cpp:187-202)', () => {
  it('ramp direction offsets are the SW,SE,NE,NW remap, not identity', () => {
    // tunnelbridge_cmd.cpp:189-191 — "Bridge ramps are ordered SW, SE, NE, NW
    // instead of NE, SE, SW, NW."
    expect([...BRIDGE_RAMP_DIR_OFFSETS]).toEqual([2, 1, 0, 3]);
  });

  it('wooden ramps (bridgeType 0) resolve to the wood head span', () => {
    // dir NE (0) -> table index 2 -> RAIL_X_SLOPE_DOWN = 2544 (flat head).
    expect(bridgeRampSpriteId(0, 0, false, false)).toBe(2544);
    // sloped head adds 4 -> index 6 -> RAIL_RAMP_X_UP = 2539.
    expect(bridgeRampSpriteId(0, 0, false, true)).toBe(2539);
    // road adds 8 -> index 10 -> ROAD_X_SLOPE_DOWN = 2536.
    expect(bridgeRampSpriteId(0, 0, true, false)).toBe(2536);
  });

  it('non-wooden ramps use the generic/concrete head span', () => {
    expect(bridgeRampSpriteId(1, 0, false, false)).toBe(2437); // RAIL_X_SLOPE_DOWN
    expect(bridgeRampSpriteId(1, 3, false, false)).toBe(2439); // NW -> index 3
    expect(bridgeRampSpriteId(1, 0, true, false)).toBe(2445); // ROAD_X_SLOPE_DOWN
  });

  it('middle sections split into a ground deck + upright front structure', () => {
    const wood = bridgeMiddlePieces(0, 0, false); // wooden, X axis, rail
    expect(wood.map((p) => p.spriteId)).toEqual([2546, 2550]);
    expect(wood.map((p) => p.kind)).toEqual(['ground', 'billboard']);
    expect(bridgeMiddlePieces(0, 1, false).map((p) => p.spriteId)).toEqual([2545, 2549]); // Y
    expect(bridgeMiddlePieces(0, 0, true).map((p) => p.spriteId)).toEqual([2548, 2550]); // road X
    // concrete/generic
    expect(bridgeMiddlePieces(1, 0, false).map((p) => p.spriteId)).toEqual([2493, 2497]);
    expect(bridgeMiddlePieces(1, 1, true).map((p) => p.spriteId)).toEqual([2496, 2498]);
  });
});
