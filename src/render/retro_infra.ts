/**
 * Retro-tier infrastructure sprite selection (V1b, spec 40) — the pure,
 * three.js-free half of ground-infrastructure rendering. Given a tile's sim
 * state, each function returns the OpenGFX sprite id(s) upstream would draw,
 * tagged `ground` (flat quad on the tile plane) or `billboard` (upright,
 * camera-facing, like V1a's trees/houses).
 *
 * Every constant and index table below is transcribed from upstream OpenTTD 15.3
 * (`ref/openttd`, commit 14ec60f2) with `file:line` cites — see spec 40. Nothing
 * here is from memory.
 */

/** A single sprite to draw for a tile, plus how it's oriented in the 3D scene. */
export interface InfraPiece {
  spriteId: number;
  /** `ground` = flat 1×1 tile quad; `billboard` = upright, camera-facing. */
  kind: 'ground' | 'billboard';
}

// --- Rail (sprites.h:390-401, table/railtypes.h:24-29) --------------------

/** `SPR_RAIL_TRACK_Y` — `base_sprites.track_y` for every default railtype. */
export const SPR_RAIL_TRACK_Y = 1011;
/** `SPR_RAIL_TRACK_X`. */
export const SPR_RAIL_TRACK_X = 1012;
/** `SPR_RAIL_TRACK_BASE` — `base_sprites.ground` (junction sprites). */
export const SPR_RAIL_TRACK_BASE = 1018;
/** `SPR_RAIL_TRACK_N_S` — `base_sprites.track_ns` (HORZ/VERT double-track). */
export const SPR_RAIL_TRACK_N_S = 1035;
/** `SPR_RAIL_SNOW_OFFSET` — sprites.h:384. */
export const SPR_RAIL_SNOW_OFFSET = 26;

/**
 * `_track_sloped_sprites` — rail_cmd.cpp:179-184. Indexed by `Slope - 1`;
 * a `0` entry means "no sloped-track sprite for this slope" (the two valley
 * slopes 5 and 10), where upstream falls back to the flat sprite.
 */
export const TRACK_SLOPED_SPRITES: readonly number[] = [
  14, 15, 22, 13, 0, 21, 17, 12, 23, 0, 18, 20, 19, 16,
];

/**
 * `TrackBits` — track_type.h:34-45, `1U << Track` with `TRACK_X=0, Y=1, UPPER=2,
 * LOWER=3, LEFT=4, RIGHT=5` (track_type.h:19-27). Mirrors `sim/rail.ts`'s enum.
 */
const TRACK_BIT_X = 1; // 1 << 0
const TRACK_BIT_Y = 2; // 1 << 1
const TRACK_BIT_UPPER = 4; // 1 << 2
const TRACK_BIT_LOWER = 8; // 1 << 3
const TRACK_BIT_LEFT = 16; // 1 << 4
const TRACK_BIT_RIGHT = 32; // 1 << 5
const TRACK_BIT_CROSS = TRACK_BIT_X | TRACK_BIT_Y; // 3
const TRACK_BIT_HORZ = TRACK_BIT_UPPER | TRACK_BIT_LOWER; // 12
const TRACK_BIT_VERT = TRACK_BIT_LEFT | TRACK_BIT_RIGHT; // 48

/** `TRACK_BIT_3WAY_*` junction "arrow" masks — track_type.h:46-49. */
const TRACK_BIT_3WAY_NE = TRACK_BIT_X | TRACK_BIT_UPPER | TRACK_BIT_RIGHT; // 37
const TRACK_BIT_3WAY_SE = TRACK_BIT_Y | TRACK_BIT_LOWER | TRACK_BIT_RIGHT; // 42
const TRACK_BIT_3WAY_SW = TRACK_BIT_X | TRACK_BIT_LOWER | TRACK_BIT_LEFT; // 25
const TRACK_BIT_3WAY_NW = TRACK_BIT_Y | TRACK_BIT_UPPER | TRACK_BIT_LEFT; // 22

/**
 * `GetJunctionGroundSpriteOffset` — rail_cmd.cpp:2224-2234. Which corner of a
 * 3+-track junction tile is left open: 0 = NE, 1 = SW, 2 = NW, 3 = SE, 4 = none
 * (all four covered).
 */
export function junctionGroundOffset(bits: number): number {
  // Upstream tests the four `TRACK_BIT_3WAY_*` "arrow" masks (track_type.h:46-49);
  // the first direction with *no* track reaching it names the open corner.
  if ((bits & TRACK_BIT_3WAY_NE) === 0) return 0;
  if ((bits & TRACK_BIT_3WAY_SW) === 0) return 1;
  if ((bits & TRACK_BIT_3WAY_NW) === 0) return 2;
  if ((bits & TRACK_BIT_3WAY_SE) === 0) return 3;
  return 4;
}

/**
 * Ground sprite for a plain-rail tile — rail_cmd.cpp:2291-2318.
 * `slope` is our `Slope` enum value (0 = flat); `snow` adds the snow offset.
 */
export function railTrackSprite(bits: number, slope: number, snow = false): number {
  let image: number;
  if (slope !== 0) {
    const off = TRACK_SLOPED_SPRITES[slope - 1] ?? 0;
    // A 0 entry has no sloped art — fall through to the flat selection.
    if (off !== 0) {
      image = off + SPR_RAIL_TRACK_Y;
      return snow ? image + SPR_RAIL_SNOW_OFFSET : image;
    }
  }
  switch (bits) {
    case TRACK_BIT_Y: image = SPR_RAIL_TRACK_Y + 0; break;
    case TRACK_BIT_X: image = SPR_RAIL_TRACK_Y + 1; break;
    case TRACK_BIT_UPPER: image = SPR_RAIL_TRACK_Y + 2; break;
    case TRACK_BIT_LOWER: image = SPR_RAIL_TRACK_Y + 3; break;
    case TRACK_BIT_RIGHT: image = SPR_RAIL_TRACK_Y + 4; break;
    case TRACK_BIT_LEFT: image = SPR_RAIL_TRACK_Y + 5; break;
    case TRACK_BIT_CROSS: image = SPR_RAIL_TRACK_Y + 6; break;
    case TRACK_BIT_HORZ: image = SPR_RAIL_TRACK_N_S + 0; break;
    case TRACK_BIT_VERT: image = SPR_RAIL_TRACK_N_S + 1; break;
    default: image = SPR_RAIL_TRACK_BASE + junctionGroundOffset(bits); break;
  }
  return snow ? image + SPR_RAIL_SNOW_OFFSET : image;
}

// --- Rail depot (table/track_land.h:31-36, sprites.h:402-407) -------------

/** `SPR_FLAT_GRASS_TILE` — sprites.h:603. */
export const SPR_FLAT_GRASS_TILE = 3981;

/**
 * `_depot_gfx_table` — table/track_land.h:31-36. Ground sprite + upright
 * building sprites per `DiagDirection` (NE=0, SE=1, SW=2, NW=3 —
 * direction_type.h:80).
 */
const RAIL_DEPOT_TABLE: readonly { ground: number; building: readonly number[] }[] = [
  { ground: SPR_FLAT_GRASS_TILE, building: [1067] }, // NE
  { ground: SPR_RAIL_TRACK_Y, building: [1063, 1064] }, // SE
  { ground: SPR_RAIL_TRACK_X, building: [1065, 1066] }, // SW
  { ground: SPR_FLAT_GRASS_TILE, building: [1068] }, // NW
];

export function railDepotPieces(dir: number): InfraPiece[] {
  const e = RAIL_DEPOT_TABLE[dir & 3]!;
  return [
    { spriteId: e.ground, kind: 'ground' },
    ...e.building.map((spriteId): InfraPiece => ({ spriteId, kind: 'billboard' })),
  ];
}

// --- Road (sprites.h:588-594, road_cmd.cpp:1323-1342) ---------------------

/** `SPR_ROAD_Y` — the paved-roadside flat base. */
export const SPR_ROAD_Y = 1332;
/** `SPR_ROAD_Y_SNOW`(1351) − `SPR_ROAD_Y`(1332) — road_cmd.cpp:1575-1592. */
export const SPR_ROAD_SNOW_OFFSET = 19;

/**
 * Flat-tile offsets by `RoadBits` mask (0..15) — `GetRoadSpriteOffset`,
 * road_cmd.cpp:1323-1342.
 */
export const ROAD_FLAT_OFFSETS: readonly number[] = [
  0, 18, 17, 7, 16, 0, 10, 5, 15, 8, 1, 4, 9, 3, 6, 2,
];

/** Sloped-tile offsets by `DiagDirection` — NE=11, SE=12, SW=13, NW=14. */
export const ROAD_SLOPED_OFFSETS: readonly number[] = [11, 12, 13, 14];

/**
 * Ground sprite for a road tile — road_cmd.cpp:1323-1342 + 1575-1592.
 * `slopeDir` is the sloped-road direction (`DiagDirection`) or `null` when flat.
 */
export function roadSprite(bits: number, slopeDir: number | null, snow = false): number {
  const off = slopeDir === null
    ? ROAD_FLAT_OFFSETS[bits & 15]!
    : ROAD_SLOPED_OFFSETS[slopeDir & 3]!;
  const image = SPR_ROAD_Y + off;
  return snow ? image + SPR_ROAD_SNOW_OFFSET : image;
}

/** `SPR_ROAD_DEPOT` — sprites.h:594. */
export const SPR_ROAD_DEPOT = 1408;
/** Road-depot ground sprite `0xA4A` (upstream reuses the airport apron). */
export const SPR_ROAD_DEPOT_GROUND = 2634;

/**
 * `_road_depot` — table/road_land.h:12-35. Roof pieces off `SPR_ROAD_DEPOT`:
 * NE = +4, SE = +0,+1, SW = +2,+3, NW = +5.
 */
const ROAD_DEPOT_ROOF: readonly (readonly number[])[] = [
  [4], // NE -> 1412
  [0, 1], // SE -> 1408, 1409
  [2, 3], // SW -> 1410, 1411
  [5], // NW -> 1413
];

export function roadDepotPieces(dir: number): InfraPiece[] {
  return [
    { spriteId: SPR_ROAD_DEPOT_GROUND, kind: 'ground' },
    ...ROAD_DEPOT_ROOF[dir & 3]!.map((o): InfraPiece => ({ spriteId: SPR_ROAD_DEPOT + o, kind: 'billboard' })),
  ];
}

// --- Rail station (sprites.h:408-425, table/station_land.h:683-692) -------

/** `SPR_RAIL_PLATFORM_Y_FRONT` — sprites.h:408. */
export const SPR_RAIL_PLATFORM_Y_FRONT = 1069;
/** `SPR_RAIL_PLATFORM_X_REAR`. */
export const SPR_RAIL_PLATFORM_X_REAR = 1070;
/** `SPR_RAIL_PLATFORM_Y_REAR`. */
export const SPR_RAIL_PLATFORM_Y_REAR = 1071;
/** `SPR_RAIL_PLATFORM_X_FRONT`. */
export const SPR_RAIL_PLATFORM_X_FRONT = 1072;
/** `SPR_RAIL_PLATFORM_BUILDING_X`. */
export const SPR_RAIL_PLATFORM_BUILDING_X = 1073;
/** `SPR_RAIL_PLATFORM_BUILDING_Y`. */
export const SPR_RAIL_PLATFORM_BUILDING_Y = 1074;

/**
 * `_station_display_datas_rail` gfx 0-3 — table/station_land.h:683-692. Even
 * gfx = X axis, odd = Y; 0/1 plain platform, 2/3 with the station building.
 * Roofed variants (gfx 4-7) need per-tile layout state our sim doesn't model
 * yet (spec 40 §4 — V1c).
 */
export function railStationPieces(axis: number, hasBuilding: boolean): InfraPiece[] {
  const xAxis = (axis & 1) === 0;
  const ground = xAxis ? SPR_RAIL_TRACK_X : SPR_RAIL_TRACK_Y;
  const front = xAxis ? SPR_RAIL_PLATFORM_X_FRONT : SPR_RAIL_PLATFORM_Y_FRONT;
  const rear = hasBuilding
    ? (xAxis ? SPR_RAIL_PLATFORM_BUILDING_X : SPR_RAIL_PLATFORM_BUILDING_Y)
    : (xAxis ? SPR_RAIL_PLATFORM_X_REAR : SPR_RAIL_PLATFORM_Y_REAR);
  return [
    { spriteId: ground, kind: 'ground' },
    { spriteId: rear, kind: 'billboard' },
    { spriteId: front, kind: 'billboard' },
  ];
}

// --- Tunnel (sprites.h:682-685, tunnelbridge_cmd.cpp:1339-1356) -----------

/** `SPR_TUNNEL_ENTRY_REAR_RAIL` — sprites.h:682. */
export const SPR_TUNNEL_ENTRY_REAR_RAIL = 2365;
/** `SPR_TUNNEL_ENTRY_REAR_ROAD` — sprites.h:685. */
export const SPR_TUNNEL_ENTRY_REAR_ROAD = 2389;
/** Snow/desert tunnel offset (no railtype overlay) — tunnelbridge_cmd.cpp:1345. */
export const TUNNEL_SNOW_OFFSET = 32;

/**
 * Tunnel portal pieces — tunnelbridge_cmd.cpp:1339-1356 + 1440.
 * `image = base (+32 snow) + dir*2`; `image` = rear/portal, `image + 1` = front.
 */
export function tunnelPieces(dir: number, road: boolean, snow = false): InfraPiece[] {
  let image = road ? SPR_TUNNEL_ENTRY_REAR_ROAD : SPR_TUNNEL_ENTRY_REAR_RAIL;
  if (snow) image += TUNNEL_SNOW_OFFSET;
  image += (dir & 3) * 2;
  return [
    { spriteId: image, kind: 'billboard' },
    { spriteId: image + 1, kind: 'billboard' },
  ];
}

// --- Bridges (table/bridge_land.h, sprites.h:696-724 + 882-967) -----------

/**
 * Wooden-bridge head span — `_bridge_sprite_table_wood_heads`,
 * bridge_land.h:347-356, sprite ids sprites.h:709-724. Layout per the file's
 * own doc comment (bridge_land.h:22-30), groups of eight:
 * `[X north flat, Y north flat, X south flat, Y south flat,
 *   X north sloped, Y north sloped, X south sloped, Y south sloped]`
 * repeated for rail (offset 0) and road (offset 8).
 */
export const BRIDGE_WOOD_HEADS: readonly number[] = [
  // rail — bridge_land.h:348-349, in the file's own row order
  2542, 2541, 2544, 2543, // RAIL_X_SLOPE_UP, RAIL_Y_SLOPE_UP, RAIL_X_SLOPE_DOWN, RAIL_Y_SLOPE_DOWN
  2538, 2537, 2539, 2540, // RAIL_RAMP_X_DOWN, RAMP_Y_DOWN, RAMP_X_UP, RAMP_Y_UP
  // road — bridge_land.h:350-351
  2534, 2533, 2536, 2535, // ROAD_X_SLOPE_UP, Y_SLOPE_UP, X_SLOPE_DOWN, Y_SLOPE_DOWN
  2530, 2529, 2531, 2532, // ROAD_RAMP_X_DOWN, RAMP_Y_DOWN, RAMP_X_UP, RAMP_Y_UP
];

/**
 * Generic/concrete head span — `_bridge_sprite_table_concrete_heads`,
 * bridge_land.h:369-378, sprite ids sprites.h:952-967. Same 8-group layout.
 */
export const BRIDGE_GENERIC_HEADS: readonly number[] = [
  // rail — bridge_land.h:370-371, in the file's own row order
  2438, 2440, 2437, 2439, // RAIL_X_SLOPE_UP, Y_SLOPE_UP, X_SLOPE_DOWN, Y_SLOPE_DOWN
  2442, 2444, 2441, 2443, // RAIL_RAMP_X_DOWN, RAMP_Y_DOWN, RAMP_X_UP, RAMP_Y_UP
  // road — bridge_land.h:372-373
  2446, 2448, 2445, 2447, // ROAD_X_SLOPE_UP, Y_SLOPE_UP, X_SLOPE_DOWN, Y_SLOPE_DOWN
  2450, 2452, 2449, 2451, // ROAD_RAMP_X_DOWN, RAMP_Y_DOWN, RAMP_X_UP, RAMP_Y_UP
];

/** Wooden middle deck — bridge_land.h:336-344 / sprites.h:696-703. */
export const BRIDGE_WOOD_MIDDLE: readonly { deck: number; front: number; pillar: number }[] = [
  { deck: 2546, front: 2550, pillar: 2552 }, // rail X
  { deck: 2545, front: 2549, pillar: 2551 }, // rail Y
  { deck: 2548, front: 2550, pillar: 2552 }, // road X
  { deck: 2547, front: 2549, pillar: 2551 }, // road Y
];

/** Concrete middle deck — bridge_land.h:358-366 / sprites.h:882-889. */
export const BRIDGE_CONCRETE_MIDDLE: readonly { deck: number; front: number; pillar: number }[] = [
  { deck: 2493, front: 2497, pillar: 2505 }, // rail X
  { deck: 2494, front: 2498, pillar: 2506 }, // rail Y
  { deck: 2495, front: 2497, pillar: 2505 }, // road X
  { deck: 2496, front: 2498, pillar: 2506 }, // road Y
];

/**
 * `GetBridgeRampDirectionBaseOffset` — tunnelbridge_cmd.cpp:187-192. Bridge
 * ramps are ordered SW, SE, NE, NW in the sprite table, *not* the
 * `DiagDirection` order NE, SE, SW, NW — hence the remap, not an identity.
 */
export const BRIDGE_RAMP_DIR_OFFSETS: readonly number[] = [2, 1, 0, 3];

/**
 * Ramp sprite id: `rampDirectionBaseOffset(dir)` + `4` when the head sits on a
 * slope (tunnelbridge_cmd.cpp:1459) + `8` for road vs rail (`:173-180`, road's
 * `GetBridgeSpriteTableBaseOffset` is a flat 8; rail uses the railtype's
 * `bridge_offset`, which is 0 for both default rail types).
 */
export function bridgeRampSpriteId(bridgeType: number, dir: number, road: boolean, sloped: boolean): number {
  const table = bridgeType === 0 ? BRIDGE_WOOD_HEADS : BRIDGE_GENERIC_HEADS;
  const idx = BRIDGE_RAMP_DIR_OFFSETS[dir & 3]! + (sloped ? 4 : 0) + (road ? 8 : 0);
  return table[idx]!;
}

export function bridgeRampPieces(bridgeType: number, dir: number, road: boolean, sloped: boolean): InfraPiece[] {
  return [{ spriteId: bridgeRampSpriteId(bridgeType, dir, road, sloped), kind: 'billboard' }];
}

/**
 * Middle-section pieces — `GetBridgeMiddleAxisBaseOffset` (X=0, Y=4,
 * tunnelbridge_cmd.cpp:199-202) + the 3-entry span (deck / front / pillar,
 * `:1641-1657`). We draw the deck as a ground quad and the front structure as
 * a billboard; pillars are left to V1c (they need the bridge's height above the
 * terrain, which the sim stores per-ramp, not per-middle-tile).
 */
export function bridgeMiddlePieces(bridgeType: number, axis: number, road: boolean): InfraPiece[] {
  const table = bridgeType === 0 ? BRIDGE_WOOD_MIDDLE : BRIDGE_CONCRETE_MIDDLE;
  const e = table[(road ? 2 : 0) + (axis & 1)]!;
  return [
    { spriteId: e.deck, kind: 'ground' },
    { spriteId: e.front, kind: 'billboard' },
  ];
}
