# Spec 73 — Vehicle callbacks and sprite stacking (D9)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/newgrf_callbacks.h:22-296` — `CallbackID`
- `src/newgrf_callbacks.h:439` — `CALLBACK_FAILED`
- `src/newgrf_engine.cpp:1105-1122` — `GetCustomEngineSprite`'s stack loop
- `src/newgrf_engine.cpp:1198-1220` — `GetVehicleCallback` / `…Parent`
- `src/newgrf_spritegroup.h:201-212` — `CallbackResultSpriteGroup`
- `src/vehicle.cpp:2074-2098` — `GetEngineColourMap`
- `src/engine_type.h:178-191` — `EngineMiscFlag::SpriteStack`

Two of D1's deferrals: *"sprite stacking (register 0x100 bit 31 and the 8-slot
`VehicleSpriteSeq`); recolour palettes from register 0x100's low word; […] the
vehicle callback surface, `CBID_VEHICLE_COLOUR_MAPPING` included."*

They are one port because they share a mechanism: a resolved sprite group either
*is* a sprite group or *is* a callback result, and register 0x100 is how the
resolver hands extra information back either way.

---

## 1. A callback is a resolve with a question (engine.cpp:1198-1206)

```
GetVehicleCallback(callback, param1, param2, engine, v):
  object = VehicleResolverObject(engine, v, WO_UNCACHED, false, callback, param1, param2)
  return object.ResolveCallback(regs100)
```

The *same* Action 2/3 chain D1 walks, with a callback id and two parameters
attached. What changes is how the result is read: a chain that ends in a
`CallbackResultSpriteGroup` yields a **value**, and one that ends in a real
sprite group means the callback did not answer — which is `CALLBACK_FAILED`.

```
CALLBACK_FAILED = 0xFFFF                       (newgrf_callbacks.h:439)
```

D1's VarAction2 already produces the calculated-result branch (spec 12: a
`calculatedResult` group yields `value & 0x7FFF`), and D1's resolver *discards*
it because a callback value is not a sprite. D9 keeps it.

`0xFFFF` as the failure value matters: it is not a valid 15-bit callback result,
so a caller can always tell "the GRF declined" from "the GRF said 0".

## 2. The callbacks we bind

| id | name | width | what it decides |
|----|------|-------|-----------------|
| 0x00 | `CBID_NO_CALLBACK` | — | not a callback; the plain sprite resolve |
| 0x11 | `VEHICLE_LENGTH` | 8 | eighths *shorter* than 8/8 |
| 0x12 | `VEHICLE_LOAD_AMOUNT` | 8 | cargo loaded per gradual-loading step |
| 0x15 | `VEHICLE_REFIT_CAPACITY` | 15 | capacity after a refit |
| 0x16 | `VEHICLE_ARTIC_ENGINE` | 8 | next articulated part, or none |
| 0x1D | `TRAIN_ALLOW_WAGON_ATTACH` | 15 | may this wagon join this train |
| 0x2D | `VEHICLE_COLOUR_MAPPING` | 15 | recolour map instead of the livery |
| 0x32 | `VEHICLE_32DAY_CALLBACK` | 2 | periodic hook, every 32 days |
| 0x36 | `VEHICLE_MODIFY_PROPERTY` | 8/15 | an Action 0 property, at runtime |

The width matters because an 8-bit callback returning `0xFF` and a 15-bit one
returning `0xFF` mean different things — and because `CALLBACK_FAILED` (0xFFFF)
can never collide with either.

`CBID_VEHICLE_LENGTH` is *shortening*: the result is how many eighths shorter
than a full 8/8 the vehicle is, so 0 means full length. Reading it as the length
itself makes every NewGRF train collapse to nothing.

## 3. Colour mapping (`GetEngineColourMap`, vehicle.cpp:2074-2098)

```
if callback_mask has ColourRemap:
  cb = GetVehicleCallback(CBID_VEHICLE_COLOUR_MAPPING, 0, 0, engine, v)
  if cb != CALLBACK_FAILED:
    map = GB(cb, 0, 14)
    if !HasBit(cb, 14): return map        # use it as-is
    # bit 14 set: fall through, and apply company colours to `map`
```

Two bits of structure in one 16-bit result:

- **bits 0-13** are the recolour sprite id;
- **bit 14** means "and *also* apply the company livery on top", so a GRF can
  either replace the livery entirely or tint over it.

Upstream notes `PAL_NONE == 0`, so returning `0x4000` (bit 14 alone) coincides
with "no palette" — which is why the bit-14 branch falls through to the livery
rather than returning `map`.

The result is cached on the vehicle (`v->colourmap`), because the callback is
resolved per draw otherwise. Our renderer resolves per rebuild rather than per
frame, so the cache is not load-bearing here and we do not carry it.

## 4. Sprite stacking (engine.cpp:1105-1122)

```
max_stack = misc_flags has SpriteStack ? 8 : 1
for stack in 0..max_stack:
  callback_param1 = image_type | (stack << 8)
  group = Resolve<ResultSpriteGroup>()
  reg100 = sprite_stack ? GetRegister(0x100) : 0
  if group and group.num_sprites != 0:
    seq[count].sprite = group.sprite + (direction % group.num_sprites)
    seq[count].pal    = GB(reg100, 0, 16)      # 0 = default recolouring
    count++
  if !HasBit(reg100, 31): break
```

Three things:

**The stack index rides in `callback_param1`'s high byte**, so each layer is a
*separate resolve* of the same chain with a different parameter — the GRF
branches on it via variable 0x10. That is why stacking needs no new byte format:
it reuses the resolver eight times.

**Register 0x100's low word is the layer's palette**, and zero means "default
recolouring" rather than "palette 0". So a stacked layer can be tinted
independently — the mechanism the colour-mapping callback also feeds.

**Bit 31 of the same register continues the stack.** A GRF that wants three
layers sets bit 31 on layers 0 and 1 and clears it on layer 2. Reading the loop
as "always 8 layers" draws seven empty sprites; reading it as "1 layer" ignores
the feature. And when `SpriteStack` is *not* set, `reg100` is forced to 0, so
the loop breaks after one layer regardless of what the registers hold.

`EngineMiscFlag::SpriteStack` is **bit 7** of the misc flags (engine_type.h:191).

## 5. Our binding

`resolveVehicleCallback(data, v, callback, param1, param2)` in
`newgrf_vehicle_sprites.ts` walks the same chain `resolveVehicleSprite` does but
returns `{ value } | { failed: true }`. The VarAction2 layer already reports the
calculated branch; D9 stops discarding it.

`resolveVehicleSpriteStack(data, v)` returns up to 8 `{ spriteIndex, pal }`
layers, driven by the registers the resolve wrote. Our VarAction2 VM already has
a temporary-register array (spec 12), which is where 0x100 lives — so the stack
loop reads the same array the group wrote, exactly as upstream's resolver object
does.

`engineColourMap(data, v)` implements §3 and returns
`{ recolour, applyLivery }` or null.

**Determinism:** all three are pure functions of the GRF and the vehicle state.
No RNG, no clock. And they are presentation-only — a callback result never
re-enters the sim, so no gating is needed.

## 6. Deferred (documented)

- **Callbacks that change *simulation* state** — `VEHICLE_LENGTH`,
  `REFIT_CAPACITY`, `ARTIC_ENGINE`, `ALLOW_WAGON_ATTACH`, `MODIFY_PROPERTY`. We
  resolve and expose them; *acting* on them changes consist geometry, capacity
  and buy rules, each of which is a sim change with its own determinism gate.
- **`callback_mask`** (Action 0 property 0x17): upstream only calls a callback
  the GRF declared. We attempt the resolve and treat a non-callback result as
  failure, which reaches the same answer more slowly and never a wrong one.
- **`CBID_VEHICLE_32DAY_CALLBACK`**, which needs a periodic sim hook.
- **Registers 0x101+**, the multi-value callback results (`regs100` span).
