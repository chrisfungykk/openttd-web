# 94 — Per-tile animation counter, triggers, and register wiring (Q2)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

Two gaps that N3, N4, N5, N6 and N7 all named, and that spec 76 §6 named
again. Every ported feature's variable scope answers "what is the animation
frame at this tile?" by asking its caller (`q.animationFrame`,
`st.animationFrame`), and **no caller anywhere in the tree has a value to
give**. Separately, `grf_stations.ts` runs the register pass over a
zero-filled array, so `TLF_DODRAW` always reads "do not draw".

This spec closes both: a real per-tile frame counter with upstream's advance
rules and trigger dispatch, and the Action 2/3 chain that supplies the register
values the layout walk already knows how to consume.

---

## §1 — Where the frame lives

`GetAnimationFrame`/`SetAnimationFrame` (tile_map.h:250-266):

```cpp
inline uint8_t GetAnimationFrame(Tile t)
{
    assert(IsTileType(t, MP_HOUSE) || IsTileType(t, MP_OBJECT) ||
           IsTileType(t, MP_INDUSTRY) || IsTileType(t, MP_STATION));
    return t.m7();
}
inline void SetAnimationFrame(Tile t, uint8_t frame) { ...; t.m7() = frame; }
```

**One shared `m7` byte across all four features**, not a per-feature bit split.
Our `GameMap` already carries `m7` as a full `Uint8Array` (map.ts:76), so the
storage exists and is unused for these tile types.

The *membership* of the animated set is separate, in `m6` bits 0-1
(animated_tile_map.h:19-42):

```cpp
enum class AnimatedTileState : uint8_t { None = 0, Deleted = 1, Animated = 3 };
inline AnimatedTileState GetAnimatedTileState(Tile t) { return static_cast<AnimatedTileState>(GB(t.m6(), 0, 2)); }
inline void SetAnimatedTileState(Tile t, AnimatedTileState state) { SB(t.m6(), 0, 2, to_underlying(state)); }
```

Three states, not two. `Deleted` exists because removal is lazy — see §4.

**Our `m6` is already spoken for on station tiles**: `makeAirportTile` and
friends write `m6 = STATION_TYPE_* << 3` (watervehicles.ts:55-63), i.e. bits
3-6. Bits 0-1 are free, so upstream's layout fits ours unchanged.

---

## §2 — `AnimationInfo` and the status enum

newgrf_animation_type.h:13-33:

```cpp
enum class AnimationStatus : uint8_t {
    NonLooping  = 0x00,
    Looping     = 0x01,
    NoAnimation = 0xFF,
};

template <class AnimationTriggers>
struct AnimationInfo {
    uint8_t frames = 0;
    AnimationStatus status = AnimationStatus::NoAnimation;
    uint8_t speed = 2;          // time between frames = 2^speed ticks
    AnimationTriggers triggers;
};
```

`NoAnimation` being `0xFF` rather than a third small value matters in §3: the
"loop back to 0" branch tests `status == Looping` specifically, so a spec that
never set a status falls through to the delete branch and leaves the animated
set on its own.

`speed` defaults to **2**, i.e. one frame every 4 ticks — not every tick.

---

## §3 — `AnimateTile` (newgrf_animation_base.h:52-117)

The per-tick advance, in upstream's order:

**1. The speed gate (line 70).**

```cpp
if (TimerGameTick::counter % (1ULL << animation_speed) != 0) return;
```

A power-of-two tick divisor. `animation_speed` may itself come from a callback
(`cb_animation_speed`), clamped:

```cpp
Clamp(callback & 0xFF, 0, 16)          // line 62
```

So the divisor is at most `1 << 16`.

**2. The next-frame callback (lines 78-100),** when the spec asks for one:

```cpp
uint16_t callback = GetCallback(cb_animation_next_frame, random_animation ? Random() : 0, 0, ...);
if (callback != CALLBACK_FAILED) {
    frame_set_by_callback = true;
    switch (callback & 0xFF) {
        case 0xFF: DeleteAnimatedTile(tile); break;    // stop animating
        case 0xFE: frame_set_by_callback = false; break; // keep counting normally
        default:   frame = callback & 0xFF; break;     // jump to this frame
    }
    if (GB(callback, 8, 7) != 0) PlayTileSound(...);   // bits 8-14 are a sound id
}
```

Three special returns, and `0xFE` is the subtle one: it means "I have nothing
to say, use the counter" — *not* "frame 0xFE". `random_animation` decides
whether the callback gets a random value in param1.

**3. The counter fallback (lines 103-113),** when the callback did not set the
frame:

```cpp
if (frame < num_frames)                       frame++;
else if (frame == num_frames && status == Looping) frame = 0;
else                                          DeleteAnimatedTile(tile);
```

Note `frame < num_frames`, so a spec with `frames = 4` runs frames 0,1,2,3,4 —
**five** frames — before the loop/stop decision. That is upstream's, and a
`<=` here would be an off-by-one nobody would notice for years.

**4. Store and redraw (lines 115-116).** The frame is written back and the tile
marked dirty only if it changed.

`ChangeAnimationFrame` (:131-149) is the trigger-side counterpart — one
callback call whose low byte is interpreted slightly differently:

```
0xFD  do nothing
0xFE  AddAnimatedTile(tile, false)
0xFF  DeleteAnimatedTile(tile)
else  SetAnimationFrame(tile, callback); AddAnimatedTile(tile, changed)
```

The same `GB(callback, 8, 7)` sound bits apply.

---

## §4 — The animated-tile set (animated_tile.cpp:20-101)

```cpp
std::vector<TileIndex> _animated_tiles;
```

`AddAnimatedTile(tile, mark_dirty = true)` (:56-70) — no-op if the tile is
already `Animated`; pushes to the vector **only** when the prior state was
`None`; always sets the state to `Animated`.

`DeleteAnimatedTile(tile, immediate = false)` (:27-49) — **lazy by default**:
it sets the state to `Deleted` and leaves the entry in the vector, to be
swept on the next pass. `immediate` does a swap-with-back removal now.

`AnimateAnimatedTiles` (:75-101) — iterate the vector; entries whose state is
no longer `Animated` are swap-removed as they are met; the rest are animated.

The laziness is not an optimisation detail we can drop: a tile deleted *during*
iteration must not shuffle the vector under the iterator. Our port keeps the
same three states and the same sweep-on-iterate.

**Iteration order is the vector's**, and swap-removal reorders it. That is
deterministic (the same sequence of adds and deletes gives the same order), so
it is replay-safe — but it is order-*dependent*, which is why the animated set
is part of the save and the hash under the opt-in flag.

---

## §5 — Triggers, per feature

**Houses** have no trigger enum. They dispatch through discrete named
functions (newgrf_house.cpp):

```cpp
void AnimateNewHouseTile(TileIndex tile)                        // :571-577, per-tick
void TriggerHouseAnimation_ConstructionStageChanged(...)        // :579-586
void TriggerHouseAnimation_TileLoop(...)                        // :612-622
```

`_ConstructionStageChanged` fires only if
`HouseCallbackMask::AnimationTriggerConstructionStageChanged` is set;
`_TileLoop` additionally requires the `SynchronisedCallback1B` flag to match
its `sync` argument. `AnimateNewHouseTile` passes
`hs->extra_flags.Test(HouseExtraFlag::Callback1ARandomBits)` as
`random_animation`.

**Industry tiles** (industry_type.h:33-39):

```cpp
enum IndustryAnimationTrigger { ConstructionStageChanged, TileLoop, IndustryTick, CargoReceived, CargoDistributed };
```

with one real implementation and three wrappers
(newgrf_industrytiles.cpp:279-315):

```cpp
if (!itspec->animation.triggers.Test(iat)) return false;
ChangeAnimationFrame(CBID_INDTILE_ANIMATION_TRIGGER, ...);
```

**Stations** (station_type.h:88-97):

```cpp
enum class StationAnimationTrigger { Built, NewCargo, CargoTaken, VehicleArrives,
                                     VehicleDeparts, VehicleLoads, AcceptanceTick,
                                     TileLoop, PathReservation };
```

`TriggerStationAnimation` (newgrf_station.cpp:903-940) is the one with real
structure:

```cpp
if (!st->cached_anim_triggers.Test(trigger)) return;      // :923 station-level early-out
... tas[] table decides TA_TILE / TA_WHOLE / TA_PLATFORM coverage ...
if (!ss->animation.triggers.Test(trigger)) continue;      // :931 per-tile check
ChangeAnimationFrame(CBID_STATION_ANIMATION_TRIGGER, ...);
```

Two levels of gate — a cached station-wide mask so a station with no animated
spec costs one bit test, then the per-tile spec check — and a coverage table
saying whether a trigger hits one tile, the whole station, or the platform.

`TriggerStationRandomisation` (:949-) is a **different mechanism** on
`cached_cargo_triggers`, feeding random bits rather than animation frames. Q2
implements it alongside because N7 named them together and they share the
dispatch site, but they are not the same path.

---

## §6 — Register wiring

`grf_stations.ts:159-176` currently does:

```ts
const registers: number[] = new Array<number>(0x110).fill(0);
const prepared = prepareLayout(layout);
for (let var10 = 0; var10 < 8; var10++) { ... processRegisters(prepared, registers, var10, 0); }
```

with a comment saying, honestly, that the values are zero because the Action
2/3 chain that writes them was D12's deferral. That chain now exists:
`resolveStationRelocation` (newgrf_station_vars.ts:541-563) ports
`GetCustomStationRelocation` (newgrf_station.cpp:622-635) and returns
`{ offset, registers }` — a real `TemporaryStorageArray` after the walk.

What is missing is only the plumbing: `GrfStationSprites` never parses Action
1/2/3 for the station feature, so it has no `GroupRegistry` and no root group
id to resolve from. Q2 adds that scan (the same shape
`newgrf_vehicle_sprites.ts:87-125` uses for vehicles) and passes the resolved
registers into `applyRegisters` instead of the zero array.

Upstream is explicit that the register pass runs **whatever** the resolve
returned (newgrf_station.cpp:627-631: "ProcessRegisters must be called no
matter the type of the sprite resolve result"), because register side effects
happen during the walk rather than coming from its answer. Our
`resolveStationRelocation` already honours that by always returning an array.

---

## §7 — Determinism

The animated-tile set mutates game state on a tick cadence, so it is
**opt-in-flagged** exactly as breakdowns, disasters and climate rosters are:
`enableTileAnimation()` sets the flag, the tick pass is a no-op without it, and
the set joins the save and the hash only when on. A replay corpus recorded
before Q2 draws no extra RNG and hashes identically.

The one place randomness enters is `random_animation ? Random() : 0` in the
next-frame callback (§3 step 2). That draw goes through `SimRandom` like every
other, and only happens for a spec that asked for it — so an unflagged or
non-random map never touches the stream.

---

## §8 — What stays out

- **Callback execution itself.** `GetCallback(cb_animation_next_frame, ...)`
  needs the per-feature callback resolution chain; Q2 ports the *interpretation*
  of the return value and the counter fallback, and takes the callback result
  from an injected resolver so the semantics are testable now and the chain can
  be plugged in per feature in Q3.
- **Marking tiles dirty for redraw.** We have no tile-dirty system; the render
  layer rebuilds from state. `MarkTileDirtyByTile` is therefore a no-op, and
  the "did the frame change" bookkeeping is kept anyway because it is what
  decides whether `AddAnimatedTile`'s `mark_dirty` argument matters.
- **Sound.** `GB(callback, 8, 7)` is decoded and surfaced as a sound id on the
  result, but playing it is Q5's audio work.
