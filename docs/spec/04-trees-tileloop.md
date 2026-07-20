# Spec 04 — Trees & tile loop

Upstream: ref/openttd @ 15.3. Canonical after write.

## RunTileLoop (landscape.cpp:798-836)

- Galois LFSR over tile indices; feedback per `logX+logY-12`: `[0xD8F, 0x1296, 0x2496, 0x4357, 0x8679, 0x1030E, 0x206CD, 0x403FE, 0x807B8, 0x1004B2, 0x2006A8, 0x4004B2, 0x800B87]` (landscape.cpp:808-810).
- TILE_UPDATE_FREQUENCY = 256 (landscape.cpp:89-90): every tile visited once per 256 ticks; per tick `count = size >> 8` iterations.
- Tile 0 handled manually when `tick % 256 == 0` (LFSR can't produce 0), count-- that tick.
- Step: `tile = (tile >> 1) ^ (-(tile & 1) & feedback)`; state persists across ticks (`_cur_tileloop_tile`, init 1).

## Tree tile encoding (tree_map.h:244-256)

MakeTree: type→MP_TREES; m2 = ground<<6 | density<<4; m3 = treetype; m4=0; m5 = (count-1)<<6 | growth; m6/m7/m8=0.
TreeGround: GRASS=0, ROUGH=1, SNOW_DESERT=2, SHORE=3, ROUGH_SNOW=4 (tree_map.h enum).
Growth stages 0..6: Growing1..3(0-2), Grown(3), Dying1..2? — upstream enum TreeGrowthStage: Growing1=0, Growing2=1, Growing3=2, Grown=3, Dying1=4, Dying2=5, Dead=6.
GetTreeCount = GB(m5,6,2)+1; GetTreeGrowth = GB(m5,0,3).

## Tree types (tree_map.h:26-44)

TEMPERATE=0x00 (count 12), SUB_ARCTIC=0x0C (count 8), RAINFOREST=0x14 (count 7), CACTUS=0x1B, SUB_TROPICAL=0x1C (count 4), TOYLAND=0x20 (count 9). TREE_INVALID=0xFF.

GetRandomTreeType(tile, seed[0..255]) (tree_cmd.cpp:130-149):
- temperate: seed*12/256 + 0
- arctic: seed*8/256 + 0x0C
- tropic by zone: NORMAL → seed*4/256+0x1C; DESERT → seed>12 ? INVALID : CACTUS; RAINFOREST → seed*7/256+0x14
- toyland: seed*9/256 + 0x20

## Worldgen (tree_cmd.cpp:359-493)

GenerateTrees: placer default TP_IMPROVED(2) (world_settings.ini def=2). i = arctic?4:2 (improved). num_groups = ScaleBySize(GB(Random(),0,5)+25) non-toyland (consumes 1 Random). PlaceTreeGroups(num_groups) then i× PlaceTreesRandomly.
ScaleBySize(n) = ceil(n << (logX+logY-12) / 16) (map_func.h:340-345).

PlaceTreeGroups (tree_cmd.cpp:290-324): per group: RandomTile() (1 Random); CreateRandomStarShapedPolygon(16, ...) — 4 harmonics each consuming 1 Random (phase = Random()/PHASE_DIVISOR, PHASE_DIVISOR = INT32_MAX/(π·2) — note float); then 1000 attempts: r=Random(); x=GB(r,0,5)-16; y=GB(r,8,5)-16; skip if out of map/polygon/not plantable; PlaceTree(cur,r).
Polygon test: triangles fan from (0,0), IsPointInTriangle integer cross products (tree_cmd.cpp:251-282); vertex coords float→int truncation via Point int fields.

PlaceTreesRandomly (tree_cmd.cpp:359-410): i=ScaleBySize(1000); do{ r=Random(); tile=WrapToMap(r); if CanPlantTreesOnTile(tile,true): PlaceTree(tile,r); if improved: ht=GetTileZ; j=ht*2 (arctic above snowline ×3; scale by height limit if >15); j× PlaceTreeAtSameHeight }while(--i). PlaceTreeAtSameHeight: up to 1000 attempts, r=Random(), x/y=GB±16, |x|+|y|≤16, plantable, |Δz|≤2 → PlaceTree, break.
Tropic extra: i=ScaleBySize(15000); rainforest-zone tiles PlaceTree (no improved clustering).

PlaceTree(tile, r) (tree_cmd.cpp:161-178): type=GetRandomTreeType(tile, GB(r,24,8)); if valid: PlantTreesOnTile(tile, type, GB(r,22,2) [count-1], min(GB(r,16,3),6) [growth]); ground rerandomize: if ground not snow/shore: SetTreeGroundDensity(GB(r,28,1) as ground [grass/rough], 3).

CanPlantTreesOnTile(allow_desert) (tree_cmd.cpp:59-71): water→coast non-steep; clear→ not fields/rocks, (allow_desert or not desert); else false.

PlantTreesOnTile (tree_cmd.cpp:84-117): ground from tile: shore for water; clear: snow→(rough?ROUGH_SNOW:SNOW_DESERT), grass→GRASS, rough→ROUGH, else SNOW_DESERT; density = clearground≠ROUGH ? GetClearDensity : 3.

## CmdPlantTree (tree_cmd.cpp:504-...)

Area iterate. MP_TREES: count<4 → count+1, cost 2×PR_BUILD_TREES(20). MP_CLEAR/coast: tropic zone restrictions (cactus only desert etc.); fields/rocks cleared first (adds clear cost); random type = GetRandomTreeType(tile, GB(Random(),24,8)); growth Growing1; cost PR_BUILD_TREES. Town rating +RATING_TREE_UP_STEP deferred to P8.

## TileLoop_Trees (tree_cmd.cpp:830-946)

cycle = 11*TileX + 9*TileY + (tick>>8). Every (cycle&7)==7 grass-ground density<3 → +1.
TREE_UPDATE_FREQUENCY=16; if cycle%16 != 15 return.
Growth switch:
- Grown: tropic desert non-cactus → +1 growth (start dying). Else GB(Random(),0,3): 0→+1 growth (dying); 1→count<4 && can-spread → count+1, growth=Growing1; else fallthrough 2→ spread: neighbor = tile + TileOffsByDir(Random()%8), plantable non-desert, not freshly-cleared grass → plant Growing1; default(3..7)→nothing.
- Dead: can't spread → growth=Growing1 (replant); count>1 → count-1, growth=Grown; else → revert tile to clear per ground (grass keeps density; rough density 3; snow variants → MakeSnow).
- else: growth+1.
extra_tree_placement default: ETP_SPREAD_RAINFOREST(2)? — verify: world_settings.ini construction.extra_tree_placement def=2 (spread rainforest). NO_GROWTH_NO_SPREAD(0)=none, TreesOnTileCanSpread: ETP_SPREAD_ALL→everywhere; ETP_SPREAD_RAINFOREST→only rainforest zone tiles.

## Snow (arctic) & desert (tropic)

TileLoopTreesAlps/Desert + MakeSnow/clear snow transitions deferred to P8 climate pass (needs snowline state). P2 ships temperate-first; arctic/tropic ground transitions stubbed (growth still works).
