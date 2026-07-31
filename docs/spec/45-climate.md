# 45 — Climate: tropic zones, snow line, ground transitions (V4)

Upstream pin: OpenTTD 15.3 `14ec60f2` (see PROVENANCE.md).

Before this phase the sim had **no climate model at all**: `landscape` only
selected a TGP height-transform curve and a tree-type range. Snow was faked as
a `ClearGround` enum value set nowhere at runtime, desert was never set, and
tropic rainforest tree generation was a `void tile` stub (`trees.ts:233`). The
renderer painted snow/desert bands from raw tile height, which is not what
upstream does. This spec ports the real thing.

## 1. TropicZone — `tile_type.h:76-80`, `tile_map.h:225-242`

```
TROPICZONE_NORMAL = 0, TROPICZONE_DESERT = 1, TROPICZONE_RAINFOREST = 2
```

Stored in **bits 0-1 of the tile `type` byte** (`SB(tile.type(), 0, 2, type)`),
the same byte whose bits 4-7 hold the `TileType`. Our `GameMap.type` already
matches that layout (`map.ts:110-116` uses bits 4-7; tunnel/bridge axis uses
bits 2-3, `tunnelbridge.ts:182`), so bits 0-1 were free and no map-array or
save-format change is needed — the zone rides along in the existing `type`
array that `save.ts` already serialises wholesale.

Upstream asserts `!IsTileType(tile, MP_VOID) || type == TROPICZONE_NORMAL`;
we keep void tiles at NORMAL by construction (they are never assigned).

## 2. Coverage lines — `landscape.cpp:1521-1604`

`CalculateCoverageLine(coverage, edge_multiplier)` (`:1521`) picks the height
level whose cumulative top-down tile count best matches a target percentage of
the landmass:

- Build `histogram[h]` = tile count per height, and (when `edge_multiplier != 0`)
  `edge_histogram[h]` = number of the 4 diagonal neighbours strictly lower than
  the tile, summed per height level.
- `land_tiles = Map::Size() - histogram[0]`; `goal_tiles = land_tiles * coverage / 100`.
- Scan `h` from `MAX_TILE_HEIGHT` down to 1 accumulating `current_tiles`;
  `current_score = goal_tiles - current_tiles`, and for tropic
  (`edge_multiplier != 0 && h > 1`) subtract
  `edge_histogram[1] * edge_multiplier` and `edge_histogram[h] * edge_multiplier`
  — this models desert growing inward from water and down from mountains.
- Keep the `h` with the smallest `|current_score|`; **scan all levels** (h==1
  can still win, e.g. at 0% coverage). Initial `best_score = land_tiles`,
  `best_h = MAX_TILE_HEIGHT`.

Two callers:

- `CalculateSnowLine` (`:1590`) — arctic:
  `snow_line_height = max(CalculateCoverageLine(snow_coverage, 0), 2)`.
  The clamp to 2 exists because there are no snow sprites on coastal tiles.
- `CalculateDesertLine` (`:1600`) — tropic:
  `CalculateCoverageLine(100 - desert_coverage, 4)`. The coverage is inverted
  because the scan runs top-down.

Neither consumes RNG — both are pure scans over the height array, so inserting
them into worldgen leaves the random stream untouched.

Snow-line constants (`tile_type.h:32-34`): `MIN_SNOWLINE_HEIGHT = 2`,
`DEF_SNOWLINE_HEIGHT = 10`, `MAX_SNOWLINE_HEIGHT = MAX_TILE_HEIGHT - 2 = 253`.
Coverage settings (`table/settings/world_settings.ini:99-125`): `snow_coverage`
and `desert_coverage`, both 0..100 with interval 10; defaults
`DEF_SNOW_COVERAGE = 40` and `DEF_DESERT_COVERAGE = 50` (`tile_type.h:36-37`).
Our `TgpSettings` gains `snowCoverage`/`desertCoverage` with those defaults.

Runtime snow line (`landscape.cpp:596-641`): `GetSnowLine()` returns the
per-day `SnowLine::table[month][day]` when a NewGRF-provided seasonal table is
installed, else the flat `snow_line_height`. We have no NewGRF snow table
(Action 0E snow-line is not ported), so our `getSnowLine()` returns the flat
height — matching upstream's `_snow_line == nullptr` branch exactly.

## 3. `CreateDesertOrRainForest` — `landscape.cpp:978-1015`

Three passes over the map, using the 149-offset neighbourhood table
`_make_desert_or_rainforest_data` (`table/genland.h:12-162`, an 11×11 square
plus corner fill out to radius 6 — extracted programmatically to
`src/sim/data/genland.ts` by `tools/extract-genland.mjs`, never hand-typed):

1. **Desert**: a tile becomes `TROPICZONE_DESERT` iff *every* offset neighbour
   is either off-map (`INVALID_TILE`) or has
   `TileHeight(t) < desert_tropic_line && !IsTileType(t, MP_WATER)`.
   Note this is the raw north-corner `TileHeight`, not `GetTileZ`.
2. **`TILE_UPDATE_FREQUENCY` (256) full `RunTileLoop()` iterations** — this is
   what actually paints `CLEAR_DESERT` ground onto the zoned tiles via
   `TileLoopClearDesert`, and it is why desert ground exists at game start.
3. **Rainforest**: a tile becomes `TROPICZONE_RAINFOREST` iff *every* offset
   neighbour is off-map, or not `MP_CLEAR`, or not `CLEAR_DESERT` ground.

Offsets wrap via `AddTileIndexDiffCWrap`, which returns `INVALID_TILE` when the
result leaves the map — our port returns `-1` for the same case.

Pass 2 runs the tile loop 256 times. Our `TileLoop.run(tick, procs)` processes
`size >> 8` tiles per call and special-cases tile 0 when `tick % 256 == 0`;
upstream's `RunTileLoop()` is one such call. We invoke it 256 times with
`tick = 0..255` so the tile-0 special case fires exactly once, as upstream.
This mutates `tileLoop.cur`, which is saved state — deliberate and matching.

## 4. Snow storage — `clear_map.h:19-311`

Upstream does **not** store snow as a `ClearGround` value. `CLEAR_SNOW = 4` is
documented "Not stored in map". Snow is an **overlay bit**: `IsSnowTile` is
`HasBit(t.m3(), 4)`, so a snowy tile keeps its underlying grass/rough/rocks
ground in `m5` bits 2-4 and can shed the snow later.

- `MakeSnow(t, density = 0)`: set m3 bit 4; if the ground was `CLEAR_FIELDS`,
  `SetClearGroundDensity(t, CLEAR_GRASS, density)` (fields don't survive snow),
  else `SetClearDensity(t, density)`.
- `ClearSnow(t)`: clear m3 bit 4, `SetClearDensity(t, 3)`.
- `SetClearGroundDensity(t, type, density)`: `m5 = 0 << 5 | type << 2 | density`
  — note it **zeroes the counter** (m5 bits 5-7).
- Counter: `GetClearCounter` = `GB(m5, 5, 3)`, `AddClearCounter`, `SetClearCounter`.

Our previous encoding (snow as `ClearGround.Snow` in m5) is replaced by the
upstream bit. `isSnowTile` keeps its signature; `makeSnow`/`clearSnow`/
`getClearCounter`/`addClearCounter`/`setClearCounter`/`setClearGroundDensity`
are new. `ClearGround.Snow` stays in the enum (upstream keeps it too, for the
sprite/price lookups) but is never written to m5.

Clear cost (`clear_cmd.cpp:26-51`) already keyed off `isSnowTile` and now sees
the real bit, so snowy rocks correctly cost rocks + the snow surcharge instead
of the old flat rough price.

## 5. `TileLoop_Clear` — `clear_cmd.cpp:188-314`

Full port, replacing our temperate-only grass-regrowth stub (`tileloop.ts:64`,
which used a fake `(11x + 9y + tick>>8) & 7` cycle instead of the real counter).

**Dispatch** (`:258-270`): tropic → `TileLoopClearDesert`, arctic →
`TileLoopClearAlps`, else nothing. Then `if (IsSnowTile(tile)) return;`.

**`TileLoopClearAlps`** (`:188-216`): `k = GetTileZ(tile) - GetSnowLine() + 1`.

- Not currently snow: if `k >= 0`, `MakeSnow(tile, 0)` (density starts at 0 and
  climbs). Else nothing.
- Already snow: `req_density = k < 0 ? 0 : min(k, 3)`. If equal to the current
  density, return when `k >= 0`, else `ClearSnow`. Otherwise step the density
  by ±1 toward the target — snow fades in and out one level per tile-loop visit.

`GetTileZ` is the tile's **minimum** corner height (our `tileSlope().minH`).

**`NeighbourIsNormal`** (`:218-231`): true if any of the 4 diagonal neighbours
is on-map and either not `TROPICZONE_DESERT`, or is sea-class water. Off-map
neighbours are skipped (`continue`), so a tile whose neighbours are all off-map
returns false.

**`TileLoopClearDesert`** (`:233-256`): `current` = density if the ground is
already `CLEAR_DESERT` else 0; `expected` = 0 unless the zone is
`TROPICZONE_DESERT`, in which case `NeighbourIsNormal ? 1 : 3`. Equal → return.
`expected == 0` → `SetClearGroundDensity(CLEAR_GRASS, 3)`; else
`SetClearGroundDensity(CLEAR_DESERT, expected)` (a hard transition, not a fade
— upstream comments this is deliberate after clearing a desert tile). This
produces the characteristic 1-density fringe where desert meets water/normal.

**Grass** (`:272-287`): return at density 3. Otherwise counter < 7 →
`AddClearCounter(1)` and return; at 7 → reset counter, `AddClearDensity(1)`.
So grass takes 8 tile-loop visits (≈2048 ticks) per density level. The editor
branch (`GM_EDITOR` randomising grass/rough) is not ported — we have no editor
tile-loop path.

**Fields** (`:289-311`): `UpdateFences`, then the same 8-visit counter; at
rollover, a field with no owning industry and `field_type >= 7` reverts to
`MakeClear(CLEAR_GRASS, 2)`, else `field_type` cycles 0..8. We have no fence
model and no `GetIndustryIndexOfField`; the field-type cycle and the
revert-to-grass rule are ported, keyed on our own field encoding, with fences
deferred.

## 6. Tree climate coupling — `tree_cmd.cpp`

**`GetRandomTreeType`** (`:130-149`): tropic now selects by zone —
NORMAL → `seed * TREE_COUNT_SUB_TROPICAL / 256 + TREE_SUB_TROPICAL`,
DESERT → `TREE_CACTUS` when `seed <= 12` else `TREE_INVALID` (i.e. mostly bare
desert), RAINFOREST → `seed * TREE_COUNT_RAINFOREST / 256 + TREE_RAINFOREST`.
`TREE_COUNT_RAINFOREST = TREE_CACTUS - TREE_RAINFOREST = 7` (`tree_map.h:43`).
Our `randomTreeType` previously returned the sub-tropical range unconditionally.

**`TileLoop_Trees`** (`:830-840`): shore ground → water tile loop; else tropic →
`TileLoopTreesDesert`, arctic → `TileLoopTreesAlps`.

**`TileLoopTreesDesert`** (`:748-773`): DESERT zone → force ground
`TREE_GROUND_SNOW_DESERT` density 3. RAINFOREST → ambient sound only (we skip
the sound; it consumes `Random()` only inside the client-sound branch, which is
`_settings_client`-gated and therefore outside the deterministic stream).

**`TileLoopTreesAlps`** (`:775-804`): same `k = GetTileZ - GetSnowLine() + 1`.
`k < 0` → SNOW_DESERT reverts to GRASS density 3, ROUGH_SNOW to ROUGH density 3,
anything else returns. `k >= 0` → `density = min(k, 3)`; if the ground isn't
already snowy, promote GRASS→SNOW_DESERT / ROUGH→ROUGH_SNOW at that density;
else if the density differs, set it; else return (the sound branch).

**Rainforest generation** (`tree_cmd.cpp` `PlaceTreesRandomly` tail): the
`DEFAULT_RAINFOREST_TREE_STEPS = 15000` loop, previously a `void tile` stub in
our port, now plants on tiles whose zone is RAINFOREST — restoring the dense
jungle that makes tropic maps read correctly.

## 7. `GenerateClearTile` — `clear_cmd.cpp:316-355`

Rough/rocky patch generation, absent from our worldgen entirely until now.

- `i = ScaleBySize(GB(Random(), 0, 10) + 0x400)` rough tiles,
  `gi = ScaleBySize(GB(Random(), 0, 7) + 0x80)` rocky seeds. Both draws happen
  up front, in that order.
- Rough loop: `tile = RandomTile()`; if `MP_CLEAR` and not `CLEAR_DESERT`,
  `SetClearGroundDensity(CLEAR_ROUGH, 3)`.
- Rocky loop: `r = Random(); tile = RandomTileSeed(r)`; if clear and not desert,
  walk `j = GB(r, 16, 4) + 5` steps, setting `CLEAR_ROCKS` density 3 and
  stepping to a random diagonal neighbour (`GB(Random(), 0, 2)`) that is clear
  and non-desert, aborting the patch when `j` hits 0.

The inner `do/while` consumes one `Random()` per rejected candidate, so the
draw count is data-dependent — ported literally, including the `goto get_out`
control flow expressed as a labelled break.

## 8. Worldgen ordering — `landscape.cpp:1680-1707`, `genworld.cpp:98-159`

Upstream, after the height field is final:

```
FixSlopes → ConvertGroundTilesIntoWaterTiles
  → arctic: CalculateSnowLine()
  → tropic: CreateDesertOrRainForest(CalculateDesertLine())
  → CreateRivers()
  → GenerateClearTile()
  → GenerateTowns → GenerateIndustries → GenerateObjects → GenerateTrees
```

Our `Simulation.generateWorld` gains the climate step and `generateClearTile()`
between TGP and `generateTrees()`, matching that order. The coverage-line
calculations consume no RNG; `CreateDesertOrRainForest` consumes none directly
but runs 256 tile loops (which our `clearTileLoop` port also does not draw
from). `generateClearTile` **does** consume RNG, so its insertion changes the
random stream and therefore the pinned determinism snapshot — an intentional,
one-time break recorded at this phase's gate.

## 9. Climate art — the per-landscape GRF overlay

Found by this phase's QA: a generated tropic map rendered its deserts **snow
white**. The sim was right (26586 desert-ground tiles); the art was wrong.

Snow and desert index the *same* sprite ids — `_clear_land_sprites_snow_desert`
(`table/clear_land.h:73-78`) is used by both the `CLEAR_SNOW` and `CLEAR_DESERT`
branches of `DrawTile_Clear` (`clear_cmd.cpp:139-155`). Nothing in the drawing
code distinguishes them. What distinguishes them is **which base-set file is
loaded**: for any landscape other than temperate, upstream loads a second GRF
whose sprites overwrite a specific set of base ids
(`gfxinit.cpp:186-197` → `LoadGrfFileIndexed`, `:82-105`), with the ranges
listed in `table/landscape_sprite.h`.

We shipped only `ogfx1_base.grf`, so every climate drew temperate ground.

Now `tools/fetch-assets.mjs` also pulls OpenGFX's three climate files
(`ogfxc_arctic.grf`, `ogfxh_tropical.grf`, `ogfxt_toyland.grf` — OpenGFX's own
names for upstream's `GFT_ARCTIC`/`TROPIC`/`TOYLAND` slots), and
`tools/extract-landscape-sprites.mjs` extracts the three replacement tables into
`src/render/data/landscape_sprites.ts` (arctic 22 ranges, tropic 33, toyland
66 — extracted, never hand-typed).

`GrfAssets.applyLandscapeOverlay` walks the overlay GRF's sprites in file order
and writes them across the replacement ranges in table order — the same
sequence `LoadNextSprite` follows — then redirects reads for those ids into the
overlay's buffer. Temperate loads no overlay at all, so its rendering is
byte-for-byte what it was before this phase.

Note the asymmetry the oracle test pins: **arctic does not replace the
snow/desert ids** (the base set's art there is already snow), while **tropic
does** (`{0x118D, 0x11D8}`) — which is precisely why the missing overlay
manifested as white deserts and not as missing snow.

## 10. Render coupling

Sim state, not height guesses, now drives both tiers:

- **3D** (`terrain.ts`): `tileColor` reads `isSnowTile` and the tropic zone
  directly. The old `climateBands` height heuristic is kept only as the
  fallback for tiles with no climate state (temperate/toyland), and the snow
  band blends by the tile's actual snow **density** (0-3) rather than by
  height, so the fade matches what the tile loop is doing.
- **Retro** (`retro.ts:194`): the hardcoded `const snow = false` is replaced by
  the real `isSnowTile`, and desert ground selects the snow/desert sprite span
  already packed by V1d (`retro_ground.ts:143`).
- **Trees** (`trees.ts` render): canopy geometry/colour per tree-type range —
  temperate/arctic conifer, sub-tropical palm, cactus, rainforest, toyland —
  so climates read distinctly at a glance.

## 11. Deferred

NewGRF Action 0E seasonal snow-line table (`SetSnowLine` + the 12×32 day
table), field fences (`UpdateFences`/`GetFence`), ambient climate sounds
(rainforest/arctic-snow SFX), `GetIndustryIndexOfField` ownership for field
reversion, desert-aware industry/town placement rules beyond the existing
`town.ts:755` desert check, and the scenario-editor `TileLoop_Clear` branch.
