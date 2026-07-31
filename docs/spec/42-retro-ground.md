# 42 — Retro ground layer + original-house draw table (V1d)

Upstream pin: OpenTTD 15.3 `14ec60f2` (see PROVENANCE.md).

V1a-V1c covered billboards + infrastructure + water, but Clear/Trees tiles still
showed the 3D tier's flat-shaded polygon terrain under the sprites, and houses
used an 8-entry empirical sprite set. V1d adds the real ground layer and the
full original-house draw table, benchmarked against `ref/screen_reference/`
(official openttd.org gallery, OpenGFX shots).

## 1. Slope → sprite offset

`_slope_to_sprite_offset[32]` — `landscape.cpp:84-87`. Nineteen sprites per
ground family: 15 non-steep slopes (index = slope bits) + steep remaps
23→16, 27→17, 29→15, 30→18.

## 2. Clear tiles — `DrawTile_Clear` (`clear_cmd.cpp:117-163`)

| ClearGround | Sprite | Cite |
|---|---|---|
| Grass | `SPR_FLAT_BARE_LAND`(3924) + slopeOff + density×19 | `DrawClearLandTile` :53-56 |
| Rough | sloped: `SPR_FLAT_ROUGH_LAND`(4000)+slopeOff; flat: `_landscape_clear_sprites_rough[TileHash&7]` | `DrawHillyLandTile` :58-65 |
| Rocks | `SPR_FLAT_ROCKY_LAND_1`(4023) + slopeOff (2nd set is NewGRF-gated) | :131 |
| Fields | `_clear_land_sprites_farmland[fieldType]` + slopeOff (field state → type 0 for now) | :135 |
| Snow/Desert | `_clear_land_sprites_snow_desert[density]` + slopeOff | :140-151 |

Tables: `table/clear_land.h:12-78` (rough 8, farmland 16 with 9 initializers +
zero fill, snow/desert 4: 4493/4512/4531/4550). `TileHash` — `tile_map.h:324-332`
(`(x>>4 ^ x>>6 ^ y>>4) - (y>>6)`, uint32).

## 3. Trees ground — `DrawTile_Trees` (`tree_cmd.cpp`)

TreeGround dispatch: Grass→DrawClearLandTile(density), Rough→DrawHillyLandTile,
SnowDesert/RoughSnow→snow table[density], Shore→`DrawShoreTile` (delegated to
the retro_water layer in our renderer).

## 4. Houses — `_town_draw_tile_data` (`table/town_land.h`)

1760 rows = `NEW_HOUSE_OFFSET`(110, `house.h:28`) × 4 `TileHash2Bit` variants ×
4 building stages (static_assert `town_land.h:1791`). Index:
`house_id << 4 | TileHash2Bit(x,y) << 2 | stage` (`town_cmd.cpp:281`). Row =
(ground sprite, ground pal, building sprite, building pal); building 0 = ground
only (`town_cmd.cpp:292`). Our sim has no construction-stage tile state, so
stage is always `TOWN_HOUSE_COMPLETED`(3) — matching `GetHouseBuildingStage`'s
completed short-circuit (`town_map.h:205-208`). `PALETTE_TO_STRUCT_*` recolours
are recorded as a class byte but not yet applied (V3 livery item).

Extraction is programmatic: `tools/extract-town-land.mjs` parses the header and
resolves `SPR_*` names against `table/sprites.h`, emitting
`src/render/data/town_land.ts`.

## 5. Slope-following ground quads

V1b ground quads sat flat at the tile's `minH` — on any sloped tile the 3D
terrain rose through them (black wedges in QA). Each ground instance now carries
`instanceDh` (N,W,E,S corner heights above minH, world units, same clamped
corner reads as `tileSlope`), and the ground material's `positionNode` displaces
vertices by bilinear interpolation over the tile — the 2×2-segment quad's edge
midpoints (= the tile's corners after the 45° un-projection) land exactly on
the terrain's corner heights, and the centre vertex takes the higher diagonal
(`max(bil, diagMax)`) so saddle tiles cannot poke through the middle.

This intentionally shears the sprite art over slopes (upstream instead has 19
pre-drawn slope sprites — which we *select* correctly; the displacement only
makes the quad hug the terrain so no polygon terrain shows through).

## 6. Findings

- House ground sprites (e.g. 1505) are mostly palette-index-1 black — real
  OpenGFX art (foundation/asphalt), normally hidden under the building in the
  native iso projection. Visible around our upright billboards; cosmetic,
  revisit with V2+ presentation polish.
- The 3D terrain mesh stays visible under the retro tier; after V1d it is
  almost fully covered by ground sprites. Hiding it entirely is deferred until
  the retro tier covers foundations/halftiles.
