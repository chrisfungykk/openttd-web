# Spec 76 — Station variables and Action 2/3 resolution (D12)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/newgrf_station.cpp:120-155` — `GetPlatformInfo`
- `src/newgrf_station.cpp:158-195` — `FindRailStationEnd`, `GetPlatformInfoHelper`
- `src/newgrf_station.cpp:271-400` — `StationScopeResolver::GetVariable`
- `src/newgrf_station.cpp:505-545` — `StationResolverObject::ResolveReal`
- `src/newgrf_station.cpp:573-605` — the resolver's constructor (cargo pick)
- `src/newgrf_station.cpp:612-640` — `GetCustomStationRelocation` (both forms)
- `src/station_map.h:503` — `GetRailStationAxis`

D8 and D11 both ended on the same deferral: *"station Action 2/3 resolution — a
station's layout can be **selected** by a VarAction2 chain on station variables.
That needs station variables, which is its own port."* This is that port, and it
is what makes D11's registers evaluable and D8's layout choice dynamic.

Concretely, without it a station GRF draws one fixed layout per tile position.
With it, the same GRF draws a different platform when cargo is waiting, a
different end tile from a middle tile, and a shelter that appears only on the
platform the GRF chose.

---

## 1. `GetPlatformInfo` — the packed position (newgrf_station.cpp:120-155)

The variable a station layout branches on most, and it is one bit-stuffed dword:

```
if axis == X: swap(platforms, length); swap(x, y)

if centred:
  x -= platforms / 2;  y -= length / 2
  clamp both to [-8, 7]
  bits 0-3   = y & 0xF
  bits 4-7   = x & 0xF
else:
  bits 0-3   = min(15, y)                     # from the near end
  bits 4-7   = min(15, length - y - 1)        # from the far end
  bits 8-11  = min(15, x)
  bits 12-15 = min(15, platforms - x - 1)
bits 16-19 = min(15, length)
bits 20-23 = min(15, platforms)
bits 24-31 = tile (the station gfx byte)
```

Three things fall out that a reimplementation gets wrong by default:

**The X-axis swap comes first**, so `length` and `platforms` in the *result* are
always along the station's own axis, not the map's. Skip it and every X-axis
station reports its dimensions transposed.

**Both distances are reported.** Bits 0-3 count from one end and bits 4-7 from
the other, which is exactly how a GRF draws a different sprite on the first and
last tile of a platform without knowing the length: it tests one nibble for zero.

**Everything saturates at 15**, so a 20-tile platform reports 15. A GRF checking
"am I at the far end" therefore uses the *far* nibble, which is 0 there
regardless of length.

## 2. The variables

| var | meaning | our binding |
|-----|---------|-------------|
| 0x40 | platform info, this tile | `GetPlatformInfo` over the whole station |
| 0x41 | platform info, same *type* | same, restricted to the spec's own tiles |
| 0x42 | terrain type + railtype | terrain low byte, railtype high |
| 0x43 | station owner | company info |
| 0x44 | PBS status | `HasStationReservation ? 7 : 4` |
| 0x45 | rail continuation | which neighbours have connecting track |
| 0x46 | platform info, same *axis* | as 0x40 with the axis check |
| 0x47 | platform info, type + axis | both checks |
| 0x49 | platform info, **centred** | the `centred` branch above |
| 0x4A | animation frame | 0 (no station animation here) |
| 0x66-0x6B | nearby-tile queries | deferred (§5) |
| 0x82 | fixed 50 | literal |
| 0xFA | build date | days since the original base year, clamped |

**Purchase-list defaults matter.** With no station (`st == nullptr`) upstream
returns `0x2110000` for every platform variable (:277-281) — that is 1 platform,
1 tile long, position 0, gfx 2 — rather than reporting unavailable. A GRF drawing
its buy-menu preview reads exactly that, so returning "unavailable" there makes
the preview take its error branch.

`FindRailStationEnd` (:158-179) is what makes 0x41/0x46/0x47 differ from 0x40: it
walks outward until the station id, the *spec index* or the *axis* changes,
depending on which variable asked. So a station built from two different GRF
types reports its own run, not the whole platform.

## 3. Which sprite group: `ResolveReal` (:505-545)

```
cargo = 0
switch cargo_type:
  INVALID / SG_DEFAULT_NA / SG_PURCHASE: cargo = 0
  SG_DEFAULT:  cargo = sum of every goods entry's TotalCount()
  default:     cargo = goods[cargo_type].TotalCount()

if flags has DivByStationSize: cargo /= (w + h)
cargo = min(0xFFF, cargo)

if cargo > cargo_threshold:
  set = ((cargo - threshold) * loading.size()) / (4096 - threshold)
  return loading[set]
else:
  set = (cargo * loaded.size()) / (threshold + 1)
  return loaded[set]
```

The **threshold splits the two lists**: below it the station animates through
`loaded` (an empty-to-busy ramp), above it through `loading` (busy-to-overflowing).
That is a different meaning from the vehicle case (spec 65 §3), where `loading`
means "at a stop" — here both are cargo ramps, and the threshold is the GRF's
own dial.

`4096 - threshold` as the divisor is why `cargo` is clamped to `0xFFF` first: the
clamp guarantees the numerator cannot exceed the denominator, so `set` stays in
range without a second clamp.

## 4. Which cargo: the constructor (:573-605)

```
if no station:               ctype = SG_PURCHASE
else: for each (cargo, group) in spritegroups, in order:
        if cargo < NUM_CARGO and goods[cargo].TotalCount() > 0: ctype = cargo; break
      else                   ctype = SG_DEFAULT_NA
root = GetSpriteGroup(ctype)
if root == null: ctype = SG_DEFAULT; root = GetSpriteGroup(SG_DEFAULT)
```

**The first cargo with anything waiting wins**, in the GRF's own mapping order —
not the largest, and not the station's own order. So a GRF that maps coal before
passengers shows its coal art whenever any coal is present.

The fallback to `SG_DEFAULT` after trying the picked cargo is what lets a GRF map
only a few cargoes and supply one default group for the rest.

## 5. Our binding

`stationVariable(state, variable, parameter)` in `src/sim/newgrf_station_vars.ts`
implements §1-§2, pure, over a `StationVarState` the render layer fills from the
station manager. `resolveStationReal(loaded, loading, state, spec)` is §3, and
`pickStationCargo(...)` is §4.

`GrfStationSprites.pieces` then resolves through the chain rather than reading
`renderdata[index]` directly, and — the point of D11 — runs
`prepareLayout`/`processRegisters` with the resolved registers, so `TLF_DODRAW`
and the sprite/palette offsets finally do something.

**Determinism:** every variable is a pure function of map and station state; no
RNG (random triggers are deferred), no clock beyond the build date which is
already sim state. Station art is presentation, so nothing enters the hash.

## 6. Deferred (documented)

- **Nearby-tile variables 0x66-0x6B**, which need `GetNearbyTile`'s parameter
  decoding and a spec-index-per-tile map we do not keep.
- **Rail continuation (0x45)** returns 0: it needs the eight-neighbour track
  scan, and no default station GRF branches on it.
- **Animation** (0x4A, and the animation triggers), which needs a per-tile frame
  counter.
- **Random triggers**, so a randomized group resolves on bits that never change.
- **`DivByStationSize`** and `cargo_threshold` come from Action 0 properties we
  do not yet read; the threshold defaults to upstream's own default.
