# N7 — Stations advanced: draining D11/D12's four deferrals

Upstream: ref/openttd @ 15.3, commit `14ec60f2` (see PROVENANCE.md).

## 0. Scope

Spec 76 §6 (D12) closed with four deferrals. This phase drains all four:

1. Temp-storage registers for advanced layouts (D11's `prepareLayout`/
   `processRegisters` had nothing to feed them).
2. Nearby-tile variables 0x66-0x6B.
3. Rail continuation, variable 0x45.
4. Station animation + random triggers.

All four are implemented in `src/sim/newgrf_station_vars.ts` — no other file
changed. Everything here is pure: variable reads and geometry tables only, no
`Math.random`/`Date.now`/DOM, following the same "sim decodes + dispatches,
caller supplies map-layer facts" split already used by `newgrf_objects.ts`'s
`ObjectTileQuery.nearbyTile` (spec 81 §6).

## 1. Temp-storage registers for advanced layouts

### 1.1 What was missing

D11 ported `prepareLayout`/`processRegisters`
(`SpriteLayoutProcessor`/`ProcessRegisters`, newgrf_commons.cpp:613-657,
671-729): given a resolved sprite offset and a populated register array per
`var10`, they fold register-driven sprite/palette/bounding-box adjustments
into a prepared layout. D12 wired the *cargo pick* (which sprite group to draw
from) but nothing ever populated the register array — `src/render/grf_stations
.ts`'s `applyRegisters` filled it with zeros, with a comment saying so.

The missing piece is `GetCustomStationRelocation`
(newgrf_station.cpp:622-635):

```cpp
void GetCustomStationRelocation(SpriteLayoutProcessor &processor, const StationSpec *statspec, BaseStation *st, TileIndex tile)
{
    StationResolverObject object(statspec, st, tile, CBID_NO_CALLBACK);
    for (uint8_t var10 : processor.Var10Values()) {
        object.callback_param1 = var10;
        const auto *group = object.Resolve<ResultSpriteGroup>();
        processor.ProcessRegisters(object, var10, group != nullptr ? group->sprite - SPR_RAIL_PLATFORM_Y_FRONT : 0);
    }
}
```

For each `var10` value the layout named (`PreparedLayout.var10Values`, a
bitmask), this resolves the spec's Action 1/2/3 tree with `callback_param1 =
var10`, and processes registers from that walk regardless of whether a real
sprite group was found. Upstream is explicit that this is deliberate
(:629-631): register side effects (the `STO`/`STOP` VarAction2 operators)
happen *during* the walk, independent of whatever value the walk finally
lands on.

### 1.2 The single-cargo overload's offset formula

The sibling single-`var10` overload (:612-620) is the same walk, once:

```cpp
SpriteID GetCustomStationRelocation(const StationSpec *statspec, BaseStation *st, TileIndex tile, uint32_t var10)
{
    StationResolverObject object(statspec, st, tile, CBID_NO_CALLBACK, var10);
    const auto *group = object.Resolve<ResultSpriteGroup>();
    if (group == nullptr) return 0;
    return group->sprite - SPR_RAIL_PLATFORM_Y_FRONT;
}
```

`SPR_RAIL_PLATFORM_Y_FRONT = 1069` (table/sprites.h:408) — the offset is
relative to this sprite "to accommodate for weird NewGRF specs" (upstream's
own comment, :610). A missing group (offset 0) is valid: "A zero-length
`ResultSpriteGroup` is valid because the output value is an offset, not a
sprite ID within the `ResultSpriteGroup`" (:617-618, :632).

### 1.3 Port shape

`resolveStationRelocation(rootGroupId, registry, state, var10, cargoType,
cargo, flags, randomValue)`:

1. Allocates a fresh `Int32Array(0x110)` — one `TemporaryStorageArray` per
   call (newgrf_storage.h:173-182: cleared per top-level resolve), matching
   `SpriteGroup::Resolve` clearing `ResolverObject::temp_store` before each
   `var10`'s walk (newgrf_spritegroup.cpp).
2. Builds a `ResolveContext` (reused unmodified from `newgrf_resolve.ts`)
   whose `getVariable` is `stationRelocationVariable` — see §1.4.
3. Walks the tree with `resolveSpriteGroup` (also reused unmodified) down to
   a `RealSpriteGroup` leaf.
4. Feeds that leaf's `loaded`/`loading` lists through `resolveStationReal`
   (D12, unchanged) — the *same* cargo-pick algorithm the drawing chain uses,
   which is exactly what upstream's `Resolve<ResultSpriteGroup>()` does
   internally (`StationResolverObject::ResolveReal`, :505-545).
5. Returns `{ offset, registers }`, where `registers` is the populated temp
   array (converted to a plain `number[]` for `processRegisters`'
   `readonly number[]` parameter) and `offset` is `sprite -
   SPR_RAIL_PLATFORM_Y_FRONT`, or 0 if nothing resolved.

This is deliberately **not** a duplicate of `resolveSpriteGroup` — that
function, and `ResolveContext`/`GroupRegistry`, are imported unmodified from
`newgrf_resolve.ts`. Nothing new was added to the generic chain-walking
machinery; only a station-specific variable binder was needed.

### 1.4 The generic variables a relocation resolve needs

`stationRelocationVariable(state, var10, variable, parameter)` answers three
generic scope-resolver variables before delegating to the ordinary
`stationVariable` (newgrf_spritegroup.cpp's free `GetVariable`, which answers
these identically for every feature):

| Var    | Value                    | Why                                          |
|--------|--------------------------|-----------------------------------------------|
| 0x0C   | `CBID_NO_CALLBACK` (0)   | A relocation resolve is not a callback (newgrf_callbacks.h:24). |
| 0x10   | `var10`                  | `object.callback_param1 = var10` (:626) — this is the critical wiring D11's registers needed. |
| 0x18   | 0                        | The (unused here) second callback parameter. |

Everything else falls through to `stationVariable`, so a GRF's VarAction2
chain can branch on ordinary station variables (platform info, cargo, etc.)
exactly as it does for the cargo pick.

### 1.5 What is out of scope

Wiring `resolveStationRelocation` into `src/render/grf_stations.ts`'s
`applyRegisters` (replacing its zero-filled array with a real per-`var10`
call) is explicitly out of scope: `src/render/` is off-limits for this phase.
The sim-side chain is fully implemented and tested (see the register-carrying
round-trip test through `prepareLayout`/`processRegisters` in
`test/sim/stations_n7.test.ts`); only the render-layer call site remains as
follow-up work for whichever phase owns that file.

## 2. Nearby-tile variables 0x66-0x6B

`StationScopeResolver::GetVariable` (newgrf_station.cpp:339-397):

```cpp
case 0x66: { // Animation frame of nearby tile
    TileIndex tile = this->tile;
    if (parameter != 0) tile = GetNearbyTile(parameter, tile);
    return this->st->TileBelongsToRailStation(tile) ? GetAnimationFrame(tile) : UINT_MAX;
}
case 0x67: { // Land info of nearby tile
    Axis axis = GetRailStationAxis(this->tile);
    TileIndex tile = this->tile;
    if (parameter != 0) tile = GetNearbyTile(parameter, tile);
    Slope tileh = GetTileSlope(tile);
    bool swap = (axis == AXIS_Y && HasBit(tileh, CORNER_W) != HasBit(tileh, CORNER_E));
    return GetNearbyTileInformation(tile, this->ro.grffile->grf_version >= 8) ^ (swap ? SLOPE_EW : 0);
}
case 0x68: { // Station info of nearby tiles
    TileIndex nearby_tile = GetNearbyTile(parameter, this->tile);
    if (!HasStationTileRail(nearby_tile)) return 0xFFFFFFFF;
    uint32_t grfid = this->st->speclist[GetCustomStationSpecIndex(this->tile)].grfid;
    bool perpendicular = GetRailStationAxis(this->tile) != GetRailStationAxis(nearby_tile);
    bool same_station = this->st->TileBelongsToRailStation(nearby_tile);
    uint32_t res = GB(GetStationGfx(nearby_tile), 1, 2) << 12 | !!perpendicular << 11 | !!same_station << 10;
    if (IsCustomStationSpecIndex(nearby_tile)) {
        const auto &sm = BaseStation::GetByTile(nearby_tile)->speclist[GetCustomStationSpecIndex(nearby_tile)];
        res |= 1 << (sm.grfid != grfid ? 9 : 8) | ClampTo<uint8_t>(sm.localidx);
    }
    return res;
}
case 0x6A: { // GRFID of nearby station tiles
    TileIndex nearby_tile = GetNearbyTile(parameter, this->tile);
    if (!HasStationTileRail(nearby_tile)) return 0xFFFFFFFF;
    if (!IsCustomStationSpecIndex(nearby_tile)) return 0;
    return BaseStation::GetByTile(nearby_tile)->speclist[GetCustomStationSpecIndex(nearby_tile)].grfid;
}
case 0x6B: { // 16 bit Station ID of nearby tiles
    TileIndex nearby_tile = GetNearbyTile(parameter, this->tile);
    if (!HasStationTileRail(nearby_tile)) return 0xFFFFFFFF;
    if (!IsCustomStationSpecIndex(nearby_tile)) return 0xFFFE;
    uint32_t grfid = this->st->speclist[GetCustomStationSpecIndex(this->tile)].grfid;
    const auto &sm = BaseStation::GetByTile(nearby_tile)->speclist[GetCustomStationSpecIndex(nearby_tile)];
    return sm.grfid == grfid ? sm.localidx : 0xFFFE;
}
```

### 2.1 Offset decode — the "differs per feature" oddity

`GetNearbyTile` (newgrf_commons.cpp:411-425):

```cpp
TileIndex GetNearbyTile(uint8_t parameter, TileIndex tile, bool signed_offsets, Axis axis)
{
    int8_t x = GB(parameter, 0, 4);
    int8_t y = GB(parameter, 4, 4);
    if (signed_offsets && x >= 8) x -= 16;
    if (signed_offsets && y >= 8) y -= 16;
    if (axis == INVALID_AXIS && HasStationTileRail(tile)) axis = GetRailStationAxis(tile);
    if (axis == AXIS_Y) std::swap(x, y);
    return Map::WrapToMap(tile + TileDiffXY(x, y));
}
```

N5 found that the signed/unsigned nibble decode differs per feature.
Confirmed here: stations always call this with `signed_offsets = true`
(default, or the station var 0x67 call at :348 which also relies on the
default) — never `false`. Industries mix both across their own nearby-tile
variables (newgrf_industries.cpp:262,267,279 pass `false`; :296,302 pass
`true`). Stations are also the only feature that can pass an explicit `axis`
argument for the rail-station x/y swap — every other feature leaves it at
`INVALID_AXIS` and (for a house/industry tile) never swaps at all, since only
a rail station has an axis to swap around.

Ported as `decodeStationOffset(parameter, axis)`: sign-extend both nibbles,
then swap x/y when `axis === AXIS_Y`.

**Micro-optimisation not reproduced**: upstream skips the `GetNearbyTile`
call entirely when `parameter === 0` for vars 0x66/0x67 (:341, :348),
reusing `this->tile` directly. This is behaviourally identical to decoding
offset (0, 0) — sign-extension and the axis swap both leave (0, 0) unchanged
— so nothing is lost by always decoding and always calling the caller's
`nearby` provider. The one requirement this places on a caller: `nearby(0, 0)`
must report the same facts as the resolving tile itself.

### 2.2 Ownership split

Following the `newgrf_objects.ts` `ObjectTileQuery.nearbyTile` precedent
(spec 81 §6), `StationVarState.station.nearby(dx, dy): NearbyStationTile` is
an optional caller-supplied callback. Without it, 0x66-0x6B all report
`available: false` — the same "we do not bind this variable" behaviour D12
already tests for var 0x68 with no provider (`test/sim/
station_resolution_d12.test.ts`), which is what keeps that test green.

`NearbyStationTile` bundles the map-layer facts each variable needs:
`sameStation`, `animationFrame`, `landInfo` (already-packed
`GetNearbyTileInformation`, see §2.3), `hasStationRail`, `gfx`, `axis`, and
`spec: { grfId, localIdx } | null`.

### 2.3 Var 0x67's swap without an extra field

`GetNearbyTileInformation` (newgrf_commons.cpp:434-449) packs `tile_type <<
24 | z << 16 | terrain_type << 8 | tileh` — the low byte is the raw `Slope`
value from the *same* `GetTilePixelSlope` call `GetTileSlope` also reads
elsewhere. `CORNER_W = 0`, `CORNER_E = 2` (slope_type.h), so `HasBit(tileh,
CORNER_W)` and `HasBit(tileh, CORNER_E)` are just bits 0 and 2 of the packed
value's low byte. This means the swap check needs no separate slope/corner
field — it is computed directly from `NearbyStationTile.landInfo`:

```ts
const swap = axis === AXIS_Y && ((nt.landInfo & 1) !== ((nt.landInfo >>> 2) & 1));
return ok((nt.landInfo ^ (swap ? SLOPE_EW : 0)) >>> 0);
```

`SLOPE_EW = SLOPE_E | SLOPE_W = 4 | 1 = 5` (slope_type.h).

### 2.4 What is scoped out

Var 0x67's purchase-list (`st == nullptr`) variant is not covered — that path
needs an axis and a tile without a real station (a slope-check callback
context), which is a rare, separate call shape from the "real station tile"
scope this deferral names. `stationVariable`'s `!st` branch does not answer
0x67 at all (falls through to `UNAVAILABLE`), matching its pre-N7 behaviour.

## 3. Rail continuation, variable 0x45

`GetRailContinuationInfo` (newgrf_station.cpp:197-235):

```cpp
static uint32_t GetRailContinuationInfo(TileIndex tile)
{
    static const Direction x_dir[8] = { DIR_SW, DIR_NE, DIR_SE, DIR_NW, DIR_S, DIR_E, DIR_W, DIR_N };
    static const DiagDirection x_exits[8] = { DIAGDIR_SW, DIAGDIR_NE, DIAGDIR_SE, DIAGDIR_NW, DIAGDIR_SW, DIAGDIR_NE, DIAGDIR_SW, DIAGDIR_NE };
    static const Direction y_dir[8] = { DIR_SE, DIR_NW, DIR_SW, DIR_NE, DIR_S, DIR_W, DIR_E, DIR_N };
    static const DiagDirection y_exits[8] = { DIAGDIR_SE, DIAGDIR_NW, DIAGDIR_SW, DIAGDIR_NE, DIAGDIR_SE, DIAGDIR_NW, DIAGDIR_SE, DIAGDIR_NW };

    Axis axis = GetRailStationAxis(tile);
    const Direction *dir = axis == AXIS_X ? x_dir : y_dir;
    const DiagDirection *diagdir = axis == AXIS_X ? x_exits : y_exits;

    uint32_t res = 0;
    for (uint i = 0; i < lengthof(x_dir); i++, dir++, diagdir++) {
        TileIndex neighbour_tile = tile + TileOffsByDir(*dir);
        TrackBits trackbits = TrackStatusToTrackBits(GetTileTrackStatus(neighbour_tile, TRANSPORT_RAIL, 0));
        if (trackbits != TRACK_BIT_NONE) {
            SetBit(res, i + 8);
            if (IsTileType(neighbour_tile, MP_TUNNELBRIDGE) && GetTunnelBridgeDirection(neighbour_tile) != *diagdir) continue;
            if (trackbits & DiagdirReachesTracks(*diagdir)) SetBit(res, i);
        }
    }
    return res;
}
```

Bit `i + 8` is set whenever the `i`-th neighbour has *any* track; bit `i`
only when that track actually reaches back towards this tile — the
distinction a GRF uses to draw a dead-end buffer stop differently from a
through track. A tunnel/bridge ramp facing the wrong way keeps its
upper-byte bit (there is track there) but never gets the lower one.

### 3.1 Table derivation

`_tileoffs_by_dir` (map.cpp:149-158) resolves each `Direction` to a
`(dx, dy)` pair. `DiagdirReachesTracks` collapses `_exitdir_reaches_trackdirs`
(table/track_data.h:13-18) to `TrackBits` per `DiagDirection` (NE=0, SE=1,
SW=2, NW=3 — direction_type.h), e.g. NE = `TRACKDIR_BIT_X_NE |
TRACKDIR_BIT_LOWER_E | TRACKDIR_BIT_LEFT_N` → dropping direction →
`TRACK_BIT_X | TRACK_BIT_LOWER | TRACK_BIT_LEFT` = 1 | 8 | 16 = 25. The full
table: NE=25, SE=22, SW=37, NW=42.

Combining both tables gives the 8-entry `{dx, dy, exit}` list per axis
(`X_AXIS_NEIGHBOURS`/`Y_AXIS_NEIGHBOURS` in `newgrf_station_vars.ts`).

### 3.2 Ownership split

`railContinuationInfo(axis, neighbourAt)` owns the fixed geometry (the two
8-entry tables, the reach-table, the bit-packing loop) — none of it is
map-dependent. The caller supplies only genuine map facts per neighbour via
`RailNeighbourTile { trackBits, wrongTunnelBridgeExit? }`: the neighbour's
resolved `TrackBits`, and whether it's a tunnel/bridge ramp facing away.

`stationVariable`'s case 0x45 falls back to the old constant `0` when no
`railNeighbour` provider is supplied — the same "no-op unless wired" shape as
`enableDynamicOpen` (`src/sim/industry.ts:176-180`), except here it needs no
save-compatible flag at all, since nothing is persisted.

## 4. Station animation + random triggers

### 4.1 What upstream does — and why most of it stays out

`AnimateStationTile` (newgrf_station.cpp:895-901) drives a real per-tile
frame counter via `StationAnimationBase::AnimateTile` (an `AnimationBase`
template instance backed by `TileAnimationFrameAnimationHelper`, which reads
and writes the map's own per-tile animation-frame byte).
`TriggerStationAnimation` (:903-940) walks `GetRailTileArea(st, trigger_tile,
tas[trigger])` — real station tile lists — calls `Random()` (the game's
seeded RNG) for reseed bits, and invokes
`StationAnimationBase::ChangeAnimationFrame` per matching tile.
`TriggerStationRandomisation` (:949-...) is the same shape for
`StationRandomTrigger`, mutating `st->random_bits`/tile random bits with
fresh `Random()` output.

None of this exists in `src/sim` for **any** feature — houses, industries,
industry tiles, airport tiles, and objects all expose their own animation
frame and random bits purely as caller-supplied query fields (`q
.animationFrame`, `q.nearbyAnimationFrame(...)`, `objectRandomBits`), with no
per-tile counter or trigger-driving logic anywhere in `src/sim`. N3 and N4
both deferred station animation citing exactly this gap, and it is still
true after checking every sibling file: the actual counter/trigger driver
needs (a) real per-tile persisted frame state, (b) real station tile-list
iteration, and (c) a real seeded RNG call — all genuinely `station.ts`
territory (map/tile representation + the tile loop that ticks it), which is
off-limits for this phase.

**Decision: match the established codebase-wide pattern.** Bind the
variable/resolver-source as a pure caller-supplied value, exactly like every
other ported feature, rather than inventing a new cross-cutting counter
subsystem that no sibling feature has either. This is not a scope-reduction
relative to precedent — it *is* the precedent.

**No guard needed.** The `enableDynamicOpen`-style opt-in guard
(`src/sim/industry.ts:176-184`) exists because that feature adds new
*persisted, hashed* RNG state that would move the determinism hash and the
save format if turned on unconditionally. Nothing here does either: no new
field is written to `src/sim/state.ts`/`save.ts`, no `Int32Array`/`Map` is
added to any persisted structure, and no new `SimRandom` stream is
introduced. `stationVariable`'s new cases are optional-field reads that
default to their old constant values when the caller supplies nothing (0x4A
→ 0, 0x45 → 0, 0x66-0x6B → unavailable) — bit-for-bit what D12 already did.
Since there is no new persisted state, there is nothing to gate.

### 4.2 What is ported

- Var 0x4A (`GetAnimationFrame(this->tile)`, :334-335): `st.animationFrame ??
  0`.
- `StationScopeResolver::GetRandomBits` (:239-242) — the resolver's random
  source for `RandomizedSpriteGroup` branch selection (not a `GetVariable`
  read): `stationRandomBits(hasStation, stationBits, tileBits)` combines the
  station-wide bits with the per-tile bits shifted to the high half,
  reporting 0 with no station (the same purchase-list gate every other
  generic var uses).
- `StationScopeResolver::GetRandomTriggers` (:245-248):
  `stationRandomTriggers(hasStation, triggers)`.
- The two static `TriggerArea` coverage tables (:906-917, :951-953) as plain
  exported arrays (`STATION_ANIMATION_TRIGGER_AREA`,
  `STATION_RANDOM_TRIGGER_AREA`) — pure, GRF-independent data a future
  `station.ts` tile-loop integration will need to know which tiles a trigger
  event visits, even though the iteration itself is out of scope here.

Var 0x5F (the *readable* view of random bits + triggers, answered generically
before feature dispatch per newgrf_spritegroup.cpp) is left unbound in
`stationVariable`'s switch, matching every sibling feature file — none of
them bind it either.

## 5. What N7 implements

| Deferral (spec 76 §6)                    | Status                                                        |
|-------------------------------------------|----------------------------------------------------------------|
| Temp-storage registers                    | Closed — `resolveStationRelocation` + `stationRelocationVariable`. Render-layer call site (`grf_stations.ts`) is follow-up, out of file scope. |
| Nearby-tile vars 0x66-0x6B                 | Closed for the real-station branch. Purchase-list variant of 0x67 explicitly out of scope (§2.4). |
| Rail continuation, var 0x45               | Closed — `railContinuationInfo` + the two 8-entry neighbour tables. |
| Station animation + random triggers        | Var 0x4A and the two `GetRandomBits`/`GetRandomTriggers` accessors bound as pure caller inputs, matching every sibling feature. Real per-tile counter/trigger-driving logic stays deferred — needs `station.ts` (off-limits), and no sibling feature has one either. |

## 6. Deferred (explicitly, not silently)

- Wiring `resolveStationRelocation` into `src/render/grf_stations.ts`'s
  `applyRegisters` — sim-side chain is complete and tested; the render call
  site is out of this phase's file scope.
- Var 0x67's purchase-list (`st == nullptr`) variant.
- The actual per-tile animation-frame counter and its tick-driven advance,
  and the RNG-backed trigger/reseed mechanics of `TriggerStationAnimation` /
  `TriggerStationRandomisation` — both need real map/tile state and RNG
  ownership that belongs in `station.ts`. No sibling ported feature
  (houses, industries, industry tiles, airport tiles, objects) has built this
  either; it remains a cross-cutting gap, not a stations-specific one.
- Var 0x7A (badges) on stations — out of this deferral's scope, consistent
  with objects' own deferral of the same variable (spec 81 §6).

## 7. Determinism

Every addition in this phase is a pure function or a static lookup table:
no `Math.random`, `Date.now`, `performance.now`, DOM, or three.js import, and
nothing written to any persisted `src/sim/state.ts`/`save.ts` structure. Ran:

```
npx vitest run test/sim/stations_n7.test.ts --testTimeout=30000        # 32/32
npx vitest run test/sim/station_resolution_d12.test.ts test/determinism --testTimeout=30000   # 39/39, determinism 3/3
```

No snapshot was re-blessed; no `SAVE_VERSION` bump was needed since nothing
new is persisted.
