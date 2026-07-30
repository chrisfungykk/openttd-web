# Spec 41 — Retro-tier vehicles, industries, water (V1c)

Pinned upstream: OpenTTD 15.3, commit `14ec60f2` (PROVENANCE.md). Follows spec 39
(atlas / instanced quads / palette) and spec 40 (ground infrastructure). This spec
covers **which sprite id** the retro tier draws for a vehicle, an industry tile,
and a water/coast tile.

All four vehicle types share one shape: a per-`image_index` base sprite plus the
vehicle's `Direction` (0-7, `direction_type.h:24-34`). Our sim already carries a
`Direction` for trains (`TRACKDIR_TO_DIRECTION`, `trackdir.ts:51-54`) and for the
other three types.

## 1. Trains

`GetDefaultTrainSprite` — `train_cmd.cpp:482-486`:

```
sprite = ((direction + _engine_sprite_add[spritenum]) & _engine_sprite_and[spritenum])
         + _engine_sprite_base[spritenum]
```

`spritenum` is the engine's `image_index` (`RVI` macro arg `a`,
`table/engines.h:377,391`). The three parallel 74-entry tables live at
`table/train_sprites.h:10-64`:

- `_engine_sprite_base[74]` — first entry 2905, Kirby Paul Tank (engine 0,
  `image_index = 2`, `engines.h:420`) → 2921.
- `_engine_sprite_and[74]` — `7` means 8 distinct direction sprites; `3` means 4
  sprites with directions 4-7 reusing 0-3 mirrored
  (`train_sprites.h:23-24`).
- `_engine_sprite_add[74]` — non-zero (4) only for multihead engines, selecting
  the rear-unit sprite set.
- `_wagon_full_adder[74]` (`train_sprites.h:54`) — added when the wagon is at
  least half loaded (`cargo ≥ cargo_cap / 2`).

## 2. Road vehicles

`RoadVehicle::GetImage` — `roadveh_cmd.cpp:132-135`:

```
sprite = _roadveh_images[spritenum] + direction
if (cargo ≥ half capacity) sprite += _roadveh_full_adder[spritenum]
```

`_roadveh_images[63]` (`roadveh_cmd.cpp:45-54`, first entry `0xCD4` = 3284) and
`_roadveh_full_adder[63]` (`:56-65`). `direction` is added raw — 8-sprite spacing,
no mask. `image_index` per engine from `ROV` rows (`table/engines.h`,
`_orig_road_vehicle_info`, 88 rows).

## 3. Ships

`Ship::GetImage` — `ship_cmd.cpp:133-147`:

```
sprite = _ship_sprites[spritenum] + direction
```

`_ship_sprites = {0x0E5D, 0x0E55, 0x0E65, 0x0E6D}` = `{3677, 3669, 3685, 3693}`
(`ship_cmd.cpp:67`), 8 apart. `image_index` per ship from `SVI` rows (11 ships).

## 4. Aircraft

`Aircraft::GetImage` — `aircraft_cmd.cpp:172-185`:

```
sprite = _aircraft_sprite[spritenum] + direction
```

`_aircraft_sprite[26]` (`aircraft_cmd.cpp:89-97`, first entry `0x0EB5` = 3765),
8-sprite spacing. `image_index` per aircraft from `AVI` rows (41 aircraft).

Helicopter rotor — `GetRotorImage`, `aircraft_cmd.cpp:187-198`:
`sprite = SPR_ROTOR_STOPPED + state`, `SPR_ROTOR_STOPPED = 3901`
(`table/sprites.h:1006`), state 0 = stopped, 1-3 = spin frames → 3901-3904.

## 5. Industry tiles

`_industry_draw_tile_data` — `table/industry_land.h:51`, 700 entries
(`NEW_INDUSTRYTILEOFFSET = 175`, `industry_type.h:51`, × 4 for the animation
variants). Each row (`M` macro, `industry_land.h:48`) carries a **ground sprite**
and a **building sprite** (`0` = ground only), plus bounding box and palette.

Row index = `GetIndustryGfx(tile)` (`industry_map.h:137-141`). Which gfx id lands
on which tile of an industry comes from `_tile_table_<industry>_N` in
`table/build_industry.h` (`MK(dx, dy, gfx)`, `:23`).

Our sim stores only the industry id per tile (`makeIndustryTile`,
`industry.ts:78-88`) — it has no per-tile `gfx`. V1c therefore derives the gfx id
at render time from the tile's offset within its industry's footprint, using the
per-industry gfx sets transcribed from `build_industry.h` layout 0. Sample rows
(ground, building):

| gfx | ground | building | industry |
|---|---|---|---|
| 0 | 3924 | 2011 | coal mine (headframe) |
| 7 | 2022 | 2015 | power station |
| 33 | 3924 | 2049 | farm (farmhouse) |
| 39 | 3924 | 2053 | factory |
| 40 | 3924 | 0 | factory (ground-only tile) |

The ground sprite is drawn as a spec-40 ground quad; the building sprite as an
upright billboard.

## 6. Water and coast

`SPR_FLAT_WATER_TILE = 4061` (`table/sprites.h:611`) — the flat open-water ground
sprite.

Coast tiles: `DrawShoreTile` — `water_cmd.cpp:923-937`:

```
static const uint8_t tileh_to_shoresprite[32] = {
  0, 1, 2, 3, 4, 16, 6, 7, 8, 9, 17, 11, 12, 13, 14, 0,
  0, 0, 0, 0, 0,  0, 0, 0, 0, 0,  0,  5,  0, 10, 15, 0,
};
DrawGroundSprite(SPR_SHORE_BASE + tileh_to_shoresprite[tileh]);
```

`SPR_SHORE_BASE` resolves to 5936 — but that lives in the **extra** GRF
(`ogfxe_extra.grf`), and it is populated at load time by duplicating base-set
sprites, not shipped as art at that id. `newgrf.cpp:1434-1457` gives the exact
mapping, which V1c applies directly so the base GRF alone suffices:

| shore offset | source sprite | slope |
|---|---|---|
| 0 | `SPR_FLAT_GRASS_TILE + 16` = 3997 | STEEP_S |
| 1 | `SPR_ORIGINALSHORE_START + 1` = 4063 | W |
| 2 | `+ 2` = 4064 | S |
| 3 | `+ 6` = 4068 | SW |
| 4 | `+ 0` = 4062 | E |
| 5 | `SPR_FLAT_GRASS_TILE + 17` = 3998 | STEEP_W |
| 6 | `+ 4` = 4066 | SE |
| 7 | `SPR_FLAT_GRASS_TILE + 7` = 3988 | WSE |
| 8 | `+ 3` = 4065 | N |
| 9 | `+ 7` = 4069 | NW |
| 10 | `SPR_FLAT_GRASS_TILE + 15` = 3996 | STEEP_N |
| 11 | `SPR_FLAT_GRASS_TILE + 11` = 3992 | NWS |
| 12 | `+ 5` = 4067 | NE |
| 13 | `SPR_FLAT_GRASS_TILE + 13` = 3994 | ENW |
| 14 | `SPR_FLAT_GRASS_TILE + 14` = 3995 | SEN |
| 15 | `SPR_FLAT_GRASS_TILE + 18` = 3999 | STEEP_E |
| 16 | `SPR_FLAT_GRASS_TILE + 5` = 3986 | EW (unused upstream) |
| 17 | `SPR_FLAT_GRASS_TILE + 10` = 3991 | NS (unused upstream) |

(`SPR_ORIGINALSHORE_START = 4062`, `sprites.h:228`; `SPR_FLAT_GRASS_TILE = 3981`,
`sprites.h:603`. Offsets 1/2/3/4/6/8/9/12 come from the first `DupSprite` block,
which runs unless the loaded GRF replaced shores via Action 5; the rest come from
the `SHORE_REPLACE_ACTION_A` block.)

## 7. Our implementation

`src/render/retro_vehicles.ts` (new, pure): the four `image_index` tables, the
four sprite-base tables, and one selector per vehicle type
(`trainSprite`, `roadVehSprite`, `shipSprite`, `aircraftSprite`, `rotorSprite`).

`src/render/retro_industry.ts` (new, pure): the 175 original `(ground, building)`
rows, the per-industry gfx sets, and `industryPieces(industryKind, dx, dy)`.

`src/render/retro_water.ts` (new, pure): `SPR_FLAT_WATER_TILE`, the
`tileh_to_shoresprite` table, the `newgrf.cpp` shore→base-sprite resolution, and
`waterPieces(slope, isCoast)`.

`retro.ts` consumes all three: water/coast/industry-ground as spec-40 ground
quads, industry buildings and all vehicles as upright billboards. Vehicles are
collected per frame from the sim's vehicle lists (not the tile walk), so they get
their own instanced mesh pair updated on the render tick rather than at atlas
build time.
