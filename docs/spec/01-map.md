# Spec 01 — Map & tile array

Upstream: ref/openttd @ 15.3 (`14ec60f2`). Canonical after write; do not re-read C++.

## Constants

| Const | Value | Source |
|---|---|---|
| MIN_MAP_SIZE_BITS | 6 | map_type.h:37 |
| MAX_MAP_SIZE_BITS | 12 | map_type.h:38 |
| MIN_MAP_SIZE | 64 | map_type.h:39 |
| MAX_MAP_SIZE | 4096 | map_type.h:40 |
| TILE_SIZE | 16 | tile_type.h:15 |
| TILE_HEIGHT | 8 | tile_type.h:18 |
| MAX_TILE_HEIGHT | 255 | tile_type.h:24 |
| MIN_MAP_HEIGHT_LIMIT | 15 | tile_type.h:29 |

## Tile storage (map_func.h:32-52, landscape_grid.html)

Per tile, parallel arrays (SoA in TS; upstream is AoS structs):

- `type` u8 — tile class bits 4..7, bridge bits 2..3, tropic zone bits 0..1
- `height` u8 — height of **north** corner
- `m1` u8 — ownership
- `m2` u16 — town/industry/station indices
- `m3` u8, `m4` u8, `m5` u8 — general purpose
- `m6` u8 — general purpose, `m7` u8 — newgrf, `m8` u16 — general purpose

TileType (tile_type.h:47-59): MP_CLEAR=0, MP_RAILWAY=1, MP_ROAD=2, MP_HOUSE=3, MP_TREES=4, MP_STATION=5, MP_WATER=6, MP_VOID=7, MP_INDUSTRY=8, MP_TUNNELBRIDGE=9, MP_OBJECT=10. Stored in `type` bits 4..7 (`GetTileType` = `type >> 4`).

## Geometry

- Map sizes power of 2 per axis, 64..4096 (map.cpp:37-61). `log_x = FindFirstBit(size_x)`; `size = size_x*size_y`; `tile_mask = size-1`.
- `TileXY(x, y) = (y << log_x) + x` (map_func.h). `TileX(t) = t & (size_x-1)`; `TileY(t) = t >> log_x`.
- Axes: X along NE edge, Y along SE edge (screen-iso: +X = toward SW-bottom-left, +Y = toward SE-bottom-right). North corner of tile (x,y) is at grid point (x,y); west=(x+1,y), east=(x,y+1), south=(x+1,y+1) — tile_map.cpp:55-68.

## Slopes (slope_type.h, tile_map.cpp:23-48)

Slope bits: SLOPE_W=1, SLOPE_S=2, SLOPE_E=4, SLOPE_N=8, SLOPE_STEEP=16.
Algorithm GetTileSlopeGivenHeight(hN,hW,hE,hS):
```
hmin = min(all four)
r = 0
if hN>hmin r|=SLOPE_N; if hW>hmin r|=SLOPE_W; if hE>hmin r|=SLOPE_E; if hS>hmin r|=SLOPE_S
if max-min == 2: r |= SLOPE_STEEP
return (r, hmin)
```
Invariant: neighbor corners differ ≤1; max corner-vs-min diff ≤2, only one corner at +2 (steep).

## Freeform edges

Default on (`construction.freeform_edges`, def=true, world_settings.ini): row y=0 and column x=0 are MP_VOID; playable area starts at (1,1). South/east map edge tiles (x=size_x-1 or y=size_y-1) also void (upstream MakeVoid on borders in genworld). Corner heights beyond edge read 0.
