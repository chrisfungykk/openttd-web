# Spec 40 — Retro-tier infrastructure sprite selection (V1b)

Pinned upstream: OpenTTD 15.3, commit `14ec60f2` (PROVENANCE.md). This spec covers
**which sprite id** the retro tier draws for a rail / road / station / depot /
tunnel / bridge tile. Rendering mechanics (atlas packing, instanced quads, palette
remap, billboard orientation) are spec 39; this spec is purely the *selection
tables and index arithmetic*.

Ground infrastructure differs from V1a's trees/houses in one important way: it is
**flat tile art**, not a standing billboard. Upstream draws these sprites as the
tile's *ground* sprite in a fixed isometric projection. In our 3D scene we draw
them as a horizontal (ground-plane) quad of exactly 1×1 world tile, at the tile's
`minH` height — not a camera-facing billboard. Only the *superstructure* pieces
(depot buildings, station buildings/roofs, bridge heads) stand up as billboards.

## 1. Rail track

Base sprite constants — `src/table/sprites.h:390-401`:

| Constant | Value |
|---|---|
| `SPR_RAIL_SINGLE_X` | 1005 |
| `SPR_RAIL_SINGLE_Y` | 1006 |
| `SPR_RAIL_SINGLE_NORTH` | 1007 |
| `SPR_RAIL_SINGLE_SOUTH` | 1008 |
| `SPR_RAIL_SINGLE_EAST` | 1009 |
| `SPR_RAIL_SINGLE_WEST` | 1010 |
| `SPR_RAIL_TRACK_Y` | 1011 |
| `SPR_RAIL_TRACK_X` | 1012 |
| `SPR_RAIL_TRACK_BASE` | 1018 |
| `SPR_RAIL_TRACK_N_S` | 1035 |
| `SPR_RAIL_SNOW_OFFSET` | 26 (`sprites.h:384`) |

`RailTypeInfo::base_sprites` (`rail.h:121-134`) holds these per railtype; the
default railtypes (`table/railtypes.h:24-29`) all map `track_y` =
`SPR_RAIL_TRACK_Y` (1011), `track_ns` = `SPR_RAIL_TRACK_N_S` (1035), `ground` =
`SPR_RAIL_TRACK_BASE` (1018). **We use the default (rail) base for every railtype**
— monorail/maglev have their own bases upstream but the OpenGFX base set numbers
them separately and V1b only needs correct *piece geometry*; railtype-specific
bases are a V1c follow-up (noted in PROGRESS).

Flat-ground selection by `TrackBits` — `rail_cmd.cpp:2294-2313`:

```
TRACK_BIT_Y     (0x02) -> track_y + 0    = 1011
TRACK_BIT_X     (0x01) -> track_y + 1    = 1012
TRACK_BIT_UPPER (0x04) -> track_y + 2    = 1013
TRACK_BIT_LOWER (0x08) -> track_y + 3    = 1014
TRACK_BIT_RIGHT (0x10) -> track_y + 4    = 1015
TRACK_BIT_LEFT  (0x20) -> track_y + 5    = 1016
TRACK_BIT_CROSS (0x03) -> track_y + 6    = 1017
TRACK_BIT_HORZ  (0x0C) -> track_ns + 0   = 1035
TRACK_BIT_VERT  (0x30) -> track_ns + 1   = 1036
default (junction, 3+ tracks)
                       -> ground + GetJunctionGroundSpriteOffset(track)
```

`GetJunctionGroundSpriteOffset` — `rail_cmd.cpp:2224-2234` — returns the "which
corner is open" offset 0..4: `0` = NE corner open, `1` = SW open, `2` = NW open,
`3` = SE open, `4` = all four covered. For junction tiles upstream *also* draws
the individual `single_x/y/n/s/e/w` overlays on top; V1b draws the ground offset
only (single-track overlays = V1c, same reason as railtype bases).

Sloped ground — `rail_cmd.cpp:2291`, table `rail_cmd.cpp:179-184`:

```
image = _track_sloped_sprites[tileh - 1] + track_y
_track_sloped_sprites[14] = {14,15,22,13, 0,21,17,12, 23,0,18,20, 19,16}
```

Index is `Slope - 1`; entries `0` mean "no sloped-track sprite for this slope"
(slopes 5 and 10 — the two "valley" slopes — where upstream falls back to flat).

Snow/desert: `image += rti->snow_offset` (26) — `rail_cmd.cpp:2318`. V1b applies
this when the tile is above the snow line, matching the terrain tier.

## 2. Rail depot

`_depot_gfx_table[DiagDirection]` — `table/track_land.h:31-36`, sprite bases
`sprites.h:402-407`. `DIAGDIR_NE=0, SE=1, SW=2, NW=3` (`direction_type.h:80`):

| Dir | Ground sprite | Building sprites |
|---|---|---|
| NE (0) | `SPR_FLAT_GRASS_TILE` 3981 | 1067 |
| SE (1) | `SPR_RAIL_TRACK_Y` 1011 | 1063, 1064 |
| SW (2) | `SPR_RAIL_TRACK_X` 1012 | 1065, 1066 |
| NW (3) | `SPR_FLAT_GRASS_TILE` 3981 | 1068 |

Ground sprite = flat ground quad; building sprites = upright billboards.

## 3. Road

Bases — `sprites.h:588-594`: `SPR_ROAD_Y` = 1332, `SPR_ROAD_X` = 1333,
`SPR_ROAD_SLOPE_START` = 1343, `SPR_ROAD_Y_SNOW` = 1351, `SPR_ROAD_DEPOT` = 1408.

`GetRoadSpriteOffset(Slope, RoadBits)` — `road_cmd.cpp:1323-1342`:

```
flat: _road_flat_offsets[16] = {0,18,17,7, 16,0,10,5, 15,8,1,4, 9,3,6,2}
      // indexed directly by the RoadBits bitmask 0..15
sloped: NE -> 11, SE -> 12, SW -> 13, NW -> 14
```

Ground sprite = `SPR_ROAD_Y + offset` for the *paved* roadside; `+19` more for
snow/desert (`SPR_ROAD_Y_SNOW` 1351 = 1332 + 19) — `road_cmd.cpp:1575-1592`.

Road depot — `_road_depot[DiagDirection]`, `table/road_land.h:12-35`: ground =
`0xA4A` = 2634 for all four directions (upstream reuses the airport-apron sprite);
roof pieces = `SPR_ROAD_DEPOT`(1408) + `{0,1}` SE, `{2,3}` SW, `{4}` NE, `{5}` NW
— i.e. NE = 1412, SE = 1408+1409, SW = 1410+1411, NW = 1413.

## 4. Rail station

Bases — `sprites.h:408-425`: `SPR_RAIL_PLATFORM_Y_FRONT` = 1069, `X_REAR` = 1070,
`Y_REAR` = 1071, `X_FRONT` = 1072, `BUILDING_X` = 1073, `BUILDING_Y` = 1074,
`PILLARS_Y_FRONT` = 1075, `PILLARS_X_REAR` = 1076, `PILLARS_Y_REAR` = 1077,
`PILLARS_X_FRONT` = 1078.

Layout index = `GetStationGfx(tile) % 8` (`newgrf_act0_stations.cpp:75-76`), the
8 `_station_display_datas_rail` entries (`table/station_land.h:683-692`):

| gfx | Ground | Superstructure |
|---|---|---|
| 0 | `SPR_RAIL_TRACK_X` 1012 | X_REAR 1070 + X_FRONT 1072 |
| 1 | `SPR_RAIL_TRACK_Y` 1011 | Y_REAR 1071 + Y_FRONT 1069 |
| 2 | 1012 | BUILDING_X 1073 + X_FRONT 1072 |
| 3 | 1011 | BUILDING_Y 1074 + Y_FRONT 1069 |
| 4 | 1012 | pillars X (1076, 1078) + roof A |
| 5 | 1011 | pillars Y (1077, 1075) + roof A |
| 6 | 1012 | pillars X + roof B |
| 7 | 1011 | pillars Y + roof B |

Even gfx = X axis, odd = Y axis. Our sim stores only the axis (station.ts
`makeRailStation`/`makeRailWaypoint` write the axis in m5 bit 0), so V1b selects
gfx `0` (X) / `1` (Y) for plain platform tiles and `2` / `3` when the tile carries
the station's "building" flag; roofed variants 4-7 need per-tile layout state the
sim doesn't model yet (V1c / RUN S).

## 5. Tunnel

Bases — `sprites.h:682-685`: `SPR_TUNNEL_ENTRY_REAR_RAIL` = 2365, `_MONO` = 2373,
`_MAGLEV` = 2381, `_ROAD` = 2389 (8 apart).

Offset arithmetic — `tunnelbridge_cmd.cpp:1339-1356`:

```
image = base_sprites.tunnel               // rail 2365, road 2389
if snow/desert: image += 32               // (8 if a railtype overlay is active)
image += tunnelbridge_direction * 2       // NE=0,SE=1,SW=2,NW=3 -> +0,+2,+4,+6
// image     = rear/portal piece
// image + 1 = front piece  (tunnelbridge_cmd.cpp:1440)
```

## 6. Bridges

Bridge art is the deepest table upstream (13 bridge types × 7 pieces ×
32-entry spans, `table/bridge_land.h:719-733`, piece enum `bridge_type.h:22-29`:
`NORTH, SOUTH, INNER_NORTH, INNER_SOUTH, MIDDLE_ODD, MIDDLE_EVEN, HEAD`).

V1b ships the **head (ramp) sprite for the two bases the sim actually reaches** —
wooden (`_bridge_sprite_table_wood_heads`, `bridge_land.h:347-356`) and generic /
concrete (`_bridge_sprite_table_concrete_heads`, `bridge_land.h:369-378`) — plus
the **middle-section deck** for each. Head span layout, per the file's own doc
comment (`bridge_land.h:22-30`), is groups of eight:

```
0: X north flat   1: Y north flat   2: X south flat   3: Y south flat
4: X north sloped 5: Y north sloped 6: X south sloped 7: Y south sloped
```
repeated 4× for rail, road, monorail, maglev.

Index arithmetic — `tunnelbridge_cmd.cpp`:

```
ramp:   base = rampDirectionBaseOffset(dir)         // NE=0, SE=1, SW=2, NW=3
                                                    //  (:187-192)
               + (sloped head ? 4 : 0)              //  (:1459)
               + transportBaseOffset(transport)      // RAIL = rti->bridge_offset,
                                                    //  ROAD = 8  (:173-180)
middle: base = middleAxisBaseOffset(axis)           // X=0, Y=4  (:199-202)
               + transportBaseOffset(transport)
        span = 3 entries: [0] deck (behind vehicle),
                          [1] front structure, [2] pillars  (:1641-1657)
```

`bridge_offset` per default railtype (`table/railtypes.h:70-71,172-173,270-271,
368-369`): rail 0, electric 0, monorail 16, maglev 24.

Because the *full* 13-type table is ~500 lines of upstream data with no sim-side
consumer yet (our `getBridgeType` returns an index the sim writes but no bridge
art distinguishes), V1b renders every bridge with the **wooden** table when
`bridgeType === 0` and the **concrete/generic** table otherwise, and notes the
remaining 11 types as a V1c data-transcription task. This is a deliberate,
documented reduction — not a silent one.

## 7. Our implementation

`src/render/retro_infra.ts` (new, pure — no three.js): one exported function per
subsystem returning the sprite id(s) plus a `kind` telling the renderer whether
the piece is a **ground** quad (flat, on the tile plane) or a **billboard**
(upright, camera-facing):

```ts
type InfraPiece = { spriteId: number; kind: 'ground' | 'billboard' };
railTrackSprite(bits, slope, snow): number
railDepotPieces(dir): InfraPiece[]
roadSprites(bits, slope, snow): number
roadDepotPieces(dir): InfraPiece[]
railStationPieces(axis, hasBuilding): InfraPiece[]
tunnelPieces(dir, transport, snow): InfraPiece[]
bridgeRampPieces(bridgeType, dir, transport, sloped): InfraPiece[]
```

`src/render/retro.ts` gains a second collection pass (`infraPieces`) that walks
the map for these tile types and emits ground quads alongside the existing
upright billboards. Both share the same atlas pages and instanced-mesh machinery
from spec 39 — one atlas, two orientation classes (one `InstancedMesh` per
`page × kind`, since only billboards re-orient with the camera).

### 7.1 Ground-quad geometry: un-projecting the sprite

A ground sprite in OpenGFX is not a square texture — it's the **isometric
projection** of a tile: the painted content is a diamond inscribed in a 64×31
bitmap (2:1 squashed), with the bitmap's four corners transparent. Mapping that
onto an axis-aligned 1×1 quad paints only the inscribed diamond and leaves the
tile's own corners bare, which makes a straight road read as a row of
disconnected diagonal bars.

So the quad un-projects the sprite instead: side √2, rotated −90° about X (to lay
flat) then 45° about Y. That puts the sprite's *edge midpoints* — the diamond's
corners — exactly on the tile's corners, and stretching the 64×31 bitmap across a
square undoes the 2:1 squash. Ground quads also sit `0.02` above the terrain so
they win the depth test without z-fighting.

### 7.2 Rebuild on player construction

V1a built its atlas exactly once, lazily. That was fine when coverage was trees
and houses (which only change on sim ticks the 3D tier rebuilds for anyway), but
infrastructure appears mid-session when the player builds it. `RetroRenderer`
gained `rebuild()` (dispose meshes/materials, drop instance tracking, re-walk on
next build), wired into `main.ts` at the same two dirty signals the 3D-tier
renderers use: the `pendingRebuilds` queue and the town `buildVersion` counter.

### 7.3 Prerequisite bug: chunked-sprite framing

Implementing this surfaced a real defect in `src/render/grf_assets.ts`, not in the
selection tables: container-v2 sprites with the chunked flag (type bit `0x08`)
store their decompressed length as a `u32` **in the file**, after the offsets, and
the compressed stream begins 4 bytes later —
`src/spriteloader/grf.cpp:338-340`:

> "For chunked encoding we store the decompressed size in the file, otherwise we
> can calculate it from the image dimensions."

Our loader instead derived `decompSize` as `size - 10` and started the stream
immediately after the 10-byte mini-header, so **every chunked sprite failed to
decode**. OpenGFX stores all the ground infrastructure art chunked, so V1a's tier
had been silently finding plain sprites only (trees, houses decode fine) and
V1b's entire infrastructure layer came back empty until this was fixed. Regression
coverage: `test/render/grf_chunked.test.ts` (hand-built two-sprite container-v2
GRF, one plain + one chunked).
