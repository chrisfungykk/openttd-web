# Spec 72 — NewGRF station tile layouts, drawn (D8)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/newgrf/newgrf_act0_stations.cpp:52-62` — prop 08, class id
- `src/newgrf/newgrf_act0_stations.cpp:64-112` — prop 09, define sprite layout
- `src/newgrf/newgrf_act0_stations.cpp:115-143` — prop 0A, copy sprite layout
- `src/newgrf/newgrf_act0_stations.cpp:145-166` — prop 0E, define custom layout
- `src/newgrf/newgrf_act0_stations.cpp:167-180` — prop 0F, copy custom layout
- `src/table/station_land.h:683-692` — `_station_display_datas_rail`
- (D7, spec 71) `ReadSpriteLayoutSprite`, the layout entry format

D7's own deferral: *"drawing a station from a layout — the tile renderer needs
parent/child bounding-box placement in the 3D view."* D7 delivered the format;
D8 delivers a loaded station GRF actually changing what a station tile looks
like, which is the first time a NewGRF's *non-vehicle* art appears in the world.

---

## 1. Property 09 is its own format (act0_stations.cpp:64-112)

Not `ReadSpriteLayout` (spec 71 §4). Station layouts predate it and are read
directly:

```
tiles = ExtendedByte
per tile:
  if the next dword is 0:            # "use the default layout"
    skip 4
    layout = _station_display_datas_rail[t % 8]
    continue
  ground = ReadSpriteLayoutSprite(read_flags=false, invert_action1=false)
  loop:
    delta_x u8
    if delta_x == 0x80: break        # terminator
    origin  = (delta_x, u8, u8)
    extent  = (u8, u8, u8)
    image   = ReadSpriteLayoutSprite(read_flags=false, invert_action1=TRUE)
```

Four differences from D7's general layout, each of which breaks the parse if
missed:

**The count is a terminator, not a header.** Entries are read until
`delta_x == 0x80`. D7's format is length-prefixed; this one is not, and `0x80`
is the same value that marks a child sprite there — here it means "the list
ended". So station layouts have **no child sprites**: every entry reads three
extent bytes, which is upstream's "no relative bounding box support" comment
(:91).

**`invert_action1` is true for building sprites and false for the ground.** In
D7 bit 15 of the palette *set* means "action 1"; for a station's building
sprites the sense is inverted, so a *clear* bit 15 selects the GRF's own sprite.
Reading both the same way makes every building sprite resolve to the wrong space.

**No flag word.** `read_flags` is false throughout, so there are no
`TileLayoutFlags`, no registers, and `consistent_max_offset` is set to
`UINT16_MAX` outright (:71) — the spritesets are not yet known at parse time.

**A zero dword means "use the built-in layout"**, indexed `t % 8` into
`_station_display_datas_rail`. That is how a GRF says "tile 3 is a normal
platform" without restating it.

The layout count must be **even** (:107-111): layouts alternate X-axis and
Y-axis, so an odd count has its last entry dropped rather than being taken as
either axis.

## 2. Custom layouts are a different thing (prop 0E, :145-166)

Confusingly named. Prop 09 defines what a *tile* looks like; prop 0E defines
which of those tile layouts each position in an `N × M` station uses:

```
while data remains:
  length u8   # platform length
  number u8   # platform count
  if either is 0: break
  layout[length × number] bytes, keyed by (number, length)
  each byte: bit 0 must be 0 (the axis), rest validated at render time
```

The key is `(number, length)` — a station 3 platforms × 5 tiles has its own byte
grid, and a GRF may define grids for some sizes and not others. A size with no
grid falls back to the default arrangement.

Bit 0 of each byte is the *axis* and upstream forces it to zero at load
(:158-163), because the axis comes from the station's own orientation rather
than from the layout.

## 3. Which layout a tile uses

For a station of `platforms × length` at tile position `(p, l)`:

```
grid = layouts[(platforms, length)]
tile_index = grid ? grid[p * length + l] : default_index(p, l)
layout = renderdata[tile_index * 2 + axis]
```

`× 2 + axis` is the alternation from §1: entry 0 is tile type 0 on the X axis,
entry 1 is the same tile type on Y. A `tile_index` past the end of `renderdata`
falls back to the built-in platform, which is the same tolerance every other
NewGRF path in this port takes.

## 4. Drawing

Each entry becomes an `InfraPiece` (spec 40): the ground sprite is a `ground`
piece, every building sprite a `billboard`. The `origin`/`extent` bounding boxes
position the sprite within the tile, in the same 1/16-tile units the rest of the
sprite layer uses — a sprite at `origin (8, 0, 0)` sits half a tile along +x.

Sprites resolve through D1's machinery: a building sprite marked as the GRF's own
(§1) is an Action 1 set index and is drawn from the GRF's data section by the
atlas key `grf:<grf>:<index>`, exactly as vehicle sprites are (spec 65 §8). A
sprite that is *not* the GRF's own is a base-set id and draws from OpenGFX.

**Fallback stays total.** A station with no GRF spec, a GRF whose layout will not
parse, a layout index out of range, an unresolvable sprite — each falls back to
`railStationPieces` (retro_infra.ts), which is what draws today.

## 5. Deferred (documented)

- **Station Action 2/3 resolution**: a station's layout can be *selected* by a
  VarAction2 chain on station variables (cargo waiting, platform count). We take
  the layouts as defined; wiring the chain needs station variables, which is its
  own port.
- **Prop 0E's byte validation beyond bit 0**, which upstream defers to render
  time and so do we — an out-of-range index falls back.
- **Waypoints** (`GSF_WAYPOINTS`), which share the format but not the placement.
- **The 3D-tier station renderer**: these layouts draw in the retro tier, where
  sprites are the presentation. The 3D tier keeps its models.
