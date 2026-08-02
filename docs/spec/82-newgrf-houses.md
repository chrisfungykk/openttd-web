# 82 — NewGRF houses, feature 0x07 (N4)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/newgrf/newgrf_act0_houses.cpp:1-360` — `IgnoreTownHouseProperty` (:29-86)
  and `TownHouseChangeInfo` (:96-356): properties 0x08-0x24.
- `src/house.h:27-133` — `NEW_HOUSE_OFFSET`, `NUM_HOUSES`, `NUM_HOUSES_PER_GRF`,
  `HOUSE_NUM_ACCEPTS`, `HOUSE_ORIGINAL_NUM_ACCEPTS`, `BuildingFlag`, `HouseZone`,
  `HouseExtraFlag`, `HouseSpec`, `GetTranslatedHouseID`.
- `src/house_type.h:19-30` — `HouseRandomTrigger` (callback-trigger source, not
  an Action 0 property).
- `src/newgrf_callbacks.h:341-356` — `HouseCallbackMask`.
- `src/newgrf_house.cpp:235-245` — `GetNumHouses` (var 0x44/0x60/0x61's shared
  packed-count formula).
- `src/newgrf_house.cpp:254-258` — `GetNearbyTileInformation` wrapper (var 0x62).
- `src/newgrf_house.cpp:270-305` — `GetDistanceFromNearbyHouse` (var 0x65).
- `src/newgrf_house.cpp:310-454` — `HouseScopeResolver::GetVariable`: the
  no-tile gate (:312-338) and the shared switch (:340-454), variables
  0x40-0x47, 0x60-0x67, 0x7A.
- `src/tile_map.h:342-345` — `TileHash2Bit` (var 0x40's low-bit hash; already
  ported as `tileHash2Bit`, `src/render/retro_ground.ts:66`).
- `src/town_map.h:184-249` — the construction-stage/tick 5-bit packed counter,
  `GetHouseBuildingStage`, `GetHouseConstructionTick`, `IncHouseConstructionTick`,
  `ResetHouseAge`.
- `src/timer/timer_game_common.h:163-176` — `ORIGINAL_BASE_YEAR` (1920),
  `MAX_YEAR` (5000000) — prop 0x0A's packed-year decode.
- `src/gfx_type.h:282-302` — `Colours` (prop 0x08's default random-colour seed).
- `src/table/town_land.h:1812-2279` — `_original_house_specs` (already ported,
  partially, as S6's `HOUSE_SPECS`/`HOUSE_BY_ID`, `src/sim/data/houses.ts`;
  cross-referenced, not re-extracted — see §2's scope note).

## 0. What sits under this

S6 (`src/sim/data/houses.ts`) already models the 110 default houses as a plain
array: population, cost, cargo levels, footprint size, climate/zone
availability — the subset of upstream `HouseSpec` that the (not-yet-written)
town-growth simulation needs. N4 adds the Action 0/1/2/3 side, structurally
the same "parse + resolve" split N2 (canals) and N3 (objects) drew: a
GRF-local spec registry plus feature 0x07's variable scope. No tile is
written, no house is built, no callback is run — see §7 for what stays
deferred, and the phase's SCOPE LIMIT for why: town growth (`src/sim/town.ts`)
touches hashed determinism state and is out of bounds here.

**Houses are not objects.** N3's `ObjectClassRegistry` allocates a *blank*
spec the moment prop 0x08 (class id) is seen. Houses' prop 0x08 does
something structurally different — it **copies** an existing house's full
property set as the new house's starting point (§2) — so N4's registry
allocator needs a "what does the substitute look like" input N3's never did.
This module does not read that from S6's `HOUSE_SPECS` directly (keeping the
parse layer decoupled the way N2/N3 are); the substitute's property values
are a caller-supplied `HouseSubstituteBase` (§2), the same delegation shape
N2 used for tile geometry and N3 used for registry lookups.

## 1. The property table (`TownHouseChangeInfo`, act0_houses.cpp:96-356)

Properties are read **per id**, one value per id per property occurrence —
the same shape N3's `readObjectProp` takes (outer loop over properties, inner
loop over the `first..last` id run, one `buf.ReadX()` call per id) — not
N2 canals' "read once, broadcast to the whole id range."

| prop | field | width | note |
|---|---|---|---|
| 0x08 | Substitute id / new-house definition | byte | **the allocator** — see §2 |
| 0x09 | Building flags | byte | `BuildingFlag` bits — churches/stadiums forced off on alloc, §3 |
| 0x0A | Availability years | word | packed low=min, high=max; `>150` → `MAX_YEAR` (§4) |
| 0x0B | Population | byte | |
| 0x0C | Mail generation multiplier | byte | |
| 0x0D | Passenger acceptance | byte | `cargo_acceptance[0]` |
| 0x0E | Mail acceptance | byte | `cargo_acceptance[1]` |
| 0x0F | Goods/candy or food/fizzy acceptance | byte (signed) | sign selects cargo kind, magnitude is the level — §5 |
| 0x10 | Local authority rating decrease on removal | word | |
| 0x11 | Removal cost multiplier | byte | |
| 0x12 | Building name id | word | raw GRF string id, string-mapping deferred (§7) |
| 0x13 | Building availability mask | word | zone bits 0-4 + climate bits 11-15 — **the gap trap**, §6 |
| 0x14 | Callback mask, low byte | byte | combines with 0x1D into one 16-bit mask |
| 0x15 | House override byte | byte | registers a global-id override, effect deferred (§7) |
| 0x16 | Periodic refresh multiplier | byte | clamped to [0, 63] |
| 0x17 | Four random colours | byte×4 | each masked to 4 bits |
| 0x18 | Relative probability of appearing | byte | |
| 0x19 | Extra flags | byte | `HouseExtraFlag` bits |
| 0x1A | Animation frames + status | byte | 7-bit frame count + 1-bit status, **one byte** — contrast §5's two-byte object encoding |
| 0x1B | Animation speed | byte | clamped to [2, 16] |
| 0x1C | Class of the building type | byte | raw class id, cross-GRF class registry deferred (§7) |
| 0x1D | Callback mask, high byte | byte | combines with 0x14 |
| 0x1E | Accepted cargo types | dword | 3 translation-index bytes used (of 4 read!) — §5 |
| 0x1F | Minimum life span | byte | |
| 0x20 | Cargo acceptance watch list | count-byte + bytes | translation indices, deferred resolution |
| 0x21 | Long introduction year | word | absolute year, no `ORIGINAL_BASE_YEAR` offset |
| 0x22 | Long maximum year | word | `0xFFFF` → `MAX_YEAR` |
| 0x23 | Variable-length cargo types accepted | count-byte + (byte,byte)\* | full 16-slot rewrite; `count > 16` disables the GRF upstream (§5) |
| 0x24 | Badge list | word-count + word\* | **missing from `IgnoreTownHouseProperty`** — see §8's genuine upstream oddity |

Anything else is `CIR_UNKNOWN`. The id-range check is `last > NUM_HOUSES_PER_GRF`
(`NUM_HOUSES_PER_GRF = NUM_HOUSES = 4096`, `house.h:29-32`) — a record whose
range overflows that is skipped outright, same shape as N3's object check.

## 2. The allocator: prop 0x08 substitutes, it doesn't allocate blank

This is the headline trap — a bigger one than N3's "only 0x08 allocates"
finding, because houses' 0x08 does three different things depending on its
byte value and the id it targets (act0_houses.cpp:119-161):

```cpp
case 0x08: {
    uint8_t subs_id = buf.ReadByte();
    if (subs_id == 0xFF) {
        if (id < NEW_HOUSE_OFFSET) HouseSpec::Get(id)->enabled = false;
        continue;                                    // (a) disable an original
    } else if (subs_id >= NEW_HOUSE_OFFSET) {
        GrfMsg(2, "...Attempt to use new house {} as substitute...", subs_id, id);
        continue;                                    // (b) rejected: not an original
    }
    if (housespec == nullptr) {                       // (c) first-time allocation only
        housespec = std::make_unique<HouseSpec>(*HouseSpec::Get(subs_id));
        housespec->enabled = true;
        housespec->grf_prop.local_id = id;
        housespec->grf_prop.subst_id = subs_id;
        housespec->grf_prop.SetGRFFile(_cur_gps.grffile);
        housespec->random_colour[0..3] = {RED, BLUE, ORANGE, GREEN};
        housespec->building_flags.Reset({IsChurch, IsStadium});
        // + a climate-dependent cargo-slot-2 revalidation (deferred, §7)
    }
    break;
}
```

Three id-range facts, all upstream-exact:

- **`subs_id` must itself be an original house** (`< NEW_HOUSE_OFFSET`, i.e.
  0-109). A GRF cannot template a new house off another GRF's house.
- **`subs_id == 0xFF` disables**, but only for `id < NEW_HOUSE_OFFSET` — a GRF
  can turn off one of the 110 originals outright, by writing prop 0x08 = 0xFF
  against that original's *own* id. For a new house id (`>= 110`), 0xFF is
  simply a no-op (the byte is still consumed).
- **`id` itself can be 0-109, not just 110+.** A GRF Action 0 record targeting
  ids 0-109 *redefines* one of the 110 originals in place (still going through
  the same copy-from-`subs_id` allocator — typically `subs_id == id`, "use
  myself as my own base," though nothing enforces that). This is a real,
  common GRF pattern (a "houses replacement set"), not an edge case.

**The trap**: `if (housespec == nullptr)` — the copy only happens the *first*
time prop 0x08 successfully targets an id. A later prop 0x08 for the same id,
even with a different `subs_id`, still reads its byte (keeping the stream
aligned) but does **nothing else** — no re-copy, no `subst_id` update. This
is the opposite of N3's `GrfObjectFlag` allocator (`readObjectProp`'s case
0x08 there writes `classId` unconditionally, every time it's seen). A port
written by analogy to N3 would let a repeated 0x08 silently re-seed the
spec — wrong; only the first one takes effect.

The port matches this: `scanHouseSpecs` (`src/sim/newgrf_houses.ts`) checks
"does a spec already exist for this id" before *any* property (0x08 included)
does anything beyond byte-consumption; the caller-supplied `HouseSubstituteBase`
resolver is only invoked on that first successful 0x08.

## 3. Two fields forced off on allocation, one exception each way

- **`IsChurch` (bit 6) and `IsStadium` (bit 7) are always cleared** on the
  copied `building_flags`, regardless of what the substitute house had
  ("these flags are never set automatically" — the comment's own words).
  A GRF wanting a new church must set prop 0x09 itself; it never inherits one.
- Every other `BuildingFlag` bit — including the four mutually-exclusive size
  bits (`Size1x1`/`Size2x1`/`Size1x2`/`Size2x2`, bits 0/2/3/4) and
  `NotSloped`/`IsAnimated` (bits 1/5) — **is** inherited verbatim from the
  substitute, until/unless prop 0x09 overwrites the whole byte.

`random_colour` is unconditionally seeded to `[RED, BLUE, ORANGE, GREEN]`
(`gfx_type.h:282-302`: `RED=4, BLUE=8, ORANGE=12, GREEN=6`) on allocation —
not copied from the substitute at all, regardless of what the substitute's
own colours were.

## 4. Availability years: two encodings for the same two fields

Prop 0x0A packs both `min_year` and `max_year` into one word, each byte an
offset from `ORIGINAL_BASE_YEAR` (1920, `timer_game_common.h:163`), each
saturating to `MAX_YEAR` (5,000,000) past 150:

```
min_year = GB(years,0,8) > 150 ? MAX_YEAR : 1920 + GB(years,0,8)
max_year = GB(years,8,8) > 150 ? MAX_YEAR : 1920 + GB(years,8,8)
```

Props 0x21/0x22 ("long" years) are absolute, unoffset, and can appear later in
the same or a different record to override 0x0A's result — 0x21 has no
sentinel (any word value is taken literally), 0x22 treats `0xFFFF` as
`MAX_YEAR`. There is no ordering enforcement between 0x0A and 0x21/0x22 either
way; whichever is parsed last for an id wins, same as any other property.

## 5. Cargo acceptance: three properties, three different widths, one silent byte

- **Props 0x0D/0x0E** each write one byte straight into `cargo_acceptance[0]`
  / `[1]`.
- **Prop 0x0F** is the odd one: a *signed* byte. Its **sign**, combined with
  the current climate (toyland or not), selects which of four cargo kinds
  slot 2 accepts (candy/goods vs food/fizzy-drinks) — genuinely
  climate-dependent cargo-table resolution, deferred (§7). Its **magnitude**
  (`abs(goods)`) is the acceptance level written to `cargo_acceptance[2]`.
- **Prop 0x1E** is a dword carrying up to 4 packed translation-index bytes,
  but the copy loop only runs `j < HOUSE_ORIGINAL_NUM_ACCEPTS` (3) times
  (`house.h:35`) — **the dword's 4th byte (bits 24-31) is read off the wire
  and then never used for anything.** `0xFFFFFFFF` is a "leave unchanged"
  sentinel for the whole property (checked before the loop, so in that one
  case not even the first 3 bytes are applied — though all 4 are still
  consumed from the stream either way, since `ReadDWord` runs unconditionally).
- **Prop 0x23** is the newest and widest: count-prefixed variable-length pairs
  (translation index, acceptance byte), rewriting the **full 16-slot**
  `accepts_cargo`/`cargo_acceptance` arrays (`HOUSE_NUM_ACCEPTS = 16`,
  `house.h:34` — much larger than the original 3). `count > 16` is a hard
  error upstream (`DisableGrf`, not merely `CIR_UNKNOWN`) — stronger than an
  ordinary unknown-property bail. The port does not have a GRF-disable
  mechanism; it treats an over-length 0x23 the same as any other unrecoverable
  parse fault (§9's `try`/`catch`), which is the closest available
  approximation.

Actual `CargoType` resolution (translation-index → real cargo, and prop
0x0F's climate-dependent kind selection) needs the GRF's translation table
and the game's active climate setting — both out of reach of a pure parse
module. The port stores raw translation-index bytes and the raw signed 0x0F
value; §7 lists this as deferred, the same treatment N3 gave classId/string
props.

## 6. The building-availability gap: `HouseZone`'s bits 5-10 are unused

Prop 0x13 packs **two unrelated concepts into one word** — town zone and
climate — and a reimplementation that assumes they're back-to-back gets it
wrong:

```
enum class HouseZone : uint8_t {
    TownEdge = 0, TownOutskirt = 1, TownOuterSuburb = 2,
    TownInnerSuburb = 3, TownCentre = 4, TownEnd,       // = 5, sentinel, unused as a bit
    ClimateSubarcticAboveSnow = 11, ClimateTemperate = 12,
    ClimateSubarcticBelowSnow = 13, ClimateSubtropic = 14, ClimateToyland = 15,
};
```

Zone occupies bits 0-4 (mask `0x001F`); climate occupies bits 11-15 (mask
`0xF800`). **Bits 5-10 (mask `0x07E0`) are simply never assigned** — there is
no `HouseZone` value in that range. `houses.ts`'s `HouseSpec` already stores
these two facts pre-split (`zones: number[]` using the exact same 0-4 values,
`climates: string[]` using letter codes `T`/`Ab`/`Aa`/`S`/`Y`), so there is no
enum-numbering collision the way N3 found for `ObjectFlag` — but there *is*
a packing trap for anything that builds or reads the raw prop 0x13 word
directly. `src/sim/newgrf_houses.ts` exports `packHouseZones` /
`unpackHouseZones`, pure functions over the exact bit positions above, tested
against the gap explicitly (spec 82's test file asserts bits 5-10 round-trip
to zero and are ignored on unpack).

## 7. The variable scope (`HouseScopeResolver::GetVariable`, newgrf_house.cpp:310-454)

Unlike N3's objects (four variables fully unavailable without a built
object), **houses answer every variable in both modes** — the no-tile branch
(`this->tile == INVALID_TILE`, a purchase-list preview or a construction-check
callback run before a house exists, :312-338) just uses much simpler,
mostly-constant formulas instead of the real per-tile ones:

| var | meaning | no-tile value | with-tile value |
|---|---|---|---|
| 0x40 | construction stage (low) + tile hash (high 2 bits) | `TOWN_HOUSE_COMPLETED \| (view << 2)` | `(isHouseTile ? buildingStage : 0) \| (tileHash2Bit << 2)` |
| 0x41 | building age (years) | 0 | `isHouseTile ? houseAge : 0` |
| 0x42 | town zone | 0 | `GetTownRadiusGroup(town, tile)` |
| 0x43 | terrain type | 0 | `GetTerrainType(tile)` |
| 0x44 | count of this house id (map+town, id+class) | 0 | `GetNumHouses(house_id, town)` — §7.1 |
| 0x45 | is the town being generated (vs. expanded later) | `_generating_world?1:0` | same formula |
| 0x46 | animation frame | 0 | `isHouseTile ? animationFrame : 0` |
| 0x47 | `tileY<<16 \| tileX` | 0 | same formula |
| 0x60 | counts for an *arbitrary* original house id | 0 | `parameter < NEW_HOUSE_OFFSET ? counts(parameter) : 0` |
| 0x61 | counts for an *arbitrary* new house of a given GRF | 0 | needs `HasGrfFile` + `_house_mngr.GetID`, §7.1 |
| 0x62 | packed nearby-tile info at offset | 0 | shared `GetNearbyTileInformation`, packed word supplied by caller (spec 81 §6 precedent) |
| 0x63 | animation frame at offset | 0 | `isHouse(offset) ? frame : 0` |
| 0x64 | cargo acceptance history of nearby stations | 0 | **unavailable** — needs the Station registry, out of scope (§7.2) |
| 0x65 | Manhattan distance to a matching nearby house | 0 | delegated (spiral search, §7.2) |
| 0x66 | class+id of nearby house tile | `0xFFFFFFFF` | `isHouse(offset) ? classAndId : 0xFFFFFFFF` — note the *different* not-a-house sentinel from 0x63 |
| 0x67 | GRFID of nearby house tile | 0 | `isHouse(offset) ? grfId : 0xFFFFFFFF` — same sentinel asymmetry as 0x66, but the no-tile-mode default (0) differs from the with-tile not-a-house default (`0xFFFFFFFF`) |
| 0x7A | badge variable | unavailable | unavailable — deferred entirely, §7.3 |

The 0x63/0x66/0x67 "not a house" fallbacks are not uniform (0 for 0x63, but
`0xFFFFFFFF` for 0x66/0x67) — a detail easy to flatten into one constant by
mistake. The port keeps them as three separate `default:`-style branches in
`houseVariable`'s switch, each reading its own field off a `NearbyHouseTile`
discriminated union (`{ isHouse: false } | { isHouse: true; animationFrame;
classAndId; grfId }`), matching N3's `NearbyObjectId` variant shape.

### 7.1 `GetNumHouses` and the override registry — delegated, like N3's `resolveObjectType`

`GetNumHouses` (newgrf_house.cpp:235-245) reads four running counters
(map-wide id count, map-wide class count, town-wide id count, town-wide class
count) this module has no storage for — `src/sim/town.ts` is explicitly out
of scope for N4. `HouseCountQuery.countsFor(houseId)` stands in for the whole
packed-word result, supplied by the caller. Var 0x61 additionally needs
`_house_mngr.GetID(localId, grfId)` — the same override-registry shape as
N3's `ClosestInstanceQuery.resolveObjectType` — modeled as
`HouseCountQuery.resolveHouseId(localId, grfId): number | null`.

### 7.2 Var 0x65 and the Station-registry dependency of var 0x64

`GetDistanceFromNearbyHouse` (:270-305) walks a spiral tile sequence over the
live map, comparing each house's `grf_prop` against the resolving house's —
genuine world/map knowledge no parse module owns. The port delegates the
whole result: `HouseTileQuery.distanceToNearbyHouse(parameter): number`.

Var 0x64 is different in kind, not degree: it queries `StationFinder` and
`Station::goods[cargo].ConvertState()` — the Station registry, one of this
phase's explicitly forbidden files (`src/sim/station.ts`). Rather than thread
a delegate through for a single variable this phase cannot exercise
end-to-end anyway, `houseVariable` reports it `available: false`
unconditionally. This is a real deferral (not equivalent to upstream, which
always answers it) — noted here and in §8.

### 7.3 Badges (prop 0x24 / var 0x7A) — deferred, same shape as N3

Same treatment as spec 81 §7: the property is parsed and discarded (no
`GSF_BADGES` table ported), var 0x7A is simply unhandled.

## 8. A genuine upstream oddity: badges are missing from the ignore table

`IgnoreTownHouseProperty` (act0_houses.cpp:29-86) exists for exactly one
reason: when a non-0x08 property targets an id that hasn't been allocated
yet, its bytes must still be consumed so the stream stays aligned for the
next id/property. Its `switch` covers 0x09 through 0x23 — **but not 0x24**.
A GRF that emits a badge-list property (0x24) for an id before that id's
first successful 0x08 allocation hits `IgnoreTownHouseProperty`'s `default:`,
which returns `CIR_UNKNOWN` **without reading the length-prefixed badge
bytes**. In upstream this desyncs every subsequent property read for the rest
of the GRF's Action 0 stream (`ret` is merely recorded and the id loop moves
on, byte-misaligned) — a real bug, not a deliberate design choice, and one
that requires a specific (rare) property ordering to trigger: a GRF would
have to emit 0x24 for some id in a record *before* that id has ever seen a
successful 0x08, in this GRF or the same-id-numbered slot from a previous
record.

This port's `ignoreHouseProperty` matches upstream's table exactly, 0x24
included as absent — i.e. it returns `false` (unknown width) for 0x24 the
same as any truly-unrecognized property, which triggers the port's own
generic "unknown property width: bail the whole scan" fallback (§9,
consistent with N2/N3's established tolerance, itself already a
simplification of upstream's narrower per-id `CIR_UNKNOWN`). The port does
**not** "fix" the missing case — porting the bug faithfully was judged more
valuable than silently correcting undocumented upstream behavior no spec
asked for.

## 9. Construction stage: a 5-bit counter, not two independent fields

`GetHouseBuildingStage`/`GetHouseConstructionTick` (town_map.h:184-249) share
one 5-bit tile field (`m5` bits 0-4): bits 0-2 are a tick counter (0-7), bits
3-4 are the construction stage (0-3). `IncHouseConstructionTick` increments
the **combined 5-bit value** by 1 (`AB(m5, 0, 5, 1)`) — when the 3-bit tick
wraps from 7 to 0, the carry lands directly in the stage bits, advancing it
automatically. Two independently-incremented counters would never carry into
each other this way and would be wrong.

**The second trap**: once a house is complete, `m5`'s bit-space is reused
for something else entirely (age tracking, per `ResetHouseAge`'s doc comment
— "during construction stages the map space is used otherwise"). `GetHouse
BuildingStage` special-cases this with a *separate* completed flag
(`IsHouseCompleted`, `m3` bit 7) checked *before* ever reading the counter
bits: `IsHouseCompleted(t) ? TOWN_HOUSE_COMPLETED : GB(m5,3,2)`. Reading the
5-bit field's stage portion unconditionally — the natural approach if you
only read §9's first paragraph — would decode the repurposed age bits as a
bogus stage once the house finishes.

The port exposes this as pure functions taking the completed flag explicitly,
never owning tile storage (`src/sim/newgrf_houses.ts`):

```ts
houseConstructionStage(counter: number): number   // GB(counter, 3, 2)
houseConstructionTick(counter: number): number     // GB(counter, 0, 3)
incHouseConstructionCounter(counter: number): number // (counter + 1) & 0x1F
houseBuildingStage(completed: boolean, counter: number): number
  // completed ? TOWN_HOUSE_COMPLETED : houseConstructionStage(counter)
```

No tile is read or written by this module — town growth (which alone decides
when a house's stage/tick actually advance) is out of scope, per the phase's
SCOPE LIMIT. These functions exist so the variable-scope var 0x40 has a
correctly-shaped building-stage input to consume once a later phase wires a
real tile store behind it.

## 10. What N4 implements

- `src/sim/newgrf_houses.ts`:
  - The property table (`readHouseProp`, `ignoreHouseProperty`,
    `scanHouseSpecs`), an id-keyed `HouseSpecRegistry` (0..4095) whose
    allocator takes a caller-supplied `HouseSubstituteBase` (§2), replicating
    the copy-with-two-exceptions semantics exactly.
  - `GrfBuildingFlag`, `HouseZone`, `HouseExtraFlag`, `HouseCallbackMask`,
    `AnimationStatus` enums at upstream's exact wire values.
  - `packHouseZones`/`unpackHouseZones` (§6's bit-gap, pure and tested).
  - `houseConstructionStage`/`houseConstructionTick`/
    `incHouseConstructionCounter`/`houseBuildingStage` (§9).
  - The full variable scope (`houseVariable`, `decodeOffset`) over a
    caller-supplied `HouseTileQuery`, `HouseCountQuery`, `NearbyHouseTile`.
- Nothing here builds a house, runs a callback, or touches `src/sim/town.ts`
  or `src/sim/save.ts` — parse + resolve only, matching N2/N3's split.

## 11. Deferred

- **Cargo-type resolution** (props 0x0F, 0x1E, 0x20, 0x23; var 0x64's own
  cargo lookup) — needs the GRF's translation table and, for 0x0F, the active
  climate setting. Raw translation-index bytes are stored; no `CargoType` is
  ever produced by this module.
- **Building/class name strings** (props 0x12, 0x1C) — raw GRF ids kept,
  Action 4 string-mapping and the cross-GRF house-class registry
  (`AllocateHouseClassID`) both out of scope.
- **The house override registry** (`_house_mngr`, prop 0x15's `override_id`
  and var 0x61's `GetID`/var 0x67's `GetGRFID`) — parsed and exposed as plain
  values/delegates, never actually resolved by this module, mirroring N3's
  `ObjectOverrideManager` deferral.
- **Var 0x64** (cargo acceptance history of nearby stations) — needs the
  Station registry, an explicitly out-of-bounds file for this phase; always
  `available: false` here, a real (documented) gap versus upstream.
- **Badges** (prop 0x24 / var 0x7A) — parsed-and-discarded / unhandled, same
  as N3.
- **Animation execution** — as N3 §7: properties parse into the spec (0x1A/
  0x1B) and var 0x46/0x63 read whatever `animationFrame` a caller supplies;
  no tile-loop advance machinery exists in `src/sim` yet.
- **Construction-stage wiring into town growth** — §9's functions are pure
  and unattached to any tile store; `src/sim/town.ts` is out of scope per the
  phase's hard SCOPE LIMIT.
- **GRF-disable on over-length prop 0x23** — approximated as an ordinary
  parse-fault bail (§5), since this module has no GRF-disable mechanism.

## 12. Determinism

Presentation/parse only, matching N2 §8 and N3 §9: `scanHouseSpecs`,
`houseVariable`, `packHouseZones`/`unpackHouseZones`, and the
construction-stage helpers are pure functions of their inputs. Nothing here
writes a tile, mutates town/save state, or reads `Math.random`/`Date.now`.
`src/sim` gains a parser and a resolver, not behaviour; the determinism hash
is untouched.
