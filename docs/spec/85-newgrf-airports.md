# N6 — NewGRF airports (feature 0x0D) + airport tiles (feature 0x11)

Upstream: ref/openttd @ 15.3 (pinned commit `14ec60f2`)
- `src/newgrf/newgrf_act0_airports.cpp:28-174`  (`AirportChangeInfo`, feature 0x0D)
- `src/newgrf/newgrf_act0_airports.cpp:176-262` (`AirportTilesChangeInfo`, feature 0x11)
- `src/newgrf/newgrf_act0.cpp:95-138`           (`HandleChangeInfoResult` — `CIR_*` → `DisableGrf` mapping)
- `src/newgrf_airport.h:1-213`                   (`AirportSpec`, `AirportTileTable`, `AirportClassID`)
- `src/newgrf_airport.cpp:1-295`                 (`AirportSpec::Get`, `AirportScopeResolver::GetVariable`)
- `src/newgrf_airporttiles.h:1-96`               (`AirportTileSpec`, resolvers)
- `src/newgrf_airporttiles.cpp:1-347`            (`AirportTileScopeResolver::GetVariable`, `GetRelativePosition`, `GetAirportTileIDAtOffset`)
- `src/table/airport_defaults.h:1-400`           (10 original layouts, `_origin_airport_specs[]`)
- `src/airport.h`                                (id-space constants)
- `src/newgrf_callbacks.h:427-434`               (`AirportTileCallbackMask`)
- `src/station_type.h:103-111`                   (`AirportAnimationTrigger`)
- `src/direction_type.h`                          (`Direction` — rotation values)
- `src/map_type.h:31-34`                          (`TileIndexDiffC` — `int16_t` x/y)

Template: spec 83 (`docs/spec/83-newgrf-industries.md`) + `src/sim/newgrf_industries.ts` /
`src/sim/newgrf_industry_tiles.ts` (N5, closest precedent — one tile feature, one
layout-bearing feature). Spec 82 (N4) for the ignore-table gap narrative shape.

## 0. Scope

Parse + resolve only, matching N2-N5. This phase does **not**:
- merge parsed specs into `src/sim/data/airports.ts`'s `AIRPORT_SPECS`,
- rewire `src/sim/airport_fta_move.ts`'s FTA driver (read-only, untouched),
- implement `AirportOverrideManager`/`AirportTileOverrideManager` (cross-GRF
  id translation — deferred, matching `ObjectOverrideManager`/`_house_mngr`
  precedent),
- implement badges (`ReadBadgeList`/`GetBadgeVariableResult`) beyond a
  width-only skip / `available:false` stub, matching every prior phase,
- implement `GetRandomBits`/`StorePSA` beyond stubs (matching houses/
  industries/objects).

Two new modules (`src/sim/newgrf_airports.ts` feature 0x0D,
`src/sim/newgrf_airport_tiles.ts` feature 0x11), this spec, and
`test/sim/newgrf_airports_n6.test.ts`. Nothing else is touched.

## 1. THE ALLOCATOR QUESTION — two independent verdicts

Prior phases found three different prop-0x08 policies. Airports and airport
tiles are each checked against `AirportChangeInfo`/`AirportTilesChangeInfo`
directly — no assumption of symmetry between them, and none holds.

### 1.1 Airports (feature 0x0D) — copy-once, WITH 0xFF-disable

`AirportChangeInfo`, case 0x08 (newgrf_act0_airports.cpp:49-75):

```cpp
case 0x08: {
    uint8_t subs_id = buf.ReadByte();
    if (subs_id == 0xFF) {
        // Skip this one -- read the property so we know its size, but
        // this airport won't be pointed to.
        AirportSpec::dummy.enabled = false;
        as = &AirportSpec::dummy;
        break;
    } else if (subs_id >= NEW_AIRPORT_OFFSET) {
        GrfMsg(1, "AirportChangeInfo: Airport subst. id {} out of range, ignoring", subs_id);
        continue;
    } else if (*this->specs[airport] == nullptr) {
        *this->specs[airport] = std::make_unique<AirportSpec>(*AirportSpec::GetWithoutOverride(subs_id));
        ...
    }
    as = this->specs[airport]->get();
    break;
}
```

This is houses'/industries' shape: `subs_id == 0xFF` is a distinct disable
branch (routes the id at a shared `dummy` spec with `enabled = false`,
**not** a per-id allocation — every `0xFF` id aliases the same dummy
object), `subs_id >= NEW_AIRPORT_OFFSET` is a silent ignore (`continue`,
no write at all, id stays unallocated), and the real allocation is
copy-once (`*this->specs[airport] == nullptr` guards the `make_unique`,
so a second prop-0x08 for the same id is a no-op — matches houses'/
industries' idempotent-allocate wording exactly).

**Verdict: airports use the houses/industries policy** — copy-once, with a
0xFF-disable branch aliasing a shared dummy.

### 1.2 Airport tiles (feature 0x11) — copy-once, WITHOUT 0xFF-disable

`AirportTilesChangeInfo`, case 0x08 (newgrf_act0_airports.cpp:197-218):

```cpp
case 0x08: {
    uint8_t subs_id = buf.ReadByte();
    if (subs_id >= NEW_AIRPORTTILE_OFFSET) {
        GrfMsg(1, "AirportTilesChangeInfo: Airport tile subst. id {} out of range, ignoring", subs_id);
        continue;
    } else if (*this->tiles[airpttile] == nullptr) {
        *this->tiles[airpttile] = std::make_unique<AirportTileSpec>(*AirportTileSpec::Get(subs_id));
        (*this->tiles[airpttile])->animation = {};
        ...
    }
    tsp = this->tiles[airpttile]->get();
    break;
}
```

No `subs_id == 0xFF` case at all. Range-check (`>= NEW_AIRPORTTILE_OFFSET`)
is a silent ignore, same as airports' own; allocation is copy-once
(`*this->tiles[airpttile] == nullptr` guard, same idempotent shape); and
allocation forces `animation = {}` (a reset of the animation-info struct)
regardless of what the substitute's own `animation` field held — the only
one of the two features' allocators that forces any field post-copy.

**Verdict: airport tiles use the industry-tiles policy** — copy-once, no
0xFF-disable branch, exactly matching `IndustryTileSpecRegistry.allocate`
(spec 83 §1) — with the added animation-reset just described (industry
tiles' own allocator resets `animProduction`/`animNext` similarly, so this
"reset one field on copy" shape is itself a repeat of the N5 precedent,
just applied to a different field).

### 1.3 Consequence for this port

Two independent registries, two independent `allocate()` methods:
`AirportSpecRegistry.allocate` takes a `subsId === 0xff` branch that
returns/creates a shared disabled dummy spec (mirroring houses'/
industries' own 0xFF handling); `AirportTileSpecRegistry.allocate` has no
such branch and additionally always resets `animation` fields to the
"no animation" seed on the *first* allocation only (never on repeat calls,
since repeat calls are no-ops per the copy-once guard).

## 2. THE INGORE-TABLE GAP — bigger than N4's or N5's

N4 found houses missing prop 0x24 from `IgnoreTownHouseProperty`. N5 found
industry tiles missing prop 0x14 from `IgnoreIndustryTileProperty`. Both are
single-property gaps inside an otherwise-complete ignore table.

**Airports and airport tiles have no ignore table at all.** Exhaustive grep
of `ref/openttd/src` for `IgnoreAirport`/`IgnoreAirportTile` (and any
function taking an `AirportChangeInfo`/`AirportTilesChangeInfo`-shaped
signature that only skips bytes) returns zero hits. Neither
`newgrf_act0_airports.cpp` nor any other file defines one.

Instead, each `ChangeInfo` function guards every id with an inline check,
immediately before entering the property switch:

```cpp
// AirportChangeInfo, newgrf_act0_airports.cpp:43
if (as == nullptr && prop != 0x08 && prop != 0x09) {
    GrfMsg(1, "AirportChangeInfo: Attempt to modify undefined airport {}, ignoring", airport);
    return CIR_INVALID_ID;
}
```

```cpp
// AirportTilesChangeInfo, newgrf_act0_airports.cpp:191
if (prop != 0x08 && tsp == nullptr) {
    GrfMsg(1, "AirportTilesChangeInfo: Attempt to modify undefined airport tile {}, ignoring", airpttile);
    return CIR_INVALID_ID;
}
```

`CIR_INVALID_ID` is not "skip this one property/id and keep going" — it is
a `return` out of the entire `ChangeInfo` call for that outer property loop
iteration (all remaining ids for the current property, and consequently
the record's remaining bytes, are never read). And per
`HandleChangeInfoResult` (newgrf_act0.cpp:112-127):

```cpp
case CIR_UNKNOWN:
    GrfMsg(0, "{}: Unknown property 0x{:02X} of feature 0x{:02X}, disabling", caller, property, feature);
    [[fallthrough]];
case CIR_INVALID_ID: {
    GRFError *error = DisableGrf(cir == CIR_INVALID_ID ? STR_NEWGRF_ERROR_INVALID_ID : STR_NEWGRF_ERROR_UNKNOWN_PROPERTY);
    ...
    return true;
}
```

`CIR_INVALID_ID` disables the **entire GRF** — same severity class as an
unknown property, not a narrower "this one id is skipped" outcome. Because
there is no ignore table, this is not a gap affecting one wayward property
(houses' 0x24, industry tiles' 0x14) — it is the **general case**: for
airports, *every* property other than 0x08 targeting an id not yet
allocated by a prior prop-0x08 disables the GRF; same for airport tiles
with every property other than 0x08. Houses/industries/industry-tiles all
have a safety net (silently consume-and-continue) for exactly this
situation on every property except the one or two gaps found; airports and
airport tiles have no safety net for *any* property.

This port's `scanAirportSpecs`/`scanAirportTileSpecs` therefore have no
`ignoreXProperty` function at all — mirroring upstream's absence — and bail
the whole scan immediately when a non-allocator property targets an
unallocated id (see §7).

### 2.1 The vestigial airports prop 0x09

Airports' guard carves out `prop != 0x09` as well as `prop != 0x08` — i.e.
prop 0x09 is allowed to reach the switch even when `as == nullptr`. But
`AirportChangeInfo`'s switch (newgrf_act0_airports.cpp:49-169) has **no
case 0x08's sibling case 0x09 at all** — only 0x08, 0x0A, 0x0C, 0x0D, 0x0E,
0x0F, 0x10, 0x11, 0x12, then `default: return CIR_UNKNOWN`. So the
`prop != 0x09` carve-out is dead: reaching the switch with `prop == 0x09`
still falls to `default`, setting `ret = CIR_UNKNOWN` — the exception
changes nothing observable, because there was never a handler for it to
protect.

This looks like a residue of airport *tiles*' own prop 0x09 (`override_id`,
a real, implemented property for feature 0x11 — see §4.2) — plausibly a
copy-paste of the guard condition between the two `ChangeInfo` functions
that wasn't fully adapted when airports never grew" analogous property.
This is presented as informed speculation, not a confirmed upstream commit
history claim.

This port does not special-case prop 0x09 in the null-guard: since there is
no case for it either way (allocated or not), `readAirportProp` returning
`false` for prop 0x09 already produces the correct outcome (unknown
property → bail) uniformly, regardless of allocation state. Reproducing the
literal `prop !== 0x09` carve-out in the guard would require calling
`readAirportProp` with a `null` spec, which is not a shape this port's
types allow — and would not change what happens next in any case (see §7
for the exact scan-loop shape).

## 3. Id-space constants

Airports (`src/airport.h`):
- `NEW_AIRPORT_OFFSET = 10` — first GRF-assignable id (10 original airports:
  country, city, heliport, metropolitan, international, commuter, helidepot,
  intercontinental, helistation, oilrig — `_origin_airport_specs[]`,
  airport_defaults.h:379-390).
- `NUM_AIRPORTS_PER_GRF = 128` — record id-range bound.
- `NUM_AIRPORTS = 128` — total id space.
- `AT_INVALID = 254` — not used by Action 0 parsing itself; noted for
  completeness.

Airport tiles (`src/airport.h`):
- `NEW_AIRPORTTILE_OFFSET = 74` — first GRF-assignable id.
- `NUM_AIRPORTTILES_PER_GRF = 255` — record id-range bound.
- `NUM_AIRPORTTILES = 256` — total id space.
- `INVALID_AIRPORTTILE = 256` (== `NUM_AIRPORTTILES`).

## 4. Property tables

### 4.1 Airports (feature 0x0D), `AirportChangeInfo` (newgrf_act0_airports.cpp:28-174)

| Prop | Field | Width | Notes |
|------|-------|-------|-------|
| 0x08 | allocator | byte | §1.1 |
| 0x0A | `layouts` (+ derived `size_x`/`size_y`) | variable | §5 |
| 0x0C | `min_year`, `max_year` | **two words** | one property number, two full `uint16_t` reads back to back — unlike houses' single packed availability-years word (spec 82's analogous property). If only one word is meant to be "unlimited", upstream still always reads both. |
| 0x0D | `ttd_airport_type` | byte | raw storage of the original-airport-type enum this GRF airport should be treated as for AI/game-script purposes; not resolved further by this port. |
| 0x0E | `catchment` | byte | clamped `[1, MAX_CATCHMENT]` (`MAX_CATCHMENT = 10`, station_type.h). |
| 0x0F | `noise_level` | byte | unclamped. |
| 0x10 | `name` (StringID) | word | GRF string id, stored raw (string table resolution out of scope, matches every other phase). |
| 0x11 | `maintenance_cost` | word | unclamped. |
| 0x12 | badges | `ReadBadgeList(buf, GSF_AIRPORTS)` | width-only skip (word count + that many words), matching every prior phase's badge handling. |
| other | — | — | `CIR_UNKNOWN` (unimplemented property; GRF-disabling, per §2). |

No case 0x09 (§2.1). No case 0x0B (upstream skips straight from 0x0A to
0x0C — not a gap, simply an id upstream never allocated a property to).

### 4.2 Airport tiles (feature 0x11), `AirportTilesChangeInfo` (newgrf_act0_airports.cpp:176-262)

| Prop | Field | Width | Notes |
|------|-------|-------|-------|
| 0x08 | allocator | byte | §1.2 |
| 0x09 | `override_id` (`AirportTileOverride`) | byte | **does not require `tsp` allocated** — but IS still gated by the shared `prop != 0x08 && tsp == nullptr` guard (unlike airports' own guard, which explicitly exempts this prop number). This is the reverse asymmetry to §2.1: here a real, implemented property is guarded exactly like every other property (no exemption), whereas airports exempt a property number that turns out to have no handler at all. Deferred (override registry out of scope, spec §0); stored on the spec as a raw id. |
| 0x0E | `callback_mask` | byte | `AirportTileCallbackMask` bits (§6). |
| 0x0F | `animation.frames` (byte), `animation.status` | **two bytes** | frame count then status byte, same packing shape as industry tiles' own 0x0F. |
| 0x10 | `animation.speed` | byte | **NOT clamped** — contrast with industry tiles' own prop 0x10, which clamps to `[1, 16]` (spec 83 §6/N5's `readIndustryTileProp` case 0x10). Stored as-is, `[0, 255]`. |
| 0x11 | `animation.triggers` | byte | `AirportAnimationTrigger` bits (§6). |
| 0x12 | badges | `ReadBadgeList(buf, GSF_TRAMTYPES)` | **upstream passes the wrong feature constant** (`GSF_TRAMTYPES` instead of `GSF_AIRPORTTILES`) — newgrf_act0_airports.cpp:251-252. Looks like a genuine upstream copy-paste bug. Harmless to this port either way, since badges are a width-only skip regardless of which feature id is threaded through; noted for completeness, not "fixed" (this port doesn't thread a feature id into its badge-skip at all). |
| other | — | — | `CIR_UNKNOWN` (§2). |

No case 0x0A-0x0D (upstream jumps from 0x09 straight to 0x0E — again, not a
gap, just unallocated property numbers).

`animation_special_flags` (`AirportTileSpec` field, newgrf_airporttiles.h)
is never written by any Action 0 property — it is only ever inherited
verbatim from the substitute on allocation, or left at whatever the static
default table seeded. This port's `GrfAirportTileSpec` still carries the
field (copied by the allocator, per §1.2) for completeness, but no
`readAirportTileProp` case ever touches it — faithful to upstream having
none either.

## 5. Airport layout parsing (prop 0x0A)

`AirportChangeInfo` case 0x0A (newgrf_act0_airports.cpp:78-135):

```cpp
case 0x0A: {
    uint8_t num_layouts = buf.ReadByte();
    buf.ReadDWord(); // total size of definition, unneeded
    std::vector<AirportTileLayout> layouts;
    layouts.reserve(num_layouts);
    uint32_t size_x = 0, size_y = 0;

    for (uint8_t j = 0; j != num_layouts; ++j) {
        AirportTileLayout layout;
        layout.rotation = static_cast<Direction>(2 * buf.ReadByte());
        for (;;) {
            AirportTileTable &tile = layout.tiles.emplace_back();
            tile.ti.x = buf.ReadByte();
            tile.ti.y = buf.ReadByte();
            if (tile.ti.x == 0 && tile.ti.y == 0x80) {
                /* Convert terminator to the acceptable one. */
                tile.ti.x = -0x80;
                tile.ti.y = 0;
                layout.tiles.pop_back();
                break;
            }
            /* Watch out, terminator is not 0, 0x80 but 0x80, 0. Do not use 0, 0x80 as new terminator. */
            if (tile.ti.x == -0x80 && tile.ti.y == 0) {
                layout.tiles.pop_back();
                break;
            }
            tile.gfx = buf.ReadByte();
            if (tile.gfx == 0xFE) {
                /* Use a new tile from this GRF */
                int local_tile_id = buf.ReadWord();
                /* Read the ID from the current set. */
                ...
            } else if (tile.gfx == 0xFF) {
                tile.ti.x = static_cast<int8_t>(tile.ti.x);
                tile.ti.y = static_cast<int8_t>(tile.ti.y);
            }
            if (layout.rotation == DIR_E || layout.rotation == DIR_W) {
                size_x = std::max<uint32_t>(size_x, tile.ti.y + 1);
                size_y = std::max<uint32_t>(size_y, tile.ti.x + 1);
            } else {
                size_x = std::max<uint32_t>(size_x, tile.ti.x + 1);
                size_y = std::max<uint32_t>(size_y, tile.ti.y + 1);
            }
        }
        layouts.push_back(std::move(layout));
    }
    as->layouts = std::move(layouts);
    as->size_x = size_x;
    as->size_y = size_y;
    break;
}
```

Reading this precisely (re-verified against `TileIndexDiffC` being
`int16_t x, y` — map_type.h:31-34, **not** `int8_t` — so the `gfx == 0xFF`
branch's `static_cast<int8_t>` reinterpretation is meaningful sign-extension,
not a no-op: every other tile keeps its raw byte zero-extended `[0,255]`,
and only this sentinel deliberately narrows-then-sign-extends):

1. **Header**: one byte `num_layouts`, one dword `total_size` — read and
   discarded (upstream's own comment: "unneeded"). This port's reader must
   still consume it to stay aligned.
2. **Per layout**: one byte `rotation_raw`; actual rotation is
   `2 * rotation_raw` (i.e. always one of `DIR_N=0, DIR_E=2, DIR_S=4,
   DIR_W=6` — the four cardinal `Direction` values; `rotation_raw` itself
   is not masked or range-checked, so a GRF byte `> 3` produces a `Direction`
   value beyond the four cardinals, which upstream's own `size_x`/`size_y`
   `==DIR_E||==DIR_W` check would simply not match, falling to the `else`
   branch — this port replicates the same unchecked `2 * rotation_raw`
   arithmetic rather than clamping).
3. **Per tile**, in a loop with two possible terminators:
   - `x == 0 && y == 0x80` → converts to the canonical terminator (`x =
     -0x80, y = 0`) and pops the just-added (empty, gfx-less) tile entry,
     ending the layout. **No `gfx` byte is read for a terminator tile.**
   - `x == -0x80 && y == 0` (i.e. raw byte 0x80 for x, 0 for y) — same pop
     and stop, the "already-canonical" form; upstream's comment explicitly
     warns these two forms are not interchangeable in the wire format (only
     `x==0,y==0x80` appears from a real GRF, but both are recognized as
     terminators before any `gfx` byte is consumed).
   - Otherwise: read `gfx` (one byte).
     - `gfx == 0xFE`: read one extra word (`local_tile_id`), a reference
       into this GRF's own new-airport-tile id space — cross-GRF lookup is
       deferred (spec §0); this port records the raw local id without
       resolving it.
     - `gfx == 0xFF`: reinterpret `x`/`y` (already read, raw bytes `[0,255]`)
       as signed `int8_t` (`[-128,127]`) — the "watertile / special check"
       sentinel, matching the naming precedent from industries' own
       `GFX_WATERTILE_SPECIALCHECK` (spec 83 §5) though airports' 0xFF
       branch does **not** read any extra bytes (contrast with industries'
       own `gfx == 0xFE` branch, which does read an extra word — a
       different sentinel byte value doing the "extra word" job for a
       different feature; do not conflate the two features' sentinel
       assignments).
     - Any other `gfx` value: stored as-is, no special handling.
   - **Footprint accumulation happens after the `gfx` branch, for every
     non-terminator tile, across ALL layouts in the property (not reset per
     layout)**: if `rotation` is E or W, the accumulator swaps which
     coordinate feeds `size_x` vs `size_y` (`size_x = max(size_x, y+1)`,
     `size_y = max(size_y, x+1)`); otherwise it's the straightforward
     `size_x = max(size_x, x+1)`, `size_y = max(size_y, y+1)`. Because this
     is a single running max over every tile of every layout in the
     property (not per-layout, not reset), a later layout with a smaller
     footprint than an earlier one does not shrink `size_x`/`size_y` — the
     spec's declared footprint is always the union of every layout's
     bounding box it has ever seen in this property.
4. Final `as->layouts`, `as->size_x`, `as->size_y` are written once, after
   all layouts are parsed.

This port's `readAirportLayoutsProp` reproduces this exactly: consumes the
count byte and the discarded dword, loops layouts, loops tiles per layout
with both terminator forms, both sentinel `gfx` values, and accumulates
`sizeX`/`sizeY` with the same per-tile rotation-conditional swap, across the
whole property rather than per layout.

### 5.1 The FTA degradation rule — pinned before writing code

**Question**: what happens to `src/sim/airport_fta_move.ts`'s FTA state
machine when a GRF airport's prop 0x0A layout has no equivalent hardcoded
FTA graph?

**Answer, grounded in upstream's own code, not a pragmatic shortcut**:
nothing happens to it, because upstream itself never builds one. `AirportSpec`
(newgrf_airport.h) carries a `const AirportFTAClass *fsm` field. Searching
every write site of `fsm` across `newgrf_act0_airports.cpp` (the prop 0x0A
handler, quoted in full above, touches only `as->layouts`, `as->size_x`,
`as->size_y`) and `newgrf_airport.cpp` (the allocator,
`std::make_unique<AirportSpec>(*AirportSpec::GetWithoutOverride(subs_id))`,
copies the **entire** struct — including whatever `fsm` pointer the
substitute already had) confirms: **`fsm` is only ever populated by copying
the substitute's own `fsm` on allocation. No code path derives a new FTA
graph from a parsed prop 0x0A layout, in upstream OpenTTD 15.3, ever.** A
GRF that redefines airport id N by copying substitute id M and then
supplying its own visual tile layout still drives aircraft using
substitute M's original, hardcoded FTA graph — regardless of how different
the GRF's own layout/rotation looks. This is not a limitation this port is
introducing; it is upstream's actual, permanent behavior.

Consequently, this phase's answer to the degradation question is:
**resolve the layout (§5) for its own sake — footprint, tile graphics, the
future rendering/construction consumer — but do not attempt to drive
`airport_fta_move.ts` from it.** The existing `ftaFor(typeId)` /
`FTA_BY_TYPE` mechanism (keyed by a *substitute*-shaped small id space, not
by arbitrary GRF airport ids) remains the only FTA source, exactly as
upstream's own `fsm` field would dictate once a real bridge from parsed GRF
specs to constructible airports is eventually built (out of scope here).
This port does not modify `airport_fta_move.ts`.

### 5.2 A related, separate, deferred trap: this repo's id remap

This repo's own `src/sim/data/airports.ts` (`AIRPORT_SPECS`) and
`airport_fta_move.ts` (`FTA_BY_TYPE`) use a **7-entry, custom-ordered** id
space (`0=Small(country), 1=City, 2=Metropolitan, 3=International,
4=Commuter, 5=Heliport, 6=Helidepot`), not upstream's own **10-entry**
`_origin_airport_specs[]` order (`0=country, 1=city, 2=heliport,
3=metropolitan, 4=international, 5=commuter, 6=helidepot,
7=intercontinental, 8=helistation, 9=oilrig`). Ids 2 and 5 are swapped
between the two orderings, and three upstream types (intercontinental,
helistation, oilrig) are entirely absent from this repo's array.

This means a future bridge from a GRF's prop-0x08 `subs_id` (which is
meaningful only against upstream's own 10-entry order, since that's what
`AirportSpec::GetWithoutOverride(subs_id)` indexes) into this repo's
7-entry `AIRPORT_SPECS`/`FTA_BY_TYPE` **cannot use `subs_id` as a direct
index** — it would need an explicit remap table (or this repo's own arrays
reordered/extended to match upstream, which is a separate, larger change).
This is flagged here as a deferred risk for whoever builds that bridge; per
the explicit read-only constraint on `airport_fta_move.ts` and
`data/airports.ts`, this phase does not touch either file, and this port's
own `AirportSubstituteBase` interface is deliberately decoupled from both
(the caller supplies substitute data in whatever shape it has, exactly as
N5's `IndustrySubstituteBase` decouples from `data/industries.ts` — see
spec 83 §1).

## 6. Behaviour bit layouts (must stay bit-for-bit, not renumbered)

`AirportTileCallbackMask` (newgrf_callbacks.h:427-434) — **non-sequential**,
gaps at bit positions 2 and 3:

| Bit | Name |
|-----|------|
| 0 | `AnimationNextFrame` |
| 1 | `AnimationSpeed` |
| 4 | `ShapeCheck` |
| 5 | `DrawFoundations` |
| 6 | `Autoslope` |

`AirportAnimationTrigger` (station_type.h:103-111) — sequential:

| Bit | Name |
|-----|------|
| 0 | `Built` |
| 1 | `TileLoop` |
| 2 | `NewCargo` |
| 3 | `CargoTaken` |
| 4 | `AcceptanceTick` |
| 5 | `AirplaneTouchdown` |

## 7. Scan loop shape (both features)

Same outer walk as every prior phase: `<00> <feature> <num-props> <num-ids>
<first-id (extByte)> <props…>`, outer loop over properties, inner loop over
the id range, one value read per id per property occurrence. Differences
from N4/N5, both consequences of §2:

- No `ignoreXProperty` function exists for either feature. When `existing`
  (the looked-up spec) is `null` and the current property is not the
  allocator (0x08 for either feature), the scan **bails immediately**
  (`return registry`) — there is nothing to "silently skip", because
  upstream itself has nothing to silently skip with; it returns
  `CIR_INVALID_ID` and the whole GRF is disabled (§2). This port's bail
  serves the same role it already serves for an unknown *property*
  elsewhere: "stop applying further changes from this GRF," which is the
  closest a parse-only module can come to modeling `DisableGrf`.
- Airports' allocator (prop 0x08) additionally recognizes `subsId === 0xff`
  as a disable-branch (§1.1) before the general out-of-range check.
- Airport tiles' allocator has no such branch (§1.2), and forces the
  allocated spec's animation fields to the "no animation" seed on
  first-allocation only.
- Prop 0x09 for airports is not given a special exemption in this port's
  guard (§2.1) — it flows through the same `existing === null → bail`
  path as any other non-allocator property, which is observably identical
  to upstream's own outcome for that prop number.

## 8. Variable scope — airports (feature 0x0D)

`AirportScopeResolver::GetVariable` (newgrf_airport.cpp:161-183):

```cpp
uint32_t AirportScopeResolver::GetVariable(uint8_t variable, uint32_t parameter, bool &available) const
{
    switch (variable) {
        case 0x40: return this->layout;
        case 0x7A: return GetBadgeVariableResult(*this->ro.grffile, this->spec->badges, parameter);
    }

    if (this->st == nullptr) {
        available = false;
        return UINT_MAX;
    }

    switch (variable) {
        case 0x7C: return (this->st->airport.psa != nullptr) ? this->st->airport.psa->GetValue(parameter) : 0;
        case 0xF0: return this->st->facilities.base();
        case 0xFA: return ClampTo<uint16_t>(this->st->build_date - CalendarTime::DAYS_TILL_ORIGINAL_BASE_YEAR);
    }

    return this->st->GetNewGRFVariable(this->ro, variable, parameter, available);
}
```

Two variables (0x40, 0x7A) are answered **before** the station-null check —
unlike every other airport variable, and unlike industry tiles' resolver
(which asserts a station always exists). This port's `airportVariable`
preserves the same two-tier structure:

| Var | Meaning | Gate |
|-----|---------|------|
| 0x40 | `layout` — index of the layout used to build this station's airport | none (always available) |
| 0x7A | badges | none (always reached first) — deferred, `UNAVAILABLE` in this port |
| 0x7C | persistent storage value at `parameter` | station must exist; 0 if no PSA allocated yet |
| 0xF0 | `facilities` bitmask | station must exist |
| 0xFA | days since `DAYS_TILL_ORIGINAL_BASE_YEAR`, clamped to `uint16_t` | station must exist |
| other | delegates to `Station::GetNewGRFVariable` (station-generic vars, out of this feature's own scope) | station must exist; this port reports `UNAVAILABLE` — matching houses' var-0x64 town-delegate precedent (spec 82) of not chasing a cross-module delegate this phase doesn't own |

`GetRandomBits`/`StorePSA` (newgrf_airport.cpp:195-219) — stubs only, per
§0.

## 9. Variable scope — airport tiles (feature 0x11)

`AirportTileScopeResolver::GetVariable` (newgrf_airporttiles.cpp:164-203):

```cpp
uint32_t AirportTileScopeResolver::GetVariable(uint8_t variable, uint32_t parameter, bool &available) const
{
    assert(this->st != nullptr);
    switch (variable) {
        case 0x41: return GetTerrainType(this->tile);
        case 0x42: return to_underlying(GetTownRadiusGroup(ClosestTownFromTile(this->tile, UINT_MAX), this->tile));
        case 0x43: return GetRelativePosition(this->tile, this->st->airport.tile);
        case 0x44: return GetAnimationFrame(this->tile);
        case 0x60: return GetNearbyAirportTileInformation(parameter, this->tile, this->st->index, this->ro.grffile->grf_version >= 8);
        case 0x61: {
            TileIndex tile = GetNearbyTile(parameter, this->tile);
            if (this->st->TileBelongsToAirport(tile)) return GetAnimationFrame(tile);
            return UINT_MAX;
        }
        case 0x62: return GetAirportTileIDAtOffset(GetNearbyTile(parameter, this->tile), this->st, this->ro.grffile->grfid);
        case 0x7A: return GetBadgeVariableResult(*this->ro.grffile, this->ats->badges, parameter);
    }

    available = false;
    return UINT_MAX;
}
```

Unlike airports' own resolver (§8), there is **no** top-level station-null
gate check to model — upstream itself `assert`s a station always exists
(matching industry tiles' own resolver shape, spec 83 §9, which similarly
has no top-level gate). Every case is unconditional given a concrete tile.

| Var | Meaning | Offset decode |
|-----|---------|----------------|
| 0x41 | terrain type at this tile | — |
| 0x42 | town-radius-group of the closest town | — |
| 0x43 | `GetRelativePosition(tile, airport.tile)` — same packed word shape as industry tiles' own var 0x43 (`((y&0xF)<<20)\|((x&0xF)<<16)\|(y<<8)\|x`, `GetRelativePosition` is in fact the exact same shared upstream free function — newgrf_airporttiles.cpp declares it `extern`) | — |
| 0x44 | animation frame at this tile | — |
| 0x60 | packed nearby-tile info + "same airport" bit (`GetNearbyAirportTileInformation`); `parameter == 0` skips re-tiling (uses `this->tile` itself), matching industry tiles' own 0x60 special case (spec 83 §9) | signed nibble (`GetNearbyTile`'s default) |
| 0x61 | animation frame at a nearby tile *if it belongs to this station's airport*, else `UINT_MAX` (**not 0** — same not-0 sentinel shape as industry tiles' own 0x61) | signed nibble |
| 0x62 | airport-tile id at a nearby offset, resolved through `GetAirportTileIDAtOffset` (cross-GRF override lookup — deferred, §0; this port's delegate receives the already-decoded `(dx, dy)` and returns whatever packed id the caller computes) | signed nibble |
| 0x7A | badges | deferred, `UNAVAILABLE` in this port |
| other | `available = false` | — |

`GetRandomBits` (newgrf_airporttiles.cpp:205-208), animation-trigger
functions (`AnimateAirportTile`, `TriggerAirportTileAnimation`,
`TriggerAirportAnimation`, `DoTriggerAirportTileAnimation`) — all out of
scope (§0); this port answers variables only, no animation stepping.

## 10. What N6 implements

- `src/sim/newgrf_airports.ts`: id-space constants, `GrfAirportSpec` +
  `emptyAirportSpec`, `AirportSubstituteBase`, `AirportSpecRegistry`
  (allocate, WITH 0xFF-disable → shared dummy), layout parsing
  (`readAirportLayoutsProp`, rotation, both terminators, both `gfx`
  sentinels, cross-layout footprint accumulation), `readAirportProp`
  (props 0x0A, 0x0C-0x12; no case for 0x09), `scanAirportSpecs` (no
  ignore table; bails per §7), variable scope (`AirportQuery`,
  `airportVariable`, vars 0x40/0x7A/0x7C/0xF0/0xFA).
- `src/sim/newgrf_airport_tiles.ts`: id-space constants,
  `AirportTileCallbackMask`/`AirportAnimationTrigger` enums (bit-for-bit,
  including the non-sequential callback-mask bits), `GrfAirportTileSpec` +
  `emptyAirportTileSpec` (forced animation reset), `AirportTileSubstituteBase`,
  `AirportTileSpecRegistry` (allocate, NO 0xFF-disable), `readAirportTileProp`
  (props 0x09, 0x0E-0x12, unclamped 0x10), `scanAirportTileSpecs` (no
  ignore table; bails per §7), variable scope (`AirportTileQuery`,
  `airportTileVariable`, vars 0x41-0x44/0x60-0x62/0x7A).

## 11. Deferred (explicitly, not silently)

- Merging parsed specs into `src/sim/data/airports.ts`.
- Rewiring `src/sim/airport_fta_move.ts` (§5.1 — pinned as "keep the
  built-in FSM", not "half-build a layout-driven one").
- The `AIRPORT_SPECS`/`FTA_BY_TYPE` id-remap mismatch (§5.2) — flagged, not
  fixed.
- `AirportOverrideManager`/`AirportTileOverrideManager` cross-GRF id
  translation (prop 0x0A's `gfx == 0xFE` new-tile reference; airport tiles'
  own prop 0x09 `override_id`; var 0x62's `GetAirportTileIDAtOffset`).
- Badges (props 0x12 on both features, var 0x7A on both features) — width
  consumed / reported unavailable, values not resolved.
- `GetRandomBits`/`StorePSA` for both features — stubs only.
- `ttd_airport_type` (airports' prop 0x0D) — stored raw, not cross-checked
  against or mapped through this repo's own airport-type space.

## 12. Determinism

Pure parsing + pure variable-resolution functions, no `Math.random`,
`Date.now`, `performance.now`, DOM, or three.js imports — same posture as
every prior `newgrf_*.ts` module. Does not touch `test/determinism`'s three
suites (no save format change, no `SAVE_VERSION` bump, no live sim state
touched).
