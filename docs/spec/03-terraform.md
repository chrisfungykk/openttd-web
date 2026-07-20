# Spec 03 — Terraform, clear, prices

Upstream: ref/openttd @ 15.3. Canonical after write.

## Price system (economy.cpp:742-800, table/pricebase.h)

Bases (start_price): PR_TERRAFORM=250 (pricebase.h:32), PR_CLEAR_GRASS=20, PR_CLEAR_ROUGH=40, PR_CLEAR_ROCKS=200, PR_CLEAR_FIELDS=500, PR_CLEAR_TREES=20, PR_CLEAR_WATER=10000 (pricebase.h:33-45).

`RecomputePrices` per price:
```
mod = construction_cost setting: 0→×6, 1→×8, 2→×9   (economy.cpp:764-768)
price = base * mod
price = price * inflation_prices                      (fixed point 16.16; initial 1<<16)
shift = price_base_multiplier(0 default) - 16 - 3 = -19
price >>= 19                                          (economy.cpp:775-780)
if price == 0: price = clamp(base, -1, 1)
```
Defaults: construction_cost=0 (difficulty_settings.ini) ⇒ effective price = trunc(base×6×65536/2^19) = trunc(base×0.75).
So default PR_TERRAFORM=187, PR_CLEAR_GRASS=15, PR_CLEAR_ROUGH=30, PR_CLEAR_ROCKS=150, PR_CLEAR_FIELDS=375, PR_CLEAR_TREES=15, PR_CLEAR_WATER=7500.

## CmdTerraformLand (terraform_cmd.cpp:169-303)

Input: tile, slope bits (which corners), direction ±1.
Corner→tile mapping (lines 176-202): SLOPE_W→(+1,0), SLOPE_S→(+1,+1), SLOPE_E→(0,+1), SLOPE_N→(0,0). Each raises/lowers that tile's north corner by 1 via TerraformTileHeight.

TerraformTileHeight (lines 99-159):
1. height<0 → error "already at sea level"; height>map_height_limit → "too high".
2. height == current staged height → CMD_ERROR (no-op refusal).
3. Non-freeform edges: x/y ≤1 or ≥Max-1 → "too close to edge".
4. Stage new height; cost += _price[PR_TERRAFORM] per corner change.
5. Recurse 4 diagonal neighbors (N/E/S/W corners of adjacent tiles): if |staged height diff| > 1, terraform neighbor toward ±1 diff. Order: DIAGDIR_BEGIN..END = NE(0), SE(1), SW(2), NW(3); TileIndexDiffCByDiagDir: NE=(-1,0), SE=(0,1), SW=(1,0), NW=(0,-1) (map_type/direction tables).
6. Wrap check via AddTileIndexDiffCWrap → INVALID skips.

After staging (lines 207-276): per dirty tile compute new slope; steep check `z_max > z_min+1` → SLOPE_STEEP; call tile terraform proc (clear tiles: CmdLandscapeClear → cost of clearing ground). Two passes: pass 0 validation (bridges/tunnels — deferred to P3), pass 1 cost collection.
Execute: apply heights. terraform_limit (company) deferred to P6.

Dirty tiles = staged tile + its NW/N/W neighbors (TerraformAddDirtyTileAround, lines 82-89): (0,-1), (-1,-1), (-1,0), (0,0).

## CmdLevelLand (terraform_cmd.cpp:315-387)

Target height = start tile height (LM_LEVEL) ±1 (RAISE/LOWER). Iterate area tiles; while curh != h: terraform SLOPE_N toward h. Per-tile failures skip (last_error), success if any succeeded.

## ClearTile_Clear cost (clear_cmd.cpp:26-51)

Ground types (clear_map.h): GRASS=0, ROUGH=1, ROCKS=2, FIELDS=3, SNOW=4, DESERT=5.
price_table = [GRASS→PR_CLEAR_GRASS, ROUGH→PR_CLEAR_ROUGH, ROCKS→PR_CLEAR_ROCKS, FIELDS→PR_CLEAR_FIELDS, SNOW→PR_CLEAR_ROUGH, DESERT→PR_CLEAR_ROUGH].
Cost: snow → table[ground] + |PR_CLEAR_ROUGH - PR_CLEAR_GRASS|; else if ground≠GRASS or density≠0 → table[ground]; else (full grass) free.
Clear ground encoding (landscape_grid.html m5 bits 2..0 = ground, bits 4..3 wait counter... — P2 uses: m5 bits 0..1 density, bits 2..4 ground type; exact: GetClearGround = GB(m5,2,3), density GB(m5,0,2)).

## Trees (tree_cmd.cpp)

- PR_BUILD_TREES base 500? — verify at port time. PlantTree cost, per-climate TreeType ranges (tree_map.h): temperate 0..18, arctic 19..26, tropic 27..40, toyland 41..48.
- Tree tile: MP_TREES; m5 bits 6..7 count-1 (1..4 trees), bits 0..2 growth stage 0..6; m2 bits 6..8 ground (grass/rough/snow variants); tree type in m3 bits 0..7.
- Growth: TileLoop every 256 ticks per tile region... deferred detail to implementation from tree_cmd.cpp TileLoop_Trees.
