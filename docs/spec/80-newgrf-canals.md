# 80 — NewGRF canals, feature 0x05 (N2)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/newgrf.h:24-42` — `CanalFeature` (the nine water features) and
  `CanalProperties`.
- `src/newgrf/newgrf_act0_canals.cpp:25-53` — `CanalChangeInfo`: properties
  0x08 and 0x09.
- `src/newgrf_canal.cpp:55-106` — `CanalScopeResolver`: variables 0x80-0x83.
- `src/newgrf_canal.cpp:126-178` — the resolver, `GetCanalSprite` and
  `GetCanalSpriteOffset`.
- `src/newgrf_canal.h:18-28` — `CFF_HAS_FLAT_SPRITE` and `WaterFeature`.
- `src/water_cmd.cpp:802-814` — `DrawCanalWater`, the flat-sprite consumer.
- `src/newgrf.cpp:842-850` — `FinaliseCanals`.

## 0. Why canals first

The Action 0/1/2/3 machinery is general after D7-D12; each *feature* still
needs its property table and variable scope. Canals are the smallest such
feature — two properties, four variables, one callback — which makes them the
place to establish the per-feature template that N3-N6 follow, at a size where
the template is the point rather than the content.

## 1. Nine "canal features", not nine canal types

`CanalFeature` (`newgrf.h:25-36`) is a list of *drawing roles*, not of buildable
things:

| id | feature | what it draws |
|---|---|---|
| 0 | `CF_WATERSLOPE` | canal ground, sloped and flat |
| 1 | `CF_LOCKS` | lock structures |
| 2 | `CF_DIKES` | the canal edging |
| 3 | `CF_ICON` | the toolbar icon |
| 4 | `CF_DOCKS` | dock structures |
| 5 | `CF_RIVER_SLOPE` | river ground |
| 6 | `CF_RIVER_EDGE` | river edging |
| 7 | `CF_RIVER_GUI` | the river toolbar icon |
| 8 | `CF_BUOY` | buoys |

So a GRF that only wants prettier rivers touches 5 and 6 and leaves canals
alone. Each gets its own sprite group, which is why the table is indexed by
feature rather than being one group with a sub-selector.

## 2. Two properties

`CanalChangeInfo` (`newgrf_act0_canals.cpp:37-49`) handles exactly two:

- **0x08 — callback mask.** One byte. Bit 0 is `SpriteOffset`; the rest are
  unused at 15.3.
- **0x09 — flags.** One byte. Bit 0 is `CFF_HAS_FLAT_SPRITE`
  (`newgrf_canal.h:19`), which says the GRF's water-slope set *begins with a
  flat-water sprite*.

Anything else is `CIR_UNKNOWN` — the GRF is not rejected, the property is
skipped. That is the pattern for every feature: an unknown property is a
forward-compatibility case, not an error.

**The id range check is `last > CF_END`, and the loop is `id < last`**
(`:29`, `:34`). Both bounds read oddly and both are upstream's: the check
admits `last == CF_END` and the loop then stops one short of it, so a GRF
declaring "features 0 through 9" writes 0-8 and is accepted. Tightening the
check to `>=` would reject a GRF upstream loads.

## 3. Four variables

`CanalScopeResolver::GetVariable` (`newgrf_canal.cpp:61-106`):

- **0x80 — tile height.** With one correction: on the *upper* half of a lock the
  height is reported one lower (`:66-69`), so both halves of a lock report the
  same value and a GRF drawing a lock does not see a step through the middle of
  its own structure.
- **0x81 — terrain type.** The climate/snow-line classification.
- **0x82 — the dike map**: eight connectivity bits, and the one part of this
  port with real geometry in it (§4).
- **0x83 — random bits**, but only on a water tile; a station tile (a dock,
  which is a station) returns 0 (`:99`). `GetRandomBits` has the same guard
  (`:58`).

An unhandled variable sets `available = false` and returns `UINT_MAX`, which is
the VM's "this GRF asked for something I do not have" path, not a crash.

## 4. The dike map is inverted, and its bit order is not the compass

Variable 0x82 (`:85-96`) is the awkward one:

```cpp
(!IsWateredTile(TileAddXY(tile, -1,  0), DIR_SW) << 0)  // NE
```

Two things to get right:

**The sense is inverted.** The bit is set when the neighbour is *not* watered —
it is a "needs a dike here" map, not a "water is here" map. Reading it the
natural way draws canal edging on precisely the tiles that should have none.

**The bit order is 4 edges then 4 corners**, and the upstream comment gives the
layout as a diagram rather than a compass order:

| bit | offset | direction |
|---|---|---|
| 0 | (-1, 0) | NE |
| 1 | (0, +1) | SE |
| 2 | (+1, 0) | SW |
| 3 | (0, -1) | NW |
| 4 | (-1, +1) | E |
| 5 | (+1, +1) | S |
| 6 | (+1, -1) | W |
| 7 | (-1, -1) | N |

Each check passes the direction *from the neighbour back toward this tile*, so
the NE neighbour is asked about its SW side. `IsWateredTile(tile, dir)` is
"would this tile look watered when seen from `dir`" — a coast tile is watered
from its water side and not from its land side, which is what makes a shoreline
get edging on one side only.

## 5. The sprite offset callback

`GetCanalSpriteOffset` (`:171-178`) is the only callback: with
`CanalCallbackMask::SpriteOffset` set, `CBID_CANALS_SPRITE_OFFSET` (0x147) is
called with the current offset in param1, and the result is **added** to it.
A `CALLBACK_FAILED` leaves the offset alone. So a GRF can shuffle within its own
sprite set without the game knowing the set's layout.

## 6. `CFF_HAS_FLAT_SPRITE` and where the base sprite comes from

`GetCanalSprite` (`:139-146`) resolves the group and returns
`group->sprite` — 0 when the group is missing or empty, which every caller
treats as "use the built-in art".

`DrawCanalWater` (`water_cmd.cpp:803-814`) shows the intended shape: it starts
from the built-in `SPR_FLAT_WATER_TILE`, and *only* asks the GRF for a
replacement when `CFF_HAS_FLAT_SPRITE` is set — and even then falls back if the
resolve returns 0. Two independent fallbacks for one sprite; the flag is a
promise about the GRF's set layout, not a request to be asked.

## 7. What N2 implements

The parse and the resolve: the property table, the nine-feature registry, the
four variables (dike map included), the sprite-offset callback, and
`canalSprite`/`canalSpriteOffset` over D9's existing Action 2/3 resolver. The
retro tier's canal draw takes the resolved sprite where a GRF supplies one and
the built-in art otherwise, which is the same two-level fallback upstream has.

## 8. Determinism

Presentation only. Canal sprites never re-enter the sim: the dike map is *read*
from the map, and nothing here writes a tile. `src/sim` gains a parser, not
behaviour, so the hash is untouched.
