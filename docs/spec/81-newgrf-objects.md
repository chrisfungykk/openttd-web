# 81 — NewGRF objects, feature 0x0F (N3)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/newgrf/newgrf_act0_objects.cpp:1-204` — `IgnoreObjectProperty` (:25-66) and
  `ObjectChangeInfo` (:76-200): properties 0x08-0x19.
- `src/newgrf_object.h:24-41` — `ObjectFlag` (the real wire bit layout) and
  `OBJECT_SIZE_1X1`.
- `src/newgrf_object.h:60-108` — `ObjectSpec`.
- `src/newgrf_object.cpp:159-162` — `ObjectScopeResolver::GetRandomBits`.
- `src/newgrf_object.cpp:170-259` — `GetObjectIDAtOffset`,
  `GetNearbyObjectTileInformation`, `GetClosestObject`,
  `GetCountAndDistanceOfClosestInstance`.
- `src/newgrf_object.cpp:262-375` — `ObjectScopeResolver::GetVariable`:
  variables 0x40-0x48, 0x60-0x64, 0x7A.
- `src/newgrf_object.cpp:115-141` — `ResetObjects`, `ObjectSpec::BindToClasses`.
- `src/newgrf_commons.cpp:411-449` — `GetNearbyTile`, `GetNearbyTileInformation`
  (shared machinery; object vars 0x60-0x63 are one of several consumers).
- `src/object_type.h:16-41` — `ObjectType`/`NEW_OBJECT_OFFSET`/`NUM_OBJECTS`/
  `NUM_OBJECTS_PER_GRF`, `ObjectAnimationTrigger`.
- `src/newgrf_callbacks.h:414-422` — `ObjectCallbackMask`.
- `src/newgrf_animation_type.h:13-23` — `AnimationStatus`.
- `src/table/object_land.h:1-134` — `_original_objects` (already ported as S6's
  `OBJECT_SPECS`, `src/sim/objects.ts`; cross-referenced, not re-ported).
- `src/newgrf_animation_base.h:1-151` — `AnimationBase` (deferred, §7).

## 0. What sits under this

S6 (`src/sim/objects.ts`) already models the five built-in objects — id,
footprint, cost, placement rules — as a plain array indexed by `ObjectType`
(0-4). N3 adds the Action 0/1/2/3 side: a GRF-local spec registry (ids
0..64000, keyed by whatever the GRF says, the way `newgrf_stations.ts`'s
`scanStationSpecs` keys by station id) plus feature 0x0F's variable scope.
This is the same "parse + resolve" split N2 (spec 80) drew for canals: no
tile is written, no sprite is chosen, only property bytes are decoded and
variable reads are answered.

The two registries are deliberately not merged. Upstream doesn't merge them
either until `ObjectOverrideManager` assigns GRF specs into the same
`_object_specs` vector S6's five occupy (`NEW_OBJECT_OFFSET = 5`,
`object_type.h:24`) — that id-allocation step is further wiring, not part of
this phase.

## 1. The property table (`ObjectChangeInfo`, act0_objects.cpp:76-200)

| prop | field | width | note |
|---|---|---|---|
| 0x08 | Class ID | dword | **the allocator** — see §2 |
| 0x09 | Class name | word | GRF string id, string-mapping deferred (raw id kept) |
| 0x0A | Object name | word | GRF string id, string-mapping deferred (raw id kept) |
| 0x0B | Climate mask | byte | `LandscapeTypes` bitmask: bit0=temperate..bit3=toyland |
| 0x0C | Size | byte | packed nibbles; a zero nibble resets to `OBJECT_SIZE_1X1` (:128-131) |
| 0x0D | Build cost multiplier | byte | **also seeds** clear cost multiplier (:134-137) |
| 0x0E | Introduction date | dword | |
| 0x0F | End of life date | dword | |
| 0x10 | Flags | word | `ObjectFlag` bits — see §5 for the layout trap |
| 0x11 | Animation info | byte+byte | frames, then status (`AnimationStatus`) |
| 0x12 | Animation speed | byte | |
| 0x13 | Animation triggers | word | `ObjectAnimationTrigger` bits |
| 0x14 | Removal cost multiplier | byte | **overrides** the 0x0D seed |
| 0x15 | Callback mask | word | `ObjectCallbackMask` bits |
| 0x16 | Building height | byte | |
| 0x17 | Views | byte | not in {1,2,4} resets to 1 (:179-182) |
| 0x18 | Generate amount | byte | attempted count per 256² map at worldgen |
| 0x19 | Badge list | word-count + word\* | length-prefixed; read and discarded — §7 |

Anything else is `CIR_UNKNOWN`: as with N2, this ends the record's remaining
properties rather than disabling the GRF.

The id range check is `last > NUM_OBJECTS_PER_GRF` (`:80-83`,
`NUM_OBJECTS_PER_GRF = NUM_OBJECTS = 64000`, `object_type.h:25-26`) — a record
whose range overflows that is skipped outright (`CIR_INVALID_ID`), the same
shape N2's `CF_END` check takes, just with a much larger ceiling. Unlike N2
there is no off-by-one to inherit here: the loop is a plain `id < last`
against a bound that is never tight in practice.

## 2. The allocator oddity: unlike stations, property order matters

This is the trap a reimplementation modeled on `newgrf_stations.ts` walks
straight into.

Stations (spec 72, `newgrf_stations.ts:213`) allocate a spec "the first time
*any* property mentions its id" — property order within the record doesn't
matter. Objects do not work that way. `ObjectChangeInfo` (:88-96):

```cpp
for (uint id = first; id < last; ++id) {
    auto &spec = _cur_gps.grffile->objectspec[id];
    if (prop != 0x08 && spec == nullptr) {
        // If the object property 08 is not yet set, ignore this property
        ChangeInfoResult cir = IgnoreObjectProperty(prop, buf);
        ...
        continue;
    }
    switch (prop) { case 0x08: /* allocate */ ... }
}
```

**Property 0x08 (Class ID) is the only allocator.** Any other property that
names an id before 0x08 has ever been seen for that id — whether earlier in
the same record or in an earlier record entirely, since `objectspec` persists
across the whole GRF load — is read (by `IgnoreObjectProperty`, using the
same width table as the real one, so the byte stream stays aligned) and then
**discarded**. A GRF that writes `0x0C` (size) before `0x08` (class id) for
some id silently loses that size property; the id then gets `OBJECT_SIZE_1X1`
by default once 0x08 finally allocates it, and there is no error — upstream
gives no diagnostic for this, it's just quietly gone.

The port matches this exactly: `scanObjectSpecs` (`src/sim/newgrf_objects.ts`)
checks "does a spec already exist for this id" before dispatching a non-0x08
property, and calls `ignoreObjectProperty` (byte-width-only, no field writes)
when it doesn't.

## 3. Size, cost multipliers, views — three self-correcting fields

Three properties validate their own input and silently fall back rather than
rejecting the GRF:

- **0x0C size**: `GB(size,0,4)==0 || GB(size,4,4)==0` (either nibble zero) →
  `OBJECT_SIZE_1X1` (`0x11`, i.e. 1×1).
- **0x0D build cost multiplier**: also writes the *clear* cost multiplier to
  the same value, on the theory that most objects clear for what they cost to
  build. 0x14 (`Removal cost multiplier`), if it appears after 0x0D in
  property order, overwrites that seed — property order within one id's
  history matters here too, though non-destructively either way.
- **0x17 views**: must be 1, 2, or 4; anything else (including 0) resets to 1.

## 4. The variable scope (`ObjectScopeResolver::GetVariable`, newgrf_object.cpp:262-375)

The resolver runs in one of two modes, and *which* variables are even
reachable depends on the mode — not just what value they'd read:

**With a built object** (`this->obj != nullptr`): every variable below falls
through to the single shared switch (:313-368) and is answered from the
object's own state.

**Without one** (`this->obj == nullptr` — a purchase-list preview, or a
placement/slope-check callback before the object exists): a gate switch
(:269-308) runs *first*. It allows 0x41, 0x45, 0x46, 0x60, 0x61, 0x62, 0x64
through to the shared switch (0x45/0x46 additionally resolve "closest town"
since there's no object to read `obj->town` from), early-returns 0x42, 0x44,
0x48, 0x7A with resolver-level substitutes (current date instead of build
date, the acting company instead of the tile owner, the requested preview
view instead of the built view), and sends **everything else — 0x40, 0x43,
0x47, 0x63, and any unlisted variable — to `unhandled`** (unavailable),
without ever reaching the shared switch's cases for them.

| var | meaning | no-object behaviour |
|---|---|---|
| 0x40 | relative position (offset from the object's north tile), packed `y<<20 \| x<<16 \| y<<8 \| x` — no masking, the four fields are written raw | **unavailable** |
| 0x41 | `(tile slope << 8) \| terrain type` | same formula |
| 0x42 | construction date | current game date, not the object's build date |
| 0x43 | animation frame counter | **unavailable** |
| 0x44 | founder | the acting company, not `GetTileOwner` |
| 0x45 | town zone (16) + clamped Manhattan distance | town = closest to the tile, not `obj->town` |
| 0x46 | squared Euclidean distance to town | same substitution |
| 0x47 | object colour | **unavailable** |
| 0x48 | view | the resolver's requested view, not `obj->view` |
| 0x60 | object id at offset — §6 | same formula |
| 0x61 | random bits at offset, only if same object instance | same formula (always 0: no object to match) |
| 0x62 | packed tile info at offset + "is same object" bit | same formula |
| 0x63 | animation frame at offset, only if same object instance | **unavailable** |
| 0x64 | count + distance of closest instance of a type | same formula |
| 0x7A | badge variable | deferred entirely — §7 |

The port folds this into one `ObjectTileQuery` the caller builds per resolve
(mirroring N2's `CanalTileQuery`): a `hasObject` flag plus one field per
substitution pair (`buildDate`/`currentDate`, `tileOwner`/`currentCompany`,
etc.), so `objectVariable` only has to pick the right field, not re-derive
"is there an object" branching per variable. The four object-only variables
(0x40, 0x43, 0x47, 0x63) are gated on `hasObject` up front.

## 5. Two incompatible `ObjectFlag` numberings already exist in this repo

**This is the finding that would bite hardest if missed.**
`src/sim/objects.ts` already exports an `ObjectFlag` enum (S6, for the five
built-in objects' placement rules: water/ground legality, removability,
foundation display). Its bit values were assigned in declaration order —
`CannotRemove = 1<<0, OnlyInScenedit = 1<<1, OnlyInGame = 1<<2, ...` — which
is **not** upstream's wire order. Upstream's real `ObjectFlag`
(`newgrf_object.h:25-40`) is:

| bit | upstream `ObjectFlag` | S6's `ObjectFlag` bit |
|---|---|---|
| 0 | OnlyInScenedit | — (S6 bit 1) |
| 1 | CannotRemove | — (S6 bit 0) |
| 2 | Autoremove | — (S6 bit 3) |
| 3 | BuiltOnWater | — (S6 bit 7) |
| 4 | ClearIncome | — (S6 bit 4, matches) |
| 5 | HasNoFoundation | — (S6 bit 5, matches) |
| 6 | Animation | *(S6 has no such flag)* |
| 7 | OnlyInGame | — (S6 bit 2) |
| 8 | Uses2CC | *(S6 has no such flag)* |
| 9 | NotOnLand | — (S6 bit 8) |
| 10 | DrawWater | *(S6 has no such flag)* |
| 11 | AllowUnderBridge | *(S6 has no such flag)* |
| 12 | AnimRandomBits | *(S6 has no such flag)* |
| 13 | ScaleByWater | — (S6 bit 6, matches only by coincidence) |

Only bits 4, 5, and 13 happen to land in the same place in both enums; the
rest disagree. S6's numbering is internally consistent for S6's own logic
(`canBuildObject` never touches raw GRF bytes) — the trap is exclusively for
future code that takes a NewGRF's raw prop-0x10 word and reuses S6's
`ObjectFlag` to read it, which would silently test the wrong bit.

N3's property table therefore defines its own `GrfObjectFlag` enum in
`src/sim/newgrf_objects.ts`, matching upstream's wire bit positions exactly,
and does not import or alias S6's `ObjectFlag`. Reconciling the two (e.g. so
a GRF object can flow through S6's `canBuildObject`) is future wiring, not
this phase — it needs an explicit bit-by-bit translation, not a cast.

## 6. Nearby-tile variables (0x60-0x63) delegate geometry, port the packing

`GetNearbyTile` (`newgrf_commons.cpp:411-425`) decodes the variable's
`parameter` byte into a *signed* nibble pair — `x = param & 0xF`, `y = (param
>> 4) & 0xF`, each rebased by `-16` if `>= 8` — then adds it to the current
tile, swapping x/y first if the tile is a rail station platform running along
the Y axis. Objects are never rail-station tiles, so that swap can never
trigger for this feature; the port's `decodeOffset` implements the nibble
decode only, and is exact regardless.

What the decoded offset resolves *to* — is there an object there, is it this
GRF's, is it the same instance being resolved, what's its animation frame —
is world/registry knowledge this parse-and-resolve module doesn't have (the
same reason N2's dike map took an `isWatered` callback rather than walking
the map itself). `ObjectTileQuery.nearbyTile(dx, dy)` is that callback here;
`objectVariable` owns exactly the bit-packing upstream's `GetObjectIDAtOffset`
/ `GetNearbyObjectTileInformation` do (:170-205), the caller owns the tile
grid.

`GetNearbyTileInformation` itself (`newgrf_commons.cpp:434-449`, the
`0czzbbss` word) is explicitly shared machinery — the same comment upstream
attaches to it lists station var 0x67, house var 0x62, and industry-tile var
0x60 as its other callers. This port does not duplicate its packing logic
into `newgrf_objects.ts`; `NearbyTile.tileInfo` is that already-packed word,
supplied by the caller. The day a second feature needs it, the packer belongs
in a shared module, not copied a second time.

## 7. Deferred

**Animation execution (`AnimationBase`, `newgrf_animation_base.h`).** Its
`AnimateTile`/`ChangeAnimationFrame` both key off `GetAnimationFrame(tile)` /
`SetAnimationFrame(tile, frame)` — a per-tile animation-frame counter stored
on the tile itself (`TileAnimationFrameAnimationHelper<Object>`, one byte per
animated tile, ticked by the periodic tile loop). `src/sim` has no such
counter anywhere yet — no feature that has landed so far animates a tile.
Building it for objects alone would mean guessing its shape for every future
feature that needs the same counter (houses, airports, industry tiles all
share this exact helper upstream). So N3 ports only what feeds the *variable*
surface: properties 0x11-0x13 (frames/status/speed/triggers) parse into the
spec, and variables 0x43/0x63 (animation frame, direct and at a nearby tile)
are modeled in `objectVariable` — but they read whatever `animationFrame`
value the caller's `ObjectTileQuery` supplies, and nothing in `src/sim`
currently supplies a real one. The trigger/advance machinery
(`AnimateTile`, `ChangeAnimationFrame`, `TriggerObjectAnimation`,
`TriggerObjectTileAnimation`) is not ported at all.

**Badges (prop 0x19 / var 0x7A).** `ReadBadgeList` resolves against a GRF's
own `badge_list` table, populated by a separate Action 0 feature (`GSF_
BADGES`) this repo hasn't ported. `readObjectProp` reads and discards the
list (count-prefixed, so the stream stays aligned); var 0x7A is simply
unhandled (falls through `objectVariable`'s default, same as any variable
this module doesn't recognise).

**The class/id registry merge.** `ObjectOverrideManager` (assigning GRF-local
ids into the same global `ObjectType` space S6's five built-ins occupy,
`NEW_OBJECT_OFFSET = 5`) and `ObjectSpec::BindToClasses` beyond the simple
grouping `ObjectClassRegistry.byClass()` does (§8) are both later wiring.
Var 0x64's `resolveObjectType` (the override manager's `GetID`) is likewise a
caller-supplied delegate here, not implemented — see its own doc comment in
`newgrf_objects.ts`.

**Class/object name strings (props 0x09/0x0A).** Stored as the raw GRF string
id (`GRFStringID`); resolving them into display text needs the Action 4
string-mapping table, out of scope for a parse+resolve phase.

## 8. What N3 implements

- `src/sim/newgrf_objects.ts`: the property table (`readObjectProp`,
  `ignoreObjectProperty`, `scanObjectSpecs`), the id-keyed `ObjectClassRegistry`
  (with `byClass()` grouping, mirroring `ObjectSpec::BindToClasses`), the
  `GrfObjectFlag`/`ObjectAnimationTrigger`/`ObjectCallbackMask`/
  `AnimationStatus` enums (upstream's exact wire values, §5), and the full
  variable scope (`objectVariable`, `decodeOffset`, `objectRandomBits`) over a
  caller-supplied `ObjectTileQuery`.
- Nothing here executes a callback, animates a tile, or merges GRF ids into
  S6's object space — this is the parse+resolve layer N2 established, applied
  to feature 0x0F.

## 9. Determinism

Presentation/parse only, same as N2 (§8 there): `scanObjectSpecs` and
`objectVariable` are pure functions of their inputs, nothing here writes a
tile or an object, and `ObjectTileQuery` is a read-only view the (not yet
written) render/glue layer would populate. `src/sim` gains a parser and a
resolver, not behaviour; the hash is untouched.
