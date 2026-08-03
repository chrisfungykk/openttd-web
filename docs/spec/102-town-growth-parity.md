# Spec 102 — Town growth parity (house selection, multi-tile, construction)

Upstream pin: OpenTTD 15.3 `14ec60f2` (PROVENANCE.md).
Sources: `src/town_cmd.cpp`, `src/house.h`, `src/town_map.h`,
`src/table/town_land.h`.

## 0. What is actually wrong

The v1.0.0 review compared our towns against `ref/screen_reference/city.png` and
found them flat and repetitive. The cause is **not** missing art. The retro tier
already carries all 127 completed-stage sprites *and* the construction-stage
rows (`src/render/data/town_land.ts`, 1760 rows). What starves it is
`src/sim/town.ts` `tryBuildHouse`, which filters the 110-house table down to
roughly 23 reachable entries and then never advances a construction stage:

| line | what it does | effect |
|---|---|---|
| `town.ts:711` | `h.climates.includes('T')` — hardcoded temperate | arctic/tropic/toyland houses unreachable in **every** climate |
| `town.ts:213`, `:708` | multi-tile gated on `townBuildsEnabled`, default `false` | no 2x2 towers, no stadium, no mall, no hotel — the whole skyline |
| `town.ts:715` | `h.population > 0` | parks, statues, fountains never grow |
| `town.ts:133-144` | `makeHouseTile` zeroes `m5` | every house is born finished; no scaffolding, ever |
| `town.ts:118` | statues are a `Set<number>` of company ids | the town-authority action changes a number and no tile |

So the phase is a sim fix that unlocks art already on disk (R4 then wires the
renderer to it and extends the 3D tier).

## 1. `HouseSpec` fields we are missing

`src/house.h:98-133`. Ours (`src/sim/data/houses.ts`) has min_year, population,
removal cost, name, rating decrease, mail generation, three acceptance levels,
size and a climate/zone list. Upstream additionally has, and we need:

| field | type | why |
|---|---|---|
| `probability` | `uint8_t`, standard value **16** | the pick is weighted by it (§2) |
| `building_flags` | `BuildingFlags` | size *and* `NotSloped` / `IsChurch` / `IsStadium` / `IsAnimated` |
| `random_colour[4]` | `Colours[4]` | per-house colour variation (R4 reads it) |
| `minimum_life` | `uint8_t` | years before the town may rebuild it |
| `max_year` | `Year` | we only stored `min_year` |
| `extra_flags` | `HouseExtraFlags` | `BuildingIsHistorical` (worldgen-only), `BuildingIsProtected` |
| `class_id` | `HouseClassID` | `HOUSE_NO_CLASS` for all originals; the counter cap keys off it |

### 1.1 `BuildingFlags` (`house.h:37-52`)

```
Size1x1 = 0, NotSloped = 1, Size2x1 = 2, Size1x2 = 3,
Size2x2 = 4, IsAnimated = 5, IsChurch = 6, IsStadium = 7
```
with the derived masks

```
BUILDING_HAS_1_TILE  = {1x1, 2x1, 1x2, 2x2}
BUILDING_2_TILES_X   = {2x1, 2x2}
BUILDING_2_TILES_Y   = {1x2, 2x2}
BUILDING_HAS_4_TILES = {2x2}
```

Note the naming trap: `Size2x1` sets `BUILDING_2_TILES_X` (it extends along +x),
`Size1x2` sets `BUILDING_2_TILES_Y`. Our `size: '2x1'` string means the same
thing and `houseFootprintTiles` already reads `W×H` from it, so the string stays
and the flags are derived from it — one source, not two.

### 1.2 `HouseZone` (`house.h:54-76`) — the climate mask

```
TownEdge = 0, TownOutskirt = 1, TownOuterSuburb = 2,
TownInnerSuburb = 3, TownCentre = 4,
ClimateSubarcticAboveSnow = 11, ClimateTemperate = 12,
ClimateSubarcticBelowSnow = 13, ClimateSubtropic = 14, ClimateToyland = 15
```

15.3 replaced the old `HZ_TEMP`/`HZ_SUBARTC` macros with this `EnumBitSet`. One
16-bit mask holds **both** the five town-radius zones and the five climate bits,
and the test is a single `hs.building_availability.All(zones)` where `zones` is
`{the tile's radius zone} ∪ {the map's climate bit}` (`town_cmd.cpp:2826-2836`):

```cpp
switch (landscape) {
  case Temperate: zones.Set(ClimateTemperate); break;
  case Arctic:    zones.Set(maxz > HighestSnowLine() ? ClimateSubarcticAboveSnow
                                                     : ClimateSubarcticBelowSnow); break;
  case Tropic:    zones.Set(ClimateSubtropic); break;
  case Toyland:   zones.Set(ClimateToyland); break;
}
```

Two things fall out of this that our string-list version got wrong:

1. **Arctic splits on the snow line per tile**, not per map. A house marked
   `Aa` is buildable only above the snow line and `Ab` only below, on the same
   map, decided by `GetTileMaxZ(tile) > HighestSnowLine()`. Our `climates`
   array already carries `Aa`/`Ab` — nothing read them.
2. `All(zones)` requires the spec's mask to contain **both** bits. A house that
   lists zone 4 and temperate is rejected at zone 3 *and* rejected on an arctic
   map, in one test.

## 2. `TryBuildTownHouse` (`town_cmd.cpp:2808-2936`)

The order of operations, which is also the order random values are consumed —
and therefore the thing determinism depends on:

1. `TownLayoutAllowsHouseHere` → `CanBuildHouseHere(tile, false)`. Bail if
   either fails. **No RNG yet.**
2. Compute `slope`, `maxz`, and `zones` (radius group + climate bit, §1.2).
3. **Build the candidate list**, in table order, keeping every spec where
   * `hs.building_availability.All(zones)`, and
   * `hs.enabled`, and
   * `hs.grf_prop.override_id == INVALID_HOUSE_ID`, and
   * the town's per-class (or per-id, when `class_id == HOUSE_NO_CLASS`)
     building counter is not at `UINT16_MAX`.

   Accumulate `probability_max += hs.probability` and push `(id, probability)`.
   **Still no RNG** — the list is a pure function of tile and calendar.
4. **Sample without replacement** while `probability_max > 0`:
   ```
   tile = base_tile                    // multi-tile placement moves `tile`
   r = RandomRange(probability_max)
   walk probs until cumulative > r     // linear, table order
   house = probs[i].first
   probability_max -= probs[i].second
   probs[i] = probs.back(); probs.pop_back()   // swap-remove, order NOT stable
   ```
   The swap-remove matters: after a rejection the list order changes, so a
   faithful port cannot use a stable `splice`.
5. Per-candidate rejections, each of which *continues the loop* rather than
   failing the call:
   * `BuildingIsHistorical` and not worldgen/editor;
   * `year < min_year || year > max_year`;
   * the one-of check — `IsChurch` → `TownFlag::HasChurch`, `IsStadium` →
     `TownFlag::HasStadium`; skip if the town already has one;
   * `NotSloped` and the tile is not `SLOPE_FLAT`;
   * the size check (§2.1), which may **move `tile`**.
6. `random_bits = Random()` — a second draw, taken only for a candidate that
   passed everything above.
7. NewGRF `CBID_HOUSE_ALLOW_CONSTRUCTION` (we have the callback machinery from
   D7-D12; wire it, since skipping it silently would diverge on GRF maps).
8. Set the one-of town flag, `BuildTownHouse(...)`, return true.

Falling out of the loop returns false: every candidate was tried and rejected.
That is the "sample without replacement, retry on failure" behaviour Q3 already
built `pickWeighted`/`takeCandidate` for (`spec 95 §1`) — this phase makes it
unconditional and gives it the real per-house probabilities instead of a
constant 16.

### 2.1 Multi-tile placement (`town_cmd.cpp:2631-2773`)

`CheckFree2x2Area(tile, z, noslope)` — the tile itself plus the three tiles
reached by walking `DIAGDIR_SE`, `SW`, `NW` in turn, each accumulating onto the
previous (so the walk traces the 2x2 block), each of which must pass
`CheckBuildHouseSameZ`.

`CheckBuildHouseSameZ(tile, z, noslope)` = `CanBuildHouseHere(tile, noslope)`
and `GetTileMaxZ(tile) == z`. Note it compares **max Z**, not flatness: a house
may sit on a slope and get a flattening foundation, as long as every tile of it
reaches the same top height. Our current code demands `Slope.Flat` on all
footprint tiles, which is stricter than upstream and is part of why big houses
are rare even with `townBuildsEnabled` on.

`CheckTownBuild2House(&tile, t, maxz, noslope, second, modes)` — try
`tile + second`; if that fails, try `tile + Reverse(second)` and, if it works,
**move `tile` there** (the north tile of the pair becomes the other one).
`Size2x1` passes `DIAGDIR_SW`, `Size1x2` passes `DIAGDIR_SE`.

`CheckTownBuild2x2House(&tile, ...)` — walk `d` over `SE, SW, NW, END`,
each step first testing the current `tile2` with `TownLayoutAllows2x2HouseHere`
+ `CheckFree2x2Area`, and on failure stepping `tile2 += Reverse(d)`, i.e. going
clockwise around the four possible north-corners of a 2x2 that covers the
original tile. First hit wins and moves `tile`.

The `tile = base_tile` reset at the top of the sampling loop exists precisely
because these three move it: without the reset, a rejected 2x2 would leave the
next 1x1 candidate building at the wrong place.

### 2.2 `MakeTownHouse` (`town_cmd.cpp:2565`) — the tile ids

```cpp
ClearMakeHouseTile(tile,               t, counter, stage,   type, ...);
if (2_TILES_Y)   ClearMakeHouseTile(tile + (0,1), t, counter, stage, ++type, ...);
if (2_TILES_X)   ClearMakeHouseTile(tile + (1,0), t, counter, stage, ++type, ...);
if (HAS_4_TILES) ClearMakeHouseTile(tile + (1,1), t, counter, stage, ++type, ...);
```

The `++type` is the point: **the parts of a multi-tile house have consecutive
`HouseID`s**, north tile first, then +y, then +x, then +xy. That is why the
table has those population-0, empty-climate rows at 0x08, 0x15-0x17, 0x21…
that our extraction faithfully copied and our code then filtered out with
`population > 0`. They are not junk rows — they are the *other tiles* of the
houses above them, and rendering reads the per-tile id to pick the right
quarter of the sprite. Removing the `population > 0` filter without
understanding this would make them independently buildable, which is wrong; the
correct rule is that only specs with `BUILDING_HAS_1_TILE` set are candidates,
and the continuation rows do not have it.

## 3. Construction stages (`town_map.h:184-240`, `town_cmd.cpp:489-523`)

While a house is **under construction**, `m5` is:

```
bits 0-2  construction tick counter
bits 3-4  building stage (0..3; TOWN_HOUSE_COMPLETED = 3)
```

`IncHouseConstructionTick` is `AB(m5, 0, 5, 1)` — add 1 to the **combined
5-bit field**, so the tick counter rolls over into the stage automatically.
When the stage field reaches 3, `SetHouseCompleted(t, true)` sets `m3` bit 7 and
`m5` is **repurposed as the house age** (`ResetHouseAge` zeroes it,
`IncrementHouseAge` counts up, capped at `0xFF`). `GetHouseBuildingStage`
therefore returns `TOWN_HOUSE_COMPLETED` for a completed house without reading
the stage bits at all — they no longer mean that.

`AdvanceHouseConstruction(tile)` fans out over the footprint by the same flag
tests as `MakeTownHouse`, calling `AdvanceSingleHouseConstruction` per tile,
which:

1. `IncHouseConstructionTick`; return if the tick did not wrap to 0;
2. fire the construction-stage-changed animation trigger;
3. if now completed, `ChangePopulation(town, spec.population)` and
   `ResetHouseAge` — **the population lands when the house finishes, not when
   it starts**. Our code adds it at placement.

Initial values, from `BuildTownHouse` (`town_cmd.cpp:2775`):

```cpp
uint8_t construction_counter = 0, construction_stage = 0;
if (_generating_world || editor || house_completed) {
  uint32_t construction_random = Random();
  construction_stage = TOWN_HOUSE_COMPLETED;
  if (_generating_world && !historical && Chance16(1, 7))
      construction_stage = GB(construction_random, 0, 2);
  if (construction_stage == TOWN_HOUSE_COMPLETED) ChangePopulation(t, hs->population);
  else construction_counter = GB(construction_random, 2, 2);
}
```

So: during **worldgen** houses are born complete, except a 1-in-7 chance of
starting at a random stage 0..3 (which is what makes a freshly generated town
have a few scaffolded buildings). During **play** they start at stage 0 with
counter 0 and tick up. `MakeHouseTile` writes `m5 = completed ? 0 : (stage << 3 | counter)`.

## 4. Statues (`town_cmd.cpp:3473-3544`)

`TownActionBuildStatue` is a **spiral search of radius 9** from `t->xy`
(`SpiralTileSequence(t->xy, 9)`), with a preference order:

1. any clear or tree tile that `CheckClearTile` accepts → take immediately;
2. otherwise, within the first `STATUE_NUMBER_INNER_TILES = 25` tiles, remember
   the first *house* tile that can be cleared, and stop at tile 25 if one was
   found (this protects central houses only outside the inner ring);
3. outside the inner ring, the first clearable house tile wins immediately.

On execute: clear the tile, `BuildObject(OBJECT_STATUE, best, company, town)`,
set the company's bit in `t->statues`, mark dirty. `CheckClearTile` runs the
clear as `OWNER_NONE` via a `Backup<CompanyID>`, so ownership does not block it.

Ours records the company id in a `Set` and places nothing. The statue object
type exists (`src/sim/objects.ts`), so this is a placement port, not a new
subsystem.

## 5. Our implementation plan

### 5.1 `src/sim/data/houses.ts`

Add `probability`, `buildingFlags` (as a small bitfield mirroring §1.1),
`randomColours: [number,number,number,number]`, `minLife`, `maxYear`,
`extraFlags`, `classId` to `HouseSpec`, extracted from `town_land.h` the same
mechanical way the existing fields were. The `climates`/`zones` arrays stay as
the authored form and a derived `availability` mask is computed once at module
load, so the hot path does one integer `AND` rather than two array scans.

### 5.2 `src/sim/town.ts`

* `zonesForTile(t, tile)` → the 16-bit mask, climate bit chosen by
  `state.climate` and, for arctic, `tileMaxZ(tile) > snowLine`.
* `tryBuildHouse` rewritten to §2's order exactly: build the weighted candidate
  list (no RNG), then sample-without-replacement with swap-remove, applying the
  per-candidate rejections in upstream's order, moving `tile` for multi-tile
  placements and resetting it each iteration.
* Drop the `climates.includes('T')` filter, the `allowMulti` gate and the
  `population > 0` filter; replace the last with `BUILDING_HAS_1_TILE`.
* Slope rule relaxed to upstream's: `CheckBuildHouseSameZ` compares max-Z, and
  only `NotSloped` houses demand flat.
* Construction stages: `makeHouseTile` gains `stage`/`counter` parameters and
  writes `m5`; a `advanceHouseConstruction` in the tile loop ticks them;
  population moves to completion.
* `t.statues` becomes real tile placement via the spiral search.
* `townBuildsEnabled` stops gating house size. It still gates the *road-layout*
  work T5-T7 added, which is a different feature; the flag keeps that meaning
  and the field comment says so.

### 5.3 Save v15

New per-tile state is in `m5`, which is already saved — no format change there.
What is new in the **town** record: nothing (statues move from a `Set<number>`
of company ids to the same `Set` plus placed objects, and objects already save).
The version bump is for the **house age counters** and the per-house colour
index, which need a slot: `m1` currently holds a zeroed random-bits byte, and
that is exactly what upstream stores there (`MakeHouseTile: t.m1() = random_bits`).
So v15 writes the random-bits byte and loaders at v ≤ 14 default it to 0, which
reproduces today's uniform appearance for an old save rather than randomising a
world that was saved without it.

## 6. Determinism

**This phase moves worldgen hashes and that is expected.** Three separate
reasons, any one of which would do it: the candidate list is bigger (so
`RandomRange(probability_max)` is drawn against a different modulus), the
probabilities are per-house instead of a constant, and worldgen now draws a
second `Random()` for the construction stage on 1-in-7 houses.

The rebaseline rule from the memory applies and is not optional: **prove two
fresh processes replay byte-identically before running `vitest -u`.** A changed
hash that is *also* nondeterministic looks exactly like a changed hash that is
deterministic, and only the second one is allowed to be blessed.

## 7. Tests

* **House-mix distribution** — grow a town to maturity from a fixed seed and
  assert the built set contains at least one 2x2, at least one stadium or mall,
  and at least one population-0 amenity (park/statue/fountain). Today all three
  counts are zero, which is the bug in one line.
* **Climate reachability** — on an arctic map, houses marked `Aa` appear only
  above the snow line and `Ab` only below; on a tropic map, `S` houses appear
  and `T`-only houses do not.
* **Construction stages** — a house built during play starts at stage 0, ticks
  through 1, 2, 3, and only then adds its population to the town; a house built
  during worldgen is complete unless it drew the 1-in-7.
* **Multi-tile integrity** — every tile of a 2x2 carries consecutive house ids;
  clearing one tile clears all four; `numHouses` counts the house once.
* **Statue placement** — the town-authority action places an object tile within
  radius 9 and prefers clear land over houses.
* **Save round-trip** — v15 writes and reads stages, ages and random bits; a v14
  save loads with them defaulted and no house changes appearance.
