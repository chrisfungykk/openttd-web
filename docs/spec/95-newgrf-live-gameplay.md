# 95 — NewGRF into live gameplay: houses and industries (Q3)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

N4 parsed feature 0x07 and N5 parsed 0x0A/0x09, correctly and completely. Both
recorded the same deferral: the specs are never consulted by the town growth
loop or the industry tick, so a GRF that redefines every house in the game
changes nothing. Q1 made those specs loadable, translated and named; Q2 gave
their tiles an animation frame. Q3 is where they take effect.

Also here, because they are the same wiring: `IndustryBehaviour`'s two
world-affecting flags, the per-pair input multiplier, and per-tile industry
layouts replacing our `w × h` rectangle.

---

## §1 — House selection (`TryBuildTownHouse`, town_cmd.cpp:2814-2936)

Our `tryBuildHouse` (town.ts:651) filters `HOUSE_SPECS` by climate letter, zone
and year, then picks **uniformly** from the survivors:

```ts
const spec = candidates[(r >>> 16) % candidates.length]!;
```

Upstream picks by **weight**, and the weights are the whole point of a house
set. `TryBuildTownHouse`:

```cpp
HouseZones zones = GetTownRadiusGroup(t, tile);
switch (_settings_game.game_creation.landscape) {
    case LandscapeType::Temperate: zones.Set(HouseZone::ClimateTemperate); break;
    case LandscapeType::Arctic:    zones.Set(maxz > HighestSnowLine() ? HouseZone::ClimateSubarcticAboveSnow
                                                                     : HouseZone::ClimateSubarcticBelowSnow); break;
    case LandscapeType::Tropic:    zones.Set(HouseZone::ClimateSubtropic); break;
    case LandscapeType::Toyland:   zones.Set(HouseZone::ClimateToyland); break;
}

static std::vector<std::pair<HouseID, uint>> probs;
uint probability_max = 0;
for (const auto &hs : HouseSpec::Specs()) {
    if (!hs.building_availability.All(zones) || !hs.enabled ||
        hs.grf_prop.override_id != INVALID_HOUSE_ID) continue;
    if (hs.class_id != HOUSE_NO_CLASS) {
        if (t->cache.building_counts.class_count[hs.class_id] == UINT16_MAX) continue;
    } else {
        if (t->cache.building_counts.id_count[hs.Index()] == UINT16_MAX) continue;
    }
    uint cur_prob = hs.probability;
    probability_max += cur_prob;
    probs.emplace_back(hs.Index(), cur_prob);
}
```

Five things our version does not do, in order of how much they matter:

1. **`probability` weights the pick.** The accumulate-and-subtract loop:

   ```cpp
   while (probability_max > 0) {
       uint r = RandomRange(probability_max);
       uint i;
       for (i = 0; i < probs.size(); i++) {
           if (probs[i].second > r) break;
           r -= probs[i].second;
       }
       HouseID house = probs[i].first;
       probability_max -= probs[i].second;
       probs[i] = probs.back(); probs.pop_back();   // remove tested house
       ...
   }
   ```

2. **It is sampling without replacement, and the loop retries.** A house that
   fails a later check (year, slope, callback) is *removed* and another is
   drawn, rather than the whole attempt failing. Our single-shot pick gives up.

3. **`min_year`/`max_year` are checked after the pick, not before** (:2893) —
   which matters because it changes what `probability_max` was computed over,
   and therefore the odds for every other house.

4. **An overridden original is excluded** (`grf_prop.override_id !=
   INVALID_HOUSE_ID`) — the same `override_id` §2 sets.

5. **`CBID_HOUSE_ALLOW_CONSTRUCTION`** (:2923) gets the last word:

   ```cpp
   if (hs->callback_mask.Test(HouseCallbackMask::AllowConstruction)) {
       uint16_t callback_res = GetHouseCallback(CBID_HOUSE_ALLOW_CONSTRUCTION, 0, 0, house, t, tile, {}, true, random_bits);
       if (callback_res != CALLBACK_FAILED && !Convert8bitBooleanCallback(...)) continue;
   }
   ```

The climate mask is where our two representations meet: `HOUSE_SPECS` carries
climate *letters* (`'T'`, `'Ab'`, `'Aa'`, `'S'`, `'Y'`) and a GRF spec carries
prop 0x13's packed `HouseZones` word, whose climate bits are 11-15
(`ClimateSubarcticAboveSnow = 11`, `Temperate = 12`, `SubarcticBelowSnow = 13`,
`Subtropic = 14`, `Toyland = 15`). N4 already ported `packHouseZones` /
`unpackHouseZones` with the bits-5-10 gap; Q3 adds the letter↔bit bridge so one
candidate list can hold both kinds of spec.

**Arctic splits on the snow line, not on the climate.** `maxz >
HighestSnowLine()` picks *above* or *below* — so an arctic map has two
different house rosters by altitude, which is why `HOUSE_SPECS` has both `Aa`
and `Ab` letters and why passing "arctic" alone is not enough.

---

## §2 — The house override registry

Prop 0x15 (newgrf_act0_houses.cpp:227-238):

```cpp
case 0x15: {
    uint8_t override_id = buf.ReadByte();
    if (override_id >= NEW_HOUSE_OFFSET) { GrfMsg(2, ...); continue; }
    _house_mngr.Add(id, _cur_gps.grffile->grfid, override_id);
    break;
}
```

Note the guard: you may only override an **original** house (id < 110). N4
stores this as a raw `overrideId` byte and says the registry effect is
deferred — this is that effect.

`OverrideManagerBase::Add` (newgrf_commons.cpp:63-70) is **first-wins**:

```cpp
if (this->entity_overrides[entity_type] != this->invalid_id) return;
```

A second GRF claiming the same original is ignored, not layered. Q1 ported
`Add` and `claimOverrides`; Q3 supplies the caller.

Consumption is at *lookup* time, not draw time (house.h:140-144):

```cpp
inline HouseID GetTranslatedHouseID(HouseID hid) {
    const HouseSpec *hs = HouseSpec::Get(hid);
    return hs->grf_prop.override_id == INVALID_HOUSE_ID ? hid : hs->grf_prop.override_id;
}
```

and `GetHouseType(Tile)` (town_map.h:60-63) runs every map read through it. So
an existing house tile whose original was overridden *becomes* the new house
without the map being rewritten — the translation is on read.

**Our tile encoding caps house ids at 511**, not upstream's 4096:
`makeHouseTile` packs the id into `m3` bit 0 plus `m4` (town.ts:130-140,
`getHouseType` at :162). That covers the 110 originals plus 401 GRF houses,
which is more than any real house set, but it is a real limit and is recorded
here rather than discovered later.

### Variables 0x61 and 0x67

```cpp
case 0x61: {   // newgrf_house.cpp:368-375 — count of a *new* house by local id
    const HouseSpec *hs = HouseSpec::Get(this->house_id);
    if (!hs->grf_prop.HasGrfFile()) return 0;
    HouseID new_house = _house_mngr.GetID(parameter, hs->grf_prop.grfid);
    return new_house == INVALID_HOUSE_ID ? 0 : GetNumHouses(new_house, this->town);
}

case 0x67: {   // newgrf_house.cpp:436-445 — GRF id of a nearby house tile
    TileIndex testtile = GetNearbyTile(parameter, this->tile);
    if (!IsTileType(testtile, MP_HOUSE)) return 0xFFFFFFFF;
    HouseID house_id = GetHouseType(testtile);
    if (house_id < NEW_HOUSE_OFFSET) return 0;
    return _house_mngr.GetGRFID(house_id);
}
```

Both need the override manager, which is why N4 could not answer them: 0x61
translates a *GRF-local* id through `GetID`, and 0x67 returns **0** for an
original house and `0xFFFFFFFF` for a non-house tile — two different "no"
answers that a caller can tell apart.

---

## §3 — House cargo acceptance

Four properties feed one array (newgrf_act0_houses.cpp):

- **0x0F** (:187-202) — a **signed** byte. Positive selects goods/candy by
  climate, negative selects food/fizzy drinks; the *magnitude* is the
  acceptance level, written to slot 2:

  ```cpp
  int8_t goods = buf.ReadByte();
  CargoType cargo_type = (goods >= 0) ? (…GOODS/CANDY…) : (…FOOD/FIZZY_DRINKS…);
  if (!IsValidCargoType(cargo_type)) goods = 0;
  housespec->accepts_cargo[2] = cargo_type;
  housespec->cargo_acceptance[2] = abs(goods);
  ```

- **0x1E** (:278-298) — a packed dword, one translated cargo per byte, with
  `0xFFFFFFFF` meaning "leave everything alone".
- **0x20** (:304-311) — a *watch list*, not an acceptance list: it sets bits in
  `watched_cargoes`, which only var 0x64 reads.
- **0x23** (:322-343) — variable-length `(cargo, acceptance)` pairs replacing
  both arrays, and the one property here that can **disable the GRF**
  (`STR_NEWGRF_ERROR_LIST_PROPERTY_TOO_LONG` → `CIR_DISABLED`) when the count
  exceeds the array.

Runtime acceptance (`AddAcceptedCargoOfHouse`, town_cmd.cpp:805-864) layers two
callbacks over the table:

```cpp
if (hs->callback_mask.Test(HouseCallbackMask::AcceptCargo)) {
    uint16_t callback = GetHouseCallback(CBID_HOUSE_ACCEPT_CARGO, …);
    if (callback != CALLBACK_FAILED) {
        accepts[0] = GetCargoTranslation(GB(callback,  0, 5), …);
        accepts[1] = GetCargoTranslation(GB(callback,  5, 5), …);
        accepts[2] = GetCargoTranslation(GB(callback, 10, 5), …);
    }
}
if (hs->callback_mask.Test(HouseCallbackMask::CargoAcceptance)) {
    uint16_t callback = GetHouseCallback(CBID_HOUSE_CARGO_ACCEPTANCE, …);
    if (callback != CALLBACK_FAILED) {
        AddAcceptedCargoSetMask(accepts[0], GB(callback, 0, 4), …);
        AddAcceptedCargoSetMask(accepts[1], GB(callback, 4, 4), …);
        if (_settings_game.game_creation.landscape != LandscapeType::Temperate && HasBit(callback, 12)) {
            AddAcceptedCargoSetMask(GetCargoTypeByLabel(CT_FOOD), GB(callback, 8, 4), …);
        } else {
            AddAcceptedCargoSetMask(accepts[2], GB(callback, 8, 4), …);
        }
        return;
    }
}
for (uint8_t i = 0; i < lengthof(accepts); i++) {
    AddAcceptedCargoSetMask(accepts[i], hs->cargo_acceptance[i], …);
}
```

Two details worth pinning: `CBID_HOUSE_ACCEPT_CARGO` supplies **5-bit** cargo
ids while `CBID_HOUSE_CARGO_ACCEPTANCE` supplies **4-bit** amounts, and the
second callback **returns early** — its answer replaces the table entirely,
where the first only substitutes the cargo *types* and leaves the amounts.

Bit 12 is a non-temperate special case: set, slot 2's amount goes to food
rather than to whatever `accepts[2]` says.

---

## §4 — `IndustryBehaviour`

`industrytype.h:59-82`, and **the plan's flag names were wrong** — they came
from an older OpenTTD. The real enum at this pin:

```cpp
enum class IndustryBehaviour : uint8_t {
    PlantFields = 0,        CutTrees = 1,            BuiltOnWater = 2,
    Town1200More = 3,       OnlyInTown = 4,          OnlyNearTown = 5,
    PlantOnBuild = 6,       DontIncrProd = 7,        Before1950 = 8,
    After1960 = 9,          AIAirShipRoutes = 10,    AirplaneAttacks = 11,
    ChopperAttacks = 12,    CanSubsidence = 13,
    ProdMultiHandling = 14, ProdCallbackRandom = 15, NoBuildMapCreation = 16,
    CanCloseLastInstance = 17, CargoTypesUnlimited = 18, NoPaxProdClamp = 19,
};
using IndustryBehaviours = EnumBitSet<IndustryBehaviour, uint32_t>;
```

`BuiltOnDesert`, `BuiltOnSnow`, `AiCreatesAirSupply`, `AiCreatesShipSupply`,
`DontIncrTwice` and `NoProduceGrowth` **do not exist** here. Where they went:

- Desert/snow siting is not a flag at all — it is a `check_proc` dispatch table
  (industry_cmd.cpp:1258-1400): `CheckNewIndustry_Forest` is the arctic
  snow-line test, `CheckNewIndustry_Water` is desert-only,
  `CheckNewIndustry_Plantation` is desert-excluded, `CheckNewIndustry_Lumbermill`
  is rainforest.
- Air and ship AI routing merged into the single `AIAirShipRoutes`.
- "Don't increase production" is `DontIncrProd`, and its runtime test is gated
  on temperate (`industry_cmd.cpp:2755, 2924`).
- Nothing suppresses generic production growth; `NoPaxProdClamp` only skips the
  passenger clamp.

Our `IndustrySpec` (data/industries.ts:11-22) has no behaviour field at all —
`life` plus a `size` pair is the whole model — so Q3 adds one. The first two
consumers are the flags that change the world.

### `PlantFields` (industry_cmd.cpp:1048-1097)

Invoked from the production tick with a `Chance16(1, 8)` roll, then:

```cpp
static void PlantFarmField(TileIndex tile, IndustryID industry)
{
    if (landscape == Arctic) { if (GetTileZ(tile) + 2 >= GetSnowLine()) return; }
    uint32_t r = (Random() & 0x303) + 0x404;
    if (landscape == Arctic) r += 0x404;
    uint size_x = GB(r, 0, 8);
    uint size_y = GB(r, 8, 8);
    TileArea ta(tile - TileDiffXY(min(TileX(tile), size_x / 2), min(TileY(tile), size_y / 2)), size_x, size_y);
    ta.ClampToMap();
    if (ta.w == 0 || ta.h == 0) return;
    int count = 0;
    for (TileIndex cur_tile : ta) count += IsSuitableForFarmField(cur_tile, false, false);
    if (count * 2 < ta.w * ta.h) return;          // over half must be suitable
    r = Random();
    uint counter = GB(r, 5, 3);
    uint field_type = GB(r, 8, 8) * 9 >> 8;       // 0..8
    for (TileIndex cur_tile : ta) {
        if (IsSuitableForFarmField(cur_tile, true, true)) {
            MakeField(cur_tile, field_type, industry);
            SetClearCounter(cur_tile, counter);
        }
    }
    int type = 3;
    if (landscape != Arctic && landscape != Tropic) type = _plantfarmfield_type[Random() & 0xF];
    SetupFarmFieldFence(ta.tile, ta.h, type, DIAGDIR_NE);
    SetupFarmFieldFence(ta.tile, ta.w, type, DIAGDIR_NW);
    SetupFarmFieldFence(ta.tile + TileDiffXY(ta.w - 1, 0), ta.h, type, DIAGDIR_SW);
    SetupFarmFieldFence(ta.tile + TileDiffXY(0, ta.h - 1), ta.w, type, DIAGDIR_SE);
}
```

The size roll is the fiddly part: `(Random() & 0x303) + 0x404` gives each axis
4-7 tiles, arctic adds 4 more to each, and the **half-suitable** test
(`count * 2 < ta.w * ta.h`) aborts the whole field rather than planting a
sparse one. `PlantRandomFarmField` (:1099-1107) offsets by `Random() % 31 - 16`
around the industry. There is no `MaybePlantFarmField`; the gate is inline in
the tick.

### `CutTrees` (industry_cmd.cpp:1113-1141)

```cpp
static void ChopLumberMillTrees(Industry *i)
{
    auto itp = std::begin(i->produced);
    if (itp == std::end(i->produced) || !IsValidCargoType(itp->cargo)) return;
    for (TileIndex tile_cur : i->location) {
        if (i->TileBelongsToIndustry(tile_cur)) { if (!IsIndustryCompleted(tile_cur)) return; }
    }
    for (auto tile : SpiralTileSequence(i->location.tile, 40)) {
        if (!IsTileType(tile, MP_TREES) || GetTreeGrowth(tile) < TreeGrowthStage::Grown) continue;
        Command<CMD_LANDSCAPE_CLEAR>::Do(DoCommandFlag::Execute, tile);
        itp->waiting = ClampTo<uint16_t>(itp->waiting + ScaleByCargoScale(45, false));
        break;                                    // one tree per call
    }
}
```

A 40-tile spiral, **one grown tree per call**, +45 units of the first produced
cargo. There is no separate search function — the spiral is inlined. This is
what N1 meant: without it a lumber mill produces nothing at all.

### The production tick (industry_cmd.cpp:1160-1231)

```cpp
i->counter--;
if (indsp->callback_mask.Test(IndustryCallbackMask::Production256Ticks)) {
    if (i->counter % ScaleByInverseCargoScale(Ticks::INDUSTRY_PRODUCE_TICKS, false) == 0) {
        IndustryProductionCallback(i, 1);
        ProduceIndustryGoodsHelper(i, false);
    }
}
if ((i->counter % Ticks::INDUSTRY_PRODUCE_TICKS) == 0) {
    if (!indsp->callback_mask.Test(IndustryCallbackMask::Production256Ticks)) ProduceIndustryGoodsHelper(i, true);
    if (indbehav.Test(IndustryBehaviour::PlantFields)) { … Chance16(1, 8) … PlantRandomFarmField(i); }
    if (indbehav.Test(IndustryBehaviour::CutTrees)) { … (i->counter % INDUSTRY_CUT_TREE_TICKS) == 0 … ChopLumberMillTrees(i); }
    TriggerIndustryRandomisation(i, IndustryRandomTrigger::IndustryTick);
    TriggerIndustryAnimation(i, IndustryAnimationTrigger::IndustryTick);
}
```

`INDUSTRY_PRODUCE_TICKS = 256`, `INDUSTRY_CUT_TREE_TICKS = 512`
(timer_game_tick.h:82-84) — trees are chopped at *half* the production
cadence. The counter **decrements**, which matters for the modulo.

Note the branch: a GRF with the `Production256Ticks` callback mask takes the
callback path *instead of* the default helper, not in addition to it.

The callback ids are `CBID_INDUSTRY_PRODUCTION_CHANGE = 0x29` and
`CBID_INDUSTRY_MONTHLYPROD_CHANGE = 0x35` (newgrf_callbacks.h:113, 155) —
**not** a `CBID_INDUSTRY_PRODUCE_CARGO`, which does not exist. Inside
`IndustryProductionCallback` (newgrf_industries.cpp:605-674) the version split
is on `group->version`: 0/1 index `subtract_input[i]`/`add_output[i]`
positionally, ≥2 dereference by cargo id (:645-668). `ProdMultiHandling` makes
the multiplier `ind->prod_level` (:611), and an `again` field re-runs the
whole callback (:671).

---

## §5 — Per-pair input multiplier and per-tile layouts

`Industry.acceptCargo` (industry.ts:93-105) applies one flat constant:

```ts
const add = Math.floor((incoming * DEFAULT_INPUT_MULTIPLIER) / 256);
```

`DEFAULT_INPUT_MULTIPLIER` is 256, i.e. 1:1 for every input against every
output. Upstream's is a **matrix** (industrytype.h:118):

```cpp
uint16_t input_cargo_multiplier[INDUSTRY_NUM_INPUTS][INDUSTRY_NUM_OUTPUTS];
```

applied at economy.cpp:1161:

```cpp
itp->waiting = ClampTo<uint16_t>(itp->waiting +
    (ita->waiting * indspec->input_cargo_multiplier[ita - begin(i->accepted)][itp - begin(i->produced)] / 256));
```

The temperate factory row (build_industry.h:1215) is `256, 256, 256` — all
1.0× — which is why our flat constant has been indistinguishable so far, and
why replacing it with a default-256 matrix changes nothing until a GRF or a
non-temperate row says otherwise.

**Per-tile layouts** (industrytype.h:92-98):

```cpp
struct IndustryTileLayoutTile { TileIndexDiffC ti; IndustryGfx gfx; };
using IndustryTileLayout = std::vector<IndustryTileLayoutTile>;
```

with tables like (build_industry.h:23-32):

```cpp
static const IndustryTileLayout _tile_table_coal_mine_0 {
    MK(1, 1, 0), MK(1, 2, 2), MK(0, 0, 5), MK(1, 0, 6), MK(2, 0, 3), MK(2, 2, 3),
};
```

**Six tiles inside a 3×3 bounding box** — the coal mine is not a rectangle, and
our `size: [4, 4]` both over-reserves and mis-shapes it. Layout choice is a
random start followed by a walk over all of them (industry_cmd.cpp:2106-2114):

```cpp
size_t layout = RandomRange((uint32_t)num_layouts);
for (size_t j = 0; j < num_layouts; j++) {
    layout = (layout + 1) % num_layouts;
    ret = CreateNewIndustryHelper(tile, it, flags, indspec, layout, …);
    if (ret.Succeeded()) break;
}
```

so a layout that does not fit is not a failure — the next one is tried. Note
`layout` is incremented *before* first use, so the initial `RandomRange` value
is the last one tried, not the first.

---

## §6 — Determinism

Everything here is opt-in behind the existing `enableGrfGameplay()`-style flag
added in this phase, for one specific reason: **§1 changes the RNG draw
sequence**. Upstream's weighted pick consumes a different number of random
values than our uniform one, so switching unconditionally would move every
worldgen hash even with no GRF loaded. The flag is what keeps the corpus
byte-identical.

The per-pair multiplier and behaviour flags default to values that reproduce
today's arithmetic exactly (a full 256 matrix, no behaviour bits), so those two
are safe without a flag — but they ride the same one for a single switch.
