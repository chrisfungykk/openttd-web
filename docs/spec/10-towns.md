# Spec 10 — Towns

Upstream: ref/openttd @ 15.3. Canonical after write.

## Town names (townname.cpp:162-266, table/townname.h:12-105)

English Original generator, exact:
```
SeedChance(shift, max, seed) = (GB(seed, shift, 16) * min(max,65535)) >> 16
SeedChanceBias(shift, max, seed, bias) = SeedChance(shift, max+bias, seed) - bias
name = [t1[SeedChanceBias(0,4,seed,50)]]? + t2[SeedChance(4,26)] + t3[SeedChance(7,8)]
     + t4[SeedChance(10,7)] + t5[SeedChance(13,21)] + [t6[SeedChanceBias(15,9,seed,60)]]?
ReplaceEnglishWords: Ce→Ke, Ci→Ki, Cunt→East, Slag→Pits, Slut→Edin, Drar→Quar,
Dreh→Bash, Frar→Shor, Grar→Aber, Brar→Over, Wrar→Inve
```
Tables verbatim in data module. Seed = town name random (from _random at gen).

## Growth cadence (town_cmd.cpp:915-947, timer_game_tick.h:83)

TOWN_GROWTH_TICKS = 70. Per tick per town: if growing, grow_counter--; at <0 run GrowTown; success → counter = growth_rate, fail → min(growth_rate, 69).
growth_rate from UpdateTownGrowthRate: base by rating/fund flags — port at implementation: default table `_grow_count_values`: normal [250,150,110,80,50,30] indexed by (num stations serving? town_council/growth...) — P8 uses exact rate table from town_cmd.cpp UpdateTownRate section.

## GrowTown core (town_cmd.cpp:1793-1900 + helpers)

1. Pick starting road tile near center; walk random road directions (RandomRange on _random).
2. At each step: try build house adjacent / extend road per layout.
3. House build: pick random HouseSpec matching climate+zone (distance from center bands: Edge/Outskirt/OuterSuburb/InnerSuburb/Centre by radius²) + intro year + probability; multi-tile (1x2/2x1/2x2) checks.
4. Zones: squared_town_zone_radius[5] recalculated from population (UpdateTownRadius table `_town_squared_town_zone_radius_data` — port exact).

## Houses (table/town_land.h:1812+)

P8 ships temperate set (climate zones structured for all 4; arctic/tropic/toyland rows land with their climates' full content pass): MS(min_year, max_year, population, removal_cost, name, remove_rating_decrease, mail_gen, accept1(pax), accept2(mail), accept3(goods/food), flags, zones, cargos). Full temperate rows 00-...: ~60 entries. Port all temperate rows with exact values.
House tile: MP_HOUSE; m2 = town id... upstream house encoding: m2 town index? house: m4? — landscape_grid.html: house m2 = town id? verify: MakeHouse... town_map.h MakeHouseTile: m1 random, m2 town id? — implement per town_map.h at port time: m2=town index, house id in m4+m3 bits (m4 = house type low 8, m3 bit 6..7 high)... use exact encoding from town_map.h.

## Cargo generation (houses)

TileLoop_House: population-based passenger/mail generation using Random() draws: `if (GB(r, 0, 8) < hs->population)` produce passengers moveable to stations in catchment (economy: MoveGoodsToStation). P8: per house tile loop, exact probability draws, deliver to best-rating station in catchment (share by rating like upstream MoveGoodsToStation multi-station split simplified to rating-weighted).

## Authority (P8 subset)

Ratings per company: start 0? (upstream RATING_INITIAAL... constants town_type.h: RATING_MINIMUM -1000, RATING_INITIAL... verify). Actions: fund buildings (grows faster), advertising (rating+); bribe deferred P9 (with subsidy/economy pass). Rating changes from tree cut/tunnel etc. wired where P2/P3 stubs noted.
