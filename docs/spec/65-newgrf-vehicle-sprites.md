# Spec 65 — NewGRF vehicle sprites (Action 1 sets in-world)

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/newgrf/newgrf_internal.h:88-155` — `GrfProcessingState::AddSpriteSets`,
  `IsValidSpriteSet`, `GetSprite`, `GetNumEnts`
- `src/newgrf/newgrf_act1.cpp:19-62` — `NewSpriteSet` (id counter)
- `src/newgrf/newgrf_act2.cpp:296-336` — `GetGroupFromGroupID`,
  `CreateGroupFromGroupID`
- `src/newgrf_spritegroup.cpp:274-281` — `RealSpriteGroup::Resolve`
- `src/newgrf_engine.cpp:1012-1035` — `VehicleResolverObject::ResolveReal`
- `src/newgrf_engine.cpp:1105-1128` — `GetCustomEngineSprite`,
  `GetCustomVehicleSprite`
- `src/newgrf_engine.cpp:415-470` — `VehicleGetVariable` (0x40-0x49)
- `src/train_cmd.cpp:494-512` — `Train::GetImage` (custom → default fallback)
- `src/vehicle_base.h:102-125` — `VehicleSpriteSeq`

P2 (spec 62) gave us Action 1 *counting* — a sprite set consumes sprite ids so
the Action 5 override table stays aligned — but the sets themselves went
nowhere. This spec closes that: an Action 1 set becomes an addressable range of
the GRF's own real sprites, Action 2/3 select one, and the retro renderer draws
it instead of the base-set vehicle sprite.

## 1. Sprite sets are ranges, not ids

`AddSpriteSets` (internal.h:98-106) is the whole model:

```
for i in 0..numsets:
  spritesets[feature][first_set + i] = {
    sprite:      first_sprite + i * numents,
    num_sprites: numents,
  }
```

`first_sprite` is the GRF's sprite-id counter *at the moment the Action 1 is
read* — i.e. the index of the next real sprite in the file. Our
`scanSpriteBlocks` (spec 62 §4) already tracks exactly that counter as
`realIndex`, so a set's sprites are the GRF-file real-sprite indices
`[sprite, sprite + num_sprites)`.

Two consequences we must honour:

- **Sets are per-feature.** Feature 0x00 (trains) and feature 0x04 (stations)
  each have their own set-id space, and set 0 of one is unrelated to set 0 of
  the other. The registry is therefore keyed `(feature, setId)`.
- **Later Action 1s overwrite.** `spritesets[feature][first_set + i]` is a map
  assignment; a second Action 1 for the same feature and set id replaces the
  first. This matters because GRFs commonly redefine set 0 repeatedly, once per
  engine, with the Action 2/3 pair following immediately.

The upstream state is *cleared per GRF* (`internal.h:84`), so the registry is
per-GRF too, never merged across the list.

## 2. Action 2 `loaded[]`/`loading[]` hold sprite-set ids, not group ids

`CreateGroupFromGroupID` (act2.cpp:317-336) is what a real sprite group's u16
entries go through:

```
if bit15(spriteid): callback result
if not IsValidSpriteSet(feature, spriteid): null
return ResultSpriteGroup(GetSprite(feature, spriteid), GetNumEnts(feature, spriteid))
```

whereas a *deterministic* group's range payloads go through
`GetGroupFromGroupID` (act2.cpp:296-315), which reads `spritegroups[groupid]`.

So the same u16 field means different things depending on the group kind: in a
`RealSpriteGroup` it is an **Action 1 set id**; in a deterministic or randomized
group it is an **Action 2 group id**. Our parser already stores both as raw
numbers (spec 14), which is exactly right — the *resolver* applies the
interpretation. Bit 15 set means a callback result in both cases and is not a
sprite.

`ResultSpriteGroup` carries `(sprite, num_sprites)` — a base id and a count, no
set indirection. That is the resolver's output type here: `SpriteRange`.

## 3. Which set: `ResolveReal` (newgrf_engine.cpp:1012-1035)

```
if v == null:                       # purchase list / no vehicle
  return loading[0] if loading else loaded[0] if loaded else null
order      = v.First().current_order
not_loading = order.unload == NoUnload and order.load == NoLoad
in_motion  = !order.IsType(OT_LOADING) or not_loading
totalsets  = (in_motion ? loaded : loading).size
if totalsets == 0: return null
set = (v.cargo.StoredCount() * totalsets) / max(1, v.cargo_cap)
set = min(set, totalsets - 1)
return (in_motion ? loaded : loading)[set]
```

Integer division throughout. The `loading` list is used only while the vehicle
is actually in the loading state *and* its order does not forbid both loading and
unloading; everything else — moving, stopped in a depot, waiting at a signal —
uses `loaded`. The set index is the **cargo fill fraction** scaled to the number
of sets, so a GRF that supplies 3 loaded sets gets empty/half/full art for free.

`max(1, cargo_cap)` guards the divide; a zero-capacity engine always picks set 0.

## 4. Which sprite within the set: `GetCustomEngineSprite` (engine.cpp:1105)

```
result.Clear()
for stack in 0..max_stack:
  callback_param1 = image_type | (stack << 8)
  group = object.Resolve<ResultSpriteGroup>()
  if group != null and group.num_sprites != 0:
    result.seq[count].sprite = group.sprite + (direction % group.num_sprites)
    result.seq[count].pal    = GB(reg100, 0, 16)
    count++
  if !bit31(reg100): break
```

The sprite is `base + (direction % num_sprites)` — **modulo**, not mask. A set of
8 entries gives all 8 directions; a set of 4 gives directions 4-7 mirroring 0-3
in *index* terms (the GRF is expected to have supplied symmetric art). A set of 1
gives one sprite for every direction.

`max_stack` is 8 when the engine has `EngineMiscFlag::SpriteStack`, else 1.
Sprite stacking (multiple layered sprites per vehicle, driven by register 0x100
bit 31) is **deferred**: we resolve one layer, which is what every non-stacked
GRF needs, and `reg100` is not populated.

## 5. Fallback: `Train::GetImage` (train_cmd.cpp:494-512)

```
if IsCustomVehicleSpriteNum(spritenum):
  if spritenum == CUSTOM_VEHICLE_SPRITENUM_REVERSED: direction = ReverseDir(direction)
  GetCustomVehicleSprite(...)
  if result.IsValid(): return
  spritenum = engine.original_image_index
sprite = GetDefaultTrainSprite(spritenum, direction)
if cargo.StoredCount() >= cargo_cap / 2: sprite += _wagon_full_adder[spritenum]
result.Set(sprite)
```

The custom path is *attempted*, and an invalid (empty) result falls all the way
back to the default sprite — `IsValid()` is `count != 0`. This is the property
that makes a partially-implemented GRF still render: every failure mode in §2-§4
(unknown set, empty group, unavailable variable) yields null and the base-set
sprite is drawn. Our `trainSprite`/`roadVehSprite`/`shipSprite`/`aircraftSprite`
(spec 41) are that default path and stay exactly as they are.

## 6. Vehicle variables (newgrf_engine.cpp:415-470)

The variables a vehicle sprite group can read. We bind the subset our sim has
state for; anything else reports unavailable, which routes the group to its
`errorGroup` (spec 12) rather than producing a wrong sprite.

| Var | Meaning | Our binding |
|-----|---------|-------------|
| 0x40 | Position/consist length | `position \| (consistLength << 8)` (see below) |
| 0x41 | Same-consecutive-id length | same shape, over runs of one engine id |
| 0x42 | Consist cargo information | cargo classes / common type / subtype / user data |
| 0x43 | Company information | owner colour + livery scheme |
| 0x46 | Motion counter | `v.motionCounter` |
| 0x48 | Vehicle type info (engine flags) | engine flags byte |
| 0x49 | Build year | `v.buildYear` |
| 0x4B | Long date of last service | `v.lastServiceDate` |
| 0x4C | Current max speed | `v.maxSpeed` in NewGRF units |
| 0x4D | Position in articulated vehicle | 0 (we have no articulated parts) |
| 0x60 | Count of engine id in consist | counted over the chain |
| 0xC | Number of orders | `v.orders.length` |

`PositionHelper` packs `position_in_consist | (consist_length << 8)`, both
counted in *vehicles*, not tiles. 0x42's four bytes are
`cargo_classes | common_cargo_type << 8 | common_subtype << 16 | user_def_data << 24`,
with the returned value substituting the *bit number* of the common cargo in
bits 8-15 (engine.cpp:462). Our cargo set has no NewGRF translation table, so the
bit number is the cargo id.

Deferred variables report unavailable rather than 0: a group that branches on
0x4A (railtype info) must take its error branch, not the branch for "railtype 0".

## 7. Wagon overrides

Action 3's `idcount` bit 7 (spec 14) marks a wagon override: the listed ids are
*engine* ids, and the mapped group applies to a wagon only when it is hauled by
one of them. `UsesWagonOverride` (engine.cpp:1182) reads a cached pointer set at
consist-assembly time. We resolve it directly instead: when drawing a wagon we
look for a wagon-override map whose id list contains the *lead engine's* id and
whose feature matches, and prefer it over the wagon's own map. Same result, no
cache to invalidate.

## 8. The render binding

`GrfVehicleSprites` (`src/render/grf_vehicles.ts`) owns the per-GRF registries
and answers one question: *for this vehicle, which global sprite id?*

```
resolve(vehicle) -> { grf: index, spriteIndex: number } | null
```

`spriteIndex` is an index among the GRF's own real sprites — the same numbering
`scanSpriteBlocks` produces and `GrfAssets.entryByIndex` consumes, so the
existing P2 decode path serves it unchanged. The retro renderer packs those
sprites into its atlas under a synthetic key `grf:<grfIndex>:<spriteIndex>` and
looks the key up per frame, exactly as it does for base-set ids.

Because the atlas is a closed set built once (spec 41 §V1c), a GRF's vehicle
sprites are packed on `rebuild()` — which `applyGrfSprites` already calls.

## 9. Deferred (documented)

Sprite stacking (register 0x100 bit 31 and the 8-slot `VehicleSpriteSeq`);
recolour palettes from register 0x100 bits 0-15; the cargo translation table, so
Action 3 cargo types match raw ids; `CBID_VEHICLE_COLOUR_MAPPING` and the rest of
the vehicle callback surface; articulated parts (var 0x4D returns 0); random
triggers, so a randomized group's bits never change after resolution; and
features other than the four vehicle ones (stations, houses and industries have
their own layout formats rather than plain sprite sets).
