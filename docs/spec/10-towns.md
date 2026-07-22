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

---

## T1 — Vanilla-town completeness (2026-07-21)

Opt-in (`enableVanillaTowns`, default OFF → flag-off byte-identical). All extra
randomness draws from a dedicated salted RNG (`townExtRng`, seeded
`gameSeed ^ 0x704e5f43`) off the shared game stream, so flag-off worldgen and
play stay byte-identical. New per-town + manager state is hashed only when the
flag is on, and round-trips through save v5 (`townMeta` + per-town `isCity` /
`timeUntilRebuild`; v4 saves load flag-off via `?? default`).

### City distinction (item 1)
- `Town.isCity` — town.h:150 `larger_town`. A town is a city with probability
  `1 / economy.larger_towns` (default 4) — `Chance16(1, larger_towns)` in the
  GenerateTowns seeding, rolled on `townExtRng`. Cite: town_cmd.cpp:2088
  (`t->larger_town = city`), economy_settings.ini `larger_towns` def 4.
- Initial size: a city seeds `initial_city_size`× (default 2) the base house
  count — `x *= initial_city_size` (town_cmd.cpp:2092). We scale our fixed
  12-grow seed to `12 × 2 = 24` grows for a city (simplified base count).
- Growth: `if (larger_town) m /= 2` (town_cmd.cpp:3854) — cities grow twice as
  fast (integer halve of the growth-rate counter).

### Growth-speed setting (item 2)
- `GetNormalGrowthRate` (town_cmd.cpp:3836-3857): `m = _grow_count_values[...]`,
  then `m >>= (town_growth_rate != 0 ? town_growth_rate - 1 : 1)`, then the city
  halve, then `TownTicksToGameTicks(m / (num_houses/50 + 1))`.
- `growthSpeed` 0..4 (economy.town_growth_rate, def 2). The default (2) gives a
  `>> 1` shift — byte-identical to the pre-T1 hardcoded value. (The `0 = no
  growth` special case is a separate upstream gate; deferred — default is 2.)

### House modernization (item 3)
- `TileLoop_Town` replacement (town_cmd.cpp:663-683): when the per-town countdown
  `--time_until_rebuild == 0`, `ClearTownHouse` then, if `GB(r,24,8) >= 12`
  (~95.3%), `TryBuildTownHouse`; the counter resets to `GB(r,16,8) + 192`
  (192..447). Drawn on `townExtRng` (strictly after the shared-stream pax/mail
  draws). We omit the `GetHouseAge >= minimum_life` / `CanDeleteHouse` gates (no
  per-tile house-age tracking; `HouseSpec` has no `minimum_life`) — documented.
  Because `tryBuildHouse` filters by `minYear <= currentYear`, towns modernize
  into newer house specs as the calendar advances.

### Deferred to roadmap (T1 cut line, bottom-up)
- **Item 4 — house cargo-acceptance consumer.** Station acceptance is
  `UpdateStationAcceptance` (station_cmd.cpp:611): sum each catchment tile's
  accepted cargo (houses via `AddAcceptedCargoOfHouse`, town_cmd.cpp:805, reading
  `HouseSpec.accept{Passengers,Mail,Goods}`), then `accepts X` iff the summed
  amount `>= 8` (station_cmd.cpp:634); catchment radii CA_TRAIN 4 / BUS·TRUCK 3 /
  DOCK 5 (station_type.h). Gating town-cargo income on this acceptance is the
  follow-up.
- **Item 5 — construction rating deltas** (nearestTown + changeTownRating from
  clear/tree/station/tunnelbridge commands).

## Track T — town builds (2026-07-22)

Opt-in via `TownManager.townBuildsEnabled` (default off → growth + determinism byte-identical; the off path leaves growTown / tryBuildHouse exactly as before).

- **T5 road layouts** (`Town.layout`: 0 original · 1 better · 2 2×2 · 3 3×3). When enabled + layout ≥ 2, growth extends roads only on grid lines (`onGridLine`, spacing 3 for 2×2, 4 for 3×3) relative to the town centre. Ported concept: `TownLayout` (town_type.h) + `GrowTownWithRoad` grid variants (town_cmd.cpp).
- **T6 multi-tile houses** (`houseFootprintTiles`): when enabled, `tryBuildHouse` may pick 1×2/2×1/2×2 specs and marks the whole W×H footprint (all clear+flat) as one house (num_houses +1). Off path filters to 1×1 only.
- **T7 town growth bridges** (`GrowTownWithBridge`, town_cmd.cpp:1312-1389; call site GrowTownInTile town_cmd.cpp:1731). When enabled, during the road walk, if the frontier tile `nt` is a flat-clear **shore** tile (the next tile in the walk direction is water), the town attempts a road bridge across the water gap to the far land, before falling back to a normal road extend.
  - **Length probe** (town_cmd.cpp:1338-1355): step in the walk direction counting consecutive water tiles. Max span `= min(floor(population / 1000) + base, TOWN_BRIDGE_LENGTH_CAP)` with `base=5`, `TOWN_BRIDGE_LENGTH_CAP=11` (town_cmd.cpp:1334-1336). The far head is the first non-water tile after the run.
  - **Validity**: reject a zero-span "bridge" (`bridge_length==1`, town_cmd.cpp:1358) → require ≥1 water tile so total length ≥ 2; the far head must be flat, clear land (the road can continue past it); heads at equal height (enforced by `buildRoadBridge`).
  - **Build** (town_cmd.cpp:1377-1386): upstream rolls `RandomRange(MAX_BRIDGES-1)` up to 23×; we pick the first admissible bridge type deterministically (Wooden — `minLength 0 / maxLength 0xffff`, always available), so the opt-in path draws **no** RNG and stays replay-identical. `TunnelBridgeBuilder.buildRoadBridge(near, far, type, isTram=false, execute=true)`.
  - **Wiring**: `TownManager` lazily constructs its own `TunnelBridgeBuilder(map, prices, new Terraformer(map, prices))`. Opt-in behind `townBuildsEnabled`; the off path never reaches the bridge attempt and draws no extra RNG → determinism snapshot byte-identical.
  - **Simplifications (documented)**: scoped to **water** crossings (upstream also bridges rail + one-way roads); near head restricted to flat shore tiles (upstream permits sloped starts using the `max_bridge_length` branch for longer bridges); first-admissible (Wooden) type instead of a random roll; no parallel-bridge redundancy scan (town_cmd.cpp:1363-1375) or `CanRoadContinueIntoNextTile` layout check; `GrowTownWithTunnel` (town_cmd.cpp:1401-1458) not ported.
