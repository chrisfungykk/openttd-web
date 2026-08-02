# 83 — NewGRF industries + industry tiles (features 0x0A, 0x09)

Upstream (pinned 15.3, `14ec60f2`):
- `src/newgrf/newgrf_act0_industries.cpp:32-62` (`IgnoreIndustryTileProperty`), `:72-202` (`IndustrytilesChangeInfo`, props 0x08-0x14), `:210-297` (`IgnoreIndustryProperty`), `:304-327` (`ValidateIndustryLayout`), `:337-702` (`IndustriesChangeInfo`, props 0x08-0x29)
- `src/newgrf_industries.cpp:1-165` (`MapNewGRFIndustryType`, `GetIndustryIDAtOffset`, `GetClosestIndustry`, `GetCountAndDistanceOfClosestInstance`), `:165-428` (`IndustriesScopeResolver::GetVariable`), `:430-699` (callbacks, `IndustryProductionCallback`)
- `src/newgrf_industrytiles.cpp:1-200` (`GetNearbyIndustryTileInformation`, `GetRelativePosition`, `IndustryTileScopeResolver::GetVariable`)
- `src/newgrf.h:78-79` (`GSF_INDUSTRYTILES`=0x09, `GSF_INDUSTRIES`=0x0A)
- `src/newgrf_commons.h:303` (`GetNearbyTile(..., bool signed_offsets = true, ...)`)
- `src/industry_type.h:33-60` (id-space + array-size constants, `IndustryAnimationTrigger`)
- `src/industry_map.h:54` (`GFX_WATERTILE_SPECIALCHECK`=255)
- `src/industrytype.h:24-82` (`IndustryLifeType`, `IndustryBehaviour`)
- `src/newgrf_callbacks.h:378-409` (`IndustryCallbackMask`, `IndustryTileCallbackMask`)

Template style/precedent: `docs/spec/82-newgrf-houses.md` (copy-once allocator — industries/tiles match this), `docs/spec/81-newgrf-objects.md` (allocate-every-time allocator — industries/tiles do **not** match this).

## 0. Relationship to existing code

Sits alongside `src/sim/industry.ts` (live sim, untouched) and `src/sim/data/industries.ts` (37-row base spec table, untouched). This phase is parse+resolve only, same footprint as N2/N3/N4: two new files, `src/sim/newgrf_industries.ts` (feature 0x0A) and `src/sim/newgrf_industry_tiles.ts` (feature 0x09), each self-contained (own registry, own scan loop, own variable resolver), no import of `industry.ts`/`save.ts`, no `SAVE_VERSION` bump.

## 1. Allocator policy verdict

**Both features use the houses-style copy-once-from-substitute allocator, not the objects-style allocate-blank-overwrite-every-occurrence allocator.**

Industries (`newgrf_act0_industries.cpp:~500`, prop 0x08 handling inline in `IndustriesChangeInfo`'s id loop):
```
if (indspec == nullptr) {
    indspec = std::make_unique<IndustrySpec>(_origin_industry_specs[subs_id]);
    indspec->enabled = true;
    indspec->grf_prop.local_id = industry;
    ...
    _industry_specs[industry] = std::move(indspec);
}
```
only runs the **first** time a given id is seen with prop 0x08; subsequent 0x08 records for the same id are pure byte-consuming no-ops (subs_id is still read and validated, but discarded).

Industry tiles (`newgrf_act0_industries.cpp:~95`, `IndustrytilesChangeInfo` prop 0x08): identical shape —
```
if (tsp == nullptr) {
    tsp = std::make_unique<IndustryTileSpec>(_industry_tile_specs[subs_id]);
    tsp->enabled = true;
    tsp->grf_prop.local_id = indt;
    ...
}
```
first-occurrence-only, same as industries and houses.

**Asymmetry vs. houses**: houses' 0x08 supports `subs_id == 0xFF` meaning "disable this original house in place" (spec 82 §2). Industries' 0x08 has the **same** 0xFF-disable branch (`if (subs_id == 0xFF) { /* disable original */ }`, matching houses exactly). Industry **tiles'** 0x08 has **no** 0xFF-disable branch at all — `subs_id` is simply range-checked against `NEW_INDUSTRYTILEOFFSET` (175) and 0xFF fails that check like any other out-of-range value (rejected, not treated as a sentinel). This port models the difference: `IndustrySpecRegistry.allocate` accepts a disable path for `subs_id === 0xFF`; `IndustryTileSpecRegistry.allocate` does not.

Forced fields on first allocation (mirrors houses' forced-clear of `IsChurch`/`IsStadium`):
- Industries: `checkProc` forced to `CHECK_NOTHING` (0) — the substitute's original placement-check procedure is never inherited by a new GRF-defined industry.
- Industry tiles: `animProduction`/`animNext` forced to `INDUSTRYTILE_NOANIM` (0xFF) — the substitute's animation state is not inherited.

## 2. Property tables

### 2.1 Industries (feature 0x0A), `IndustriesChangeInfo`

| Prop | Field | Width/shape | Notes |
|---|---|---|---|
| 0x08 | substitute + allocate | byte | see §1; 0xFF = disable original |
| 0x09 | override id | byte | requires an already-allocated id (like every non-0x08 prop); registers into a global-override manager (deferred — no cross-GRF registry in this port; raw id stored, `>= NEW_INDUSTRYOFFSET` rejected same as upstream) |
| 0x0A | layout list | variable | see §3 |
| 0x0B | `life_type` | byte, **bitset** | see §7 — NOT a mutually-exclusive enum |
| 0x0C | closure msg | word | string id, deferred |
| 0x0D | production-up msg | word | string id, deferred |
| 0x0E | production-down msg | word | string id, deferred |
| 0x0F | cost multiplier | byte | |
| 0x10 | produced cargo (classic) | 2 × byte | `INDUSTRY_ORIGINAL_NUM_OUTPUTS`=2 of 16 slots — see §4 |
| 0x11 | accepted cargo (classic) | 3 × byte + 1 unused byte | `INDUSTRY_ORIGINAL_NUM_INPUTS`=3 of 16 slots; trailing byte read and discarded ("Unnused, eat it up") — see §4 |
| 0x12 | production rate, slot 0 | byte | **one byte, one slot** — NOT paired with 0x13 into a 2-byte read; each of 0x12/0x13 is its own property occurrence (`production_rate[prop-0x12]`) |
| 0x13 | production rate, slot 1 | byte | see 0x12 |
| 0x14 | minimal cargo distributed | byte | |
| 0x15 | random sound effects | list (byte count + N bytes) | deferred (sound ids not modeled) |
| 0x16 | conflicting industry types | 3 × byte | fixed width 3 (not tied to original/new-count constants) |
| 0x17 | `appear_creation[landscape]` | byte, single climate slot | see §5 — landscape-parameterized, caller-supplied index |
| 0x18 | `appear_ingame[landscape]` | byte, single climate slot | see §5 |
| 0x19 | map colour | byte | `PixelColour`, stored raw |
| 0x1A | `IndustryBehaviour` | dword bitset | 20 flags, see §7 |
| 0x1B | industry text id | word | deferred (string id) |
| 0x1C/0x1D/0x1E | input cargo multiplier, input slot 0/1/2 | dword | packs multipliers for output slots 0 and 1 ONLY (`GB(v,0,16)`→slot0, `GB(v,16,16)`→slot1) — see §6 |
| 0x1F | industry name | word | deferred (string id) |
| 0x20 | prospecting success chance | dword | |
| 0x21 | callback mask, low byte | byte | `SB(mask, 0, 8, v)` into one shared 16-bit `callback_mask` field |
| 0x22 | callback mask, high byte | byte | `SB(mask, 8, 8, v)` into the SAME field as 0x21 (paired lo/hi, same shape as houses' 0x14/0x1D — different prop numbers) |
| 0x23 | removal cost multiplier | dword | |
| 0x24 | station name | word | **0 = `STR_NULL` sentinel** (real "no name", not "unset") — see §8 |
| 0x25 | produced cargo list (variable) | byte count + N bytes, up to 16 (cap = full array size, DISABLE-equivalent bail if exceeded) | |
| 0x26 | accepted cargo list (variable) | byte count + N bytes, up to 16 (same cap/bail rule) | |
| 0x27 | production rate list (variable) | byte count + N bytes, up to 16 (same cap/bail rule) | |
| 0x28 | input/output cargo multiplier table | byte in-count + byte out-count + (in×out) words | in-count/out-count each capped at 16 (full array size, not the original 3/2 counts); writes the FULL 16×16 grid, zeroing every cell outside the requested sub-rectangle — see §6 |
| 0x29 | badge list | word count + N words | deferred (`skipBadgeList`, width-only) |

`IgnoreIndustryProperty` (act0_industries.cpp:210-297) provides width-only skip for every one of the above when targeting an unallocated id — mirrored as `ignoreIndustryProperty(prop, r)`.

### 2.2 Industry tiles (feature 0x09), `IndustrytilesChangeInfo`

| Prop | Field | Width/shape | Notes |
|---|---|---|---|
| 0x08 | substitute + allocate | byte | see §1 — **no** 0xFF-disable branch |
| 0x09 | override id | byte | deferred registry, same shape as industries' 0x09 |
| 0x0A/0x0B/0x0C | tile acceptance (classic), cargo slot 0/1/2 | word: cargo byte + **clamped unsigned** acceptance byte `Clamp(v,0,16)` | see §6 |
| 0x0D | land shape flags | byte | |
| 0x0E | callback mask | byte | |
| 0x0F | animation info | word (frames byte + status byte) | |
| 0x10 | animation speed | byte | |
| 0x11 | animation triggers | byte | |
| 0x12 | special flags (`IndustryTileSpecialFlag`) | byte | |
| 0x13 | accepted cargo list (variable) | byte count + N × (cargo byte + **signed int8** acceptance byte, NOT clamped) | see §6 — signedness/clamp asymmetry vs 0x0A-0x0C |
| 0x14 | badge list (`ReadBadgeList`) | word count N + N × word | badges deferred, not stored — see gap below |

`IgnoreIndustryTileProperty` (act0_industries.cpp:32-62) mirrored as `ignoreIndustryTileProperty`.

**Ignore-table gap (industry tiles prop 0x14)**: `IgnoreIndustryTileProperty` has **no case for 0x14** — every other implemented prop (0x08-0x14) has a matching ignore-case, but 0x14 falls through to `default: return false` (i.e. `CIR_UNKNOWN`). This is a genuine upstream gap: a GRF that sets prop 0x14 on an out-of-range/unallocated tile id gets an unknown-property error instead of a silent skip, unlike its sibling props. Structurally identical to houses' prop 0x24 gap (spec 82 §8). `ignoreIndustryTileProperty` in this port intentionally omits 0x14 to preserve this exactly — do not add it "for symmetry" with the other word-width props.

## 3. Multi-tile layout format (industry prop 0x0A)

`IndustriesChangeInfo` (act0_industries.cpp:~410-470) reads, per industry id: `num_layouts` (byte), `definition_size` (dword, consumed but only used upstream for an oversize warning — **not** enforced as a hard limit; this port reads and discards it), then `num_layouts` layout entries.

Each layout entry is a variable-length tile list, one tile at a time:
1. Read `x` (byte).
2. **Borrow marker**: if this is the tile's first entry (`k == 0`) and `x == 0xFE`: read `type` (byte) + `laynbr` (byte); the whole layout is "borrow layout `laynbr` from original industry `type`" and parsing of this layout ends here (no further tiles, no gfx). This port models it as a distinct variant (`{ borrowed: true, industryType, layoutIndex }`) and does **not** resolve it — `_origin_industry_specs[type].layouts` (the upstream per-original-industry tile tables) are not ported into `data/industries.ts` (which only carries width×height footprints), so resolution has no data source in this repo. Deferred.
3. Otherwise read `y` (byte). If `x == 0 && y == 0x80`: terminator — the just-started tile entry is discarded, layout ends.
4. Otherwise read `gfx` (byte).
   - If `gfx == 0xFE` ("new tile defined by this GRF"): read `local_tile_id` (word). Upstream resolves this via a cross-GRF tile-id manager (`_industile_mngr.GetID`); on failure it leaves `gfx` at the sentinel 0xFE unresolved (a GRF message only, not a hard error). This port has no such registry — it stores `{ dx, dy, gfx: 0xFE, newTileLocalId }` unresolved, matching upstream's own fallback-to-unresolved behavior exactly. Deferred.
   - If `gfx == GFX_WATERTILE_SPECIALCHECK` (255): `x`/`y` are reinterpreted as **signed** int8 (`(int8_t)GB(x,0,8)`), not the raw unsigned byte used for every other tile. Upstream also has a GRF-version<8 quirk (`if (grf_version < 8 && x < 0) y += 1`, a legacy 256×256-map compensation) — this port does not model GRF-version-dependent behavior (out of scope; documented, defaults to the modern/no-adjustment path).
   - Otherwise `gfx` is a plain tile-graphics id (0-253), stored raw (no tile-graphics table in this port).

`ValidateIndustryLayout` (act0_industries.cpp:304-327): a layout (non-borrowed) is dropped (not added to the spec's layout list, but its bytes are still consumed from the stream) if any two tiles share the same `(dx,dy)`, or if every tile in it is the water-special-check tile (no "real" footprint tile). Ported as pure `validateIndustryLayout(tiles): boolean`, applied by the scan loop exactly as upstream applies it (silent drop, not an error).

## 4. Classic produced/accepted array width

Same shape as houses' `HOUSE_NUM_ACCEPTS`(16)/`HOUSE_ORIGINAL_NUM_ACCEPTS`(3) split (spec 82 §5), different counts:
- Industries: full arrays are 16 slots (`INDUSTRY_NUM_OUTPUTS`/`INDUSTRY_NUM_INPUTS`); classic byte-props address only the first 2 (produced, prop 0x10) or first 3 (accepted, prop 0x11) slots. Variable-length props 0x25/0x26/0x27 can address up to all 16.
- Prop 0x11 reads one extra byte after its 3 cargo ids that is read and discarded (upstream comment: "Unnused, eat it up") — a silent no-op field, same shape as houses' prop 0x1E fourth-byte trap (spec 82 §5).
- Industry **tiles**' `accepts_cargo`/`acceptance` are also full 16-slot arrays (`INDUSTRY_NUM_INPUTS`) with no separate "original" backing size — unlike houses, there is no smaller physical array, only classic props 0x0A-0x0C that happen to address slots 0-2 of the same 16-slot array. (This differs from the industries-side classic/variable split only in that there's no dedicated "original-sized" constant for tiles; `INDUSTRY_ORIGINAL_NUM_INPUTS`=3 here only bounds which slots the classic props can reach, not the array's storage size, which was already 16.)

## 5. Landscape-indexed availability (props 0x17/0x18)

Unlike houses' `buildingAvailability` (one packed word covering all climate bits at once, spec 82 §4) or this repo's `data/industries.ts` `appearCreation: [temperate,arctic,tropic,toyland]` (all four weights explicit per row), upstream's props 0x17/0x18 write into **one single slot** of a 4-element array — whichever slot corresponds to the *currently active* `_settings_game.game_creation.landscape` at Action-0-apply time. A GRF that wants all four climates populated must repeat the property under separate `if`-conditionals gated on climate. This is a genuine environmental/global-state dependency a pure parser cannot resolve unilaterally. This port's scan functions take an explicit `landscapeIndex: 0|1|2|3` parameter (caller-supplied, analogous to `cargo.ts`'s climate parameterization) and write only that slot of a 4-element `appearCreation`/`appearIngame` array on the spec, leaving the other three untouched (matching upstream's actual per-application behavior, not attempting to "fill in" all four from one property occurrence).

## 6. Silent/asymmetric-width gaps

Three distinct traps, none is a bug fix opportunity — all are faithfully preserved:

1. **Prop 0x11's unused trailing byte** (§4) — read, discarded, no field.
2. **Props 0x1C/0x1D/0x1E write only 2 of 16 output-multiplier columns.** Each is a dword for one INPUT slot (0/1/2, `INDUSTRY_ORIGINAL_NUM_INPUTS`); `GB(v,0,16)` → `input_cargo_multiplier[slot][0]`, `GB(v,16,16)` → `input_cargo_multiplier[slot][1]`. Slots `[slot][2..15]` of that row are untouched by this property (they retain whatever the substitute-copy or prop 0x28 already set).
3. **Prop 0x28 always allocates/zeroes the full 16×16 grid, but only reads words for the requested sub-rectangle.** Header is `num_inputs` (byte) + `num_outputs` (byte); it then reads `num_inputs × num_outputs` words in row-major order into `[0..num_inputs)][0..num_outputs)`, and every other cell of the 16×16 grid is explicitly zeroed (not left at the substitute's prior value — unlike 0x1C-0x1E, this prop resets the whole matrix first).
4. **Classic vs. variable-length tile-acceptance signedness/clamp asymmetry**: props 0x0A/0x0B/0x0C clamp their acceptance byte to `[0,16]` unsigned (`Clamp(GB(v,8,8),0,16)`); prop 0x13's per-entry acceptance byte is read as a **signed int8**, unclamped — negative values are meaningful (they counteract `IndustryTileSpecialFlag::AcceptsAllCargo`, i.e. "accept everything except explicitly-negative-weighted cargoes"). A parser that clamps or reads unsigned for 0x13 would silently corrupt every negative-acceptance GRF.

## 7. Behaviour/life-type bit layouts

`IndustryBehaviour` (prop 0x1A, dword, `industrytype.h:59-82`) — 20-bit flag set, bit index = upstream declaration order, ported 1:1 as `1 << n`: `PlantFields`(0), `CutTrees`(1), `BuiltOnWater`(2), `Town1200More`(3), `OnlyInTown`(4), `OnlyNearTown`(5), `PlantOnBuild`(6), `DontIncrProd`(7), `Before1950`(8), `After1960`(9), `AIAirShipRoutes`(10), `AirplaneAttacks`(11), `ChopperAttacks`(12), `CanSubsidence`(13), `ProdMultiHandling`(14), `ProdCallbackRandom`(15), `NoBuildMapCreation`(16), `CanCloseLastInstance`(17), `CargoTypesUnlimited`(18), `NoPaxProdClamp`(19). No S6-style pre-existing enum to collide with (checked: `data/industries.ts` has no `IndustryBehaviour`-shaped field today), so unlike objects' `ObjectFlag` (spec 81 §5) there is **no** numbering-mismatch trap here.

`IndustryLifeType` (prop 0x0B, byte, `industrytype.h:24-31`) is declared upstream as an `EnumBitSet<IndustryLifeType, uint8_t>` — **a bitmask, not a mutually-exclusive selector.** Bit positions: `Extractive`=0, `Organic`=1, `Processing`=2 (ported as masks `1<<0`/`1<<1`/`1<<2`); the empty bitset (value 0) is the sentinel for "black hole" (`INDUSTRYLIFE_BLACK_HOLE{}`, no cargo relationship at all). **Trap**: this repo's existing `src/sim/data/industries.ts` models `IndustryLife` as a mutually-exclusive string union (`'extractive'|'organic'|'processing'|'blackhole'`) — a GRF can legally set e.g. both `Organic` and `Processing` bits simultaneously, which the existing union type cannot represent. This port stores the raw numeric bitmask on the parsed spec (`lifeType: number`) rather than attempting to project it onto `IndustryLife`; reconciling the two is left to whatever future phase actually wires parsed industry specs into `data/industries.ts`/`industry.ts` (out of scope here, matching the objects/houses precedent of not touching the live sim tables).

`IndustryCallbackMask` (`newgrf_callbacks.h:378-395`, props 0x21/0x22, 15 bits: `Probability`(0), `ProductionCargoArrival`(1), `Production256Ticks`(2), `Location`(3), `ProductionChange`(4), `MonthlyProdChange`(5), `CargoSuffix`(6), `FundMoreText`(7), `WindowMoreText`(8), `SpecialEffect`(9), `RefuseCargo`(10), `DecideColour`(11), `InputCargoTypes`(12), `OutputCargoTypes`(13), `ProdChangeBuild`(14)) and `IndustryTileCallbackMask` (`newgrf_callbacks.h:400-409`, prop 0x0E, 7 bits: `AnimationNextFrame`(0), `AnimationSpeed`(1), `CargoAcceptance`(2), `AcceptCargo`(3), `ShapeCheck`(4), `DrawFoundations`(5), `Autoslope`(6)) are ported as bit-for-bit const enums, values only (no execution — see §10).

## 8. Variable scope — industries (feature 0x0A)

`IndustriesScopeResolver::GetVariable` (`newgrf_industries.cpp:165-428`) checks a `CBID_INDUSTRY_LOCATION`-only branch **first**, before the general table. Reading both branches side by side (`:167-206` vs `:361-421`) shows most of the numbers that appear in *both* switches resolve to the same physical thing either way (0x80/0x81 = tile/`GB(tile,8,8)`, 0x82 = town index, 0x7A = badges — not a trap, just duplicated code paths for the same value). **The real double-booking is a specific 8-variable block, `0x86-0x8B` + `0x8D` + `0x8F`**, where the location-callback meaning and the general meaning are genuinely unrelated:

| Var | Location-callback meaning (`:183-204`) | General meaning (`:368-378`) |
|---|---|---|
| 0x86 | selected layout number being checked | `industry->location.w` (footprint width) |
| 0x87 | terrain type of the candidate tile | `industry->location.h` (footprint height) |
| 0x88 | town zone of the candidate tile | `GetProduced(0).cargo` (produced cargo type, slot 0) |
| 0x89 | Manhattan distance to the nearest town | `GetProduced(1).cargo` (produced cargo type, slot 1) |
| 0x8A | tile height (version-dependent scale) | `GetProduced(0).waiting` (low 16 bits) |
| 0x8B | distance to nearest water/land tile | `GB(GetProduced(0).waiting, 8, 8)` |
| 0x8D | squared Euclidean distance to town | `GB(GetProduced(1).waiting, 8, 8)` |
| 0x8F | 32 random bits | `GetProduced(1).rate` |

This port models the split with an explicit `isLocationCallback: boolean` gate on the query interface, checked **before** the general switch and covering exactly this 8-variable set — not the wider `0x80-0x8F` range a first read suggests, and not `0x7A`.

General-table vars implemented (each a one-line switch case citing its upstream line):

- `0x40/0x41/0x42` — `GetAccepted(variable-0x40).waiting`, accepted slots 0/1/2. **Gated** (`:220-231`): returns 0 unless the spec's callback mask has `ProductionCargoArrival` or `Production256Ticks` set. When behaviour flag `ProdMultiHandling` is also set, the value is `waiting / prod_level` (or 0 if `prod_level == 0`) rather than the raw waiting count — a units/scaling trap. This port's query interface exposes the gate (`hasProductionCallback: boolean`) and the multiplier (`prodMultiHandling: boolean`, `prodLevel: number`) so the resolver reproduces the exact division.
- `0x43` — Manhattan distance to the closest water/dry tile (`GetClosestWaterDistance`, sign of the query depends on `IndustryBehaviour::BuiltOnWater`), gated on `this->tile != INVALID_TILE`.
- `0x44` — `industry->selected_layout` (the layout number actually in use, not a location-check candidate).
- `0x45` — packed founder info: `founder.base() | (is_ai ? 0x10000 : 0) | (colours << 24)`.
- `0x46` — `construction_date` (long format, days).
- `0x47` — `ctlflags` (GameScript override flags).
- `0x60` — industry id at a nearby-tile offset (`GetIndustryIDAtOffset`), offset decoded via `GetNearbyTile(param, industry->location.tile, /* signed_offsets = */ false)` — **unsigned** nibble decode (raw 0-15, no rebase), unlike every offset variable in every prior phase (N2/N3/N4 all use the signed default). Note this uses the industry's own placed tile, not `this->tile`.
- `0x61` — random bits at a nearby offset if it belongs to this industry, else 0; gated on `this->tile != INVALID_TILE`; **unsigned** offset.
- `0x62` — packed land info of a nearby tile (`GetNearbyIndustryTileInformation`); gated on tile validity; **unsigned** offset.
- `0x63` — animation frame at a nearby offset if it belongs to this industry, else `0xFFFFFFFF` (not 0 — a distinct "doesn't belong" sentinel from 0x61's plain-0 fallback); gated on tile validity; **unsigned** offset.
- `0x64` — closest industry of a resolved type; type resolved via `MapNewGRFIndustryType(param, ownGrfId)` (a local-id + this-GRF's-own-grfid registry lookup — deferred, modeled via a caller-supplied `resolveIndustryType(localId, grfId): number | null` delegate). Gated on `this->tile != INVALID_TILE`.
- `0x65/0x66` — town-zone/distance-manhattan and distance-squared to the industry's town, at a nearby-tile offset. Unlike 0x60-0x63, these use `GetNearbyTile(param, tile, /* signed_offsets = */ true)` — the **signed** default, matching every prior phase. (So within the *same* feature, some offset vars are signed and some are not — the split is per-variable, not per-feature; this port selects `decodeOffsetUnsigned` for 0x60-0x63 and `decodeOffsetSigned` for 0x65/0x66.)
- `0x67/0x68` — count-and-distance of closest industry instance of a type (`GetCountAndDistanceOfClosestInstance`), with optional layout/town filters (0x68 reads register 0x101: low byte = layout filter, bit 8 = town filter) and an independent grfid-register-driven type resolution (register 0x100: `0` = "param is already a global type", `0xFFFFFFFF` = "resolve param as a local type against this GRF's own id", anything else = "resolve param as a local type against that explicit grfid") — modeled via a `countAndDistance(typeIdx, layoutFilter, townFilter): {count,distance}` delegate plus a `resolveIndustryType` delegate. No tile-validity gate (uses the industry's own fields only).
- `0x69/0x6A/0x6B/0x6C/0x6D/0x70/0x71` — per translated-cargo-type produced-cargo detail (`GetCargoProduced(cargo)`; 0 if the translated cargo isn't one of this industry's produced slots): waiting, this-month production, this-month transported, last-month production, last-month transported, rate, last-month percent-transported.
- `0x6E/0x6F` — per translated-cargo-type accepted-cargo detail (`GetCargoAccepted(cargo)`; 0 if not accepted): last-accepted date, waiting.
- `0x7A` — industry badges — deferred (out of scope; not part of the double-booking trap, see above).
- `0x7C` — per-industry persistent storage (PSA) word — deferred (no PSA store implemented, matches houses/objects precedent), returns 0.
- `0x80/0x81` — placed tile / `GB(tile,8,8)`. `0x82` — town index. (Same value whether or not this is a location callback, per the table note above.)
- `0x83/0x84/0x85` — unsupported "pointer magic" upstream, in both branches; modeled as always-unavailable.
- `0x86-0x8F` — see the double-booking table above (general meanings only, when not a location callback).
- `0x90/0x91/0x92` — `GetAccepted(0/1/2).cargo` (accepted cargo type per slot).
- `0x93` — `prod_level`.
- `0x94-0xA5` — production/transported history for produced slots 0/1, this-month and last-month, each as a 16-bit value split into paired lo/hi-byte variables, plus `0x9C/0x9D` (last-month percent-transported per slot).
- `0xA6` — `grf_prop.local_id` (this industry's own GRF-local id).
- `0xA7` — founder company id. `0xA8` — `random_colour`. `0xA9` — `last_prod_year` offset from `ORIGINAL_BASE_YEAR`, clamped to uint8.
- `0xAA/0xAB` — `counter`, low/high byte.
- `0xAC` — `was_cargo_delivered` (0/1).
- `0xB0` — construction date, days since 1920, clamped uint16. `0xB3` — construction type. `0xB4` — latest `last_accepted` date among all accepted-cargo slots, days since 1920, clamped uint16 (0 if no accepted slots).

`GetRandomBits`/`GetRandomTriggers`/`StorePSA` are ported as stubs returning 0/no-op, matching houses/objects.

## 9. Variable scope — industry tiles (feature 0x09)

`IndustryTileScopeResolver::GetVariable` (`newgrf_industrytiles.cpp:62-103`) is a small table (9 cases). Unlike industries' resolver, there is **no top-level "tile valid" gate at all** — every case assumes a concrete tile and computes unconditionally:

- `0x40` — `GetIndustryConstructionStage`, 0-3, but only if `this->tile` is actually `MP_INDUSTRY` (else 0) — a per-variable "is this really an industry tile" check, not a general validity gate.
- `0x41` — terrain type, unconditional.
- `0x42` — town zone of the nearest town (`ClosestTownFromTile`), unconditional.
- `0x43` — `GetRelativePosition(tile, industry->location.tile)`: `((y&0xF)<<20)|((x&0xF)<<16)|(y<<8)|x`, unconditional.
- `0x44` — animation frame 0-255, same `MP_INDUSTRY` check as 0x40 (else 0).
- `0x60` — `GetNearbyIndustryTileInformation`: packed land info of a nearby tile plus a "same industry" bit; **only re-tiles when `parameter != 0`** (parameter `0` means "use this tile itself", a distinct no-op path, not "offset (0,0)" through the general decode); uses signed offset decode when it does re-tile.
- `0x61` — animation frame at a nearby tile if it belongs to the *same* industry, else `0xFFFFFFFF` (upstream `UINT_MAX` — **not 0**, a real "not this industry" sentinel distinct from a legitimate frame-0 animation); signed offset.
- `0x62` — industry-tile id at a nearby offset (`GetIndustryIDAtOffset`); signed offset (the header's default, no explicit override here).
- `0x7A` — industry-tile badges — deferred, unavailable in this port.

So while all three offset variables (0x60/0x61/0x62) do use the **signed** decode (matching every prior phase, and in contrast to industries' own 0x60-0x63 unsigned split, spec 83 §8), the *un-gated* nature of this whole resolver — no equivalent of objects' `hasObject` or industries' per-variable `this->tile != INVALID_TILE` checks — is itself a difference worth flagging: this port's `industryTileVariable` therefore takes no top-level availability flag, only the two narrow `isIndustryTile`-gated fields (0x40, 0x44).

## 10. Production/placement/tile-acceptance callback surfaces — scope boundary

Per the phase's scope limit, this port does **not** implement callback *execution*:

- **Production callback execution** (`IndustryProductionCallback`, `newgrf_industries.cpp:605-678`) is a distinct Action-2 sub-format (`IndustryProductionSpriteGroup`, versions 0/1/2), not Action 0 and not the general VarAction2 format used elsewhere in this codebase. It applies `subtract_input`/`add_output` values, each optionally multiplied by a `prod_level`-derived factor when `ProdMultiHandling` is set, and (when `ProdCallbackRandom` is set) re-rolls callback input via random triggers. None of this is implemented — this is hashed cargo flow, explicitly deferred to a future guarded phase per the task brief.
- **Placement callback** (`CheckIfCallBackAllowsCreation`, `CBID_INDUSTRY_LOCATION`) — the callback *invocation* plumbing (stub `Industry` construction, return-code interpretation) is not implemented; only the *variable double-booking* its resolver context causes (§8) is documented/modeled, since that's a parsing/resolution concern, not an execution concern.
- **Tile acceptance** as *consumed by the accept-cargo game logic* (`industry.ts`'s `acceptCargo`) is untouched; this phase only parses the GRF-declared acceptance values (§2.2, §6) into the new spec structures. Wiring them into `Industry.accepts`/`acceptCargo` is left to a future phase, matching the "sits on top, does not rewrite" constraint.
- **Mapgen probability callback** (`GetIndustryProbabilityCallback`) — version-dependent interpretation of the callback return value for procedural placement — not implemented (procedural map generation is entirely out of this port's current scope).

## 11. Other deferrals

- Cargo/cargo-translation-index resolution: raw translation-table bytes/ids stored as-is, no `CargoType` mapping attempted (matches N3/N4).
- String ids (closure/production/name/text properties: 0x0C-0x0E, 0x1B, 0x1F): stored as raw numeric ids, no string-table resolution. Prop 0x24's `0 == STR_NULL` sentinel is preserved distinctly from "unset" (this port represents it as an explicit `stationNameId: number | null` where `null` = property never seen, `0` = `STR_NULL` explicitly set).
- Badges (`skipBadgeList`, reused pattern from houses/objects): parsed for byte-width correctness only, not stored/resolved.
- Random sound effects list (prop 0x14): width-consumed, not stored.
- Cross-GRF registries: industry-type override manager (prop 0x09, both features), cross-GRF new-tile-id manager (§3, layout prop 0x0A `gfx==0xFE`), layout-borrow-from-original (§3, `x==0xFE` at `k==0`) — none implemented; raw ids preserved where the wire format allows it, otherwise the occurrence is a documented no-op.
- GRF-version-dependent legacy quirk (§3, pre-v8 watertile-check y-adjustment) — not modeled; this port has no GRF-version threading through the layout parser.
- Landscape-indexed properties (§5) require an explicit caller-supplied `landscapeIndex`; there is no "apply to all four climates" convenience — matches upstream's actual one-slot-per-application behavior.
- `IndustryLifeType` bitset vs. `data/industries.ts`'s mutually-exclusive `IndustryLife` union (§7) — reconciliation deferred; raw bitmask stored.
- Persistent storage (PSA) reads/writes (var 0x7C, `StorePSA`) — stubbed, matches houses/objects precedent.

## 12. What N5 implements

- Full property tables for both features (§2), including every silent-gap/asymmetry trap (§6).
- The copy-once allocator for both features, with the industries-only 0xFF-disable branch (§1).
- The complete multi-tile layout parser for prop 0x0A, including borrow/new-tile/watertile-check sentinels (§3), and `validateIndustryLayout`.
- Landscape-parameterized props 0x17/0x18 (§5).
- The full variable scope for both features (§8, §9), including the location-callback double-booking gate and the per-variable signed/unsigned offset-decode split within the industries feature.
- `decodeOffsetSigned`/`decodeOffsetUnsigned` helpers.
- Raw `IndustryBehaviour`/`IndustryLifeType`/`IndustryCallbackMask`/`IndustryTileCallbackMask`/`IndustryTileSpecialFlag`/`IndustryAnimationTrigger` enums (bit-for-bit, values only).

## 13. Determinism

Pure parse/resolve module: no `Math.random`/`Date.now`/`performance.now`/DOM/three.js imports; all outputs are deterministic functions of the byte stream (and, for landscape props, the caller-supplied `landscapeIndex`). No production/placement callback *execution* is implemented (§10), so no game-tick behavior changes — `test/determinism`'s 3 suites are unaffected, matching N2/N3/N4 precedent.
