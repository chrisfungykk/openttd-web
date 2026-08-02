# Spec 90 — Tile highlight, drag measurement, hover validity (J3)

Roadmap v5, RUN J phase 3. Spec 31 built the tool FSM and its green/red ghost;
this adds the parts of upstream's tile-highlight machinery that were never
ported: the selection *states*, the drag measurement, and the autorail
direction table.

Source: `ref/openttd` @ 15.3 (`14ec60f2`) — `src/tilehighlight_type.h`,
`src/viewport.cpp`, `src/table/autorail.h`, `src/table/sprites.h`,
`src/lang/english.txt`.

Files: `src/ui/highlight.ts` (new, pure), `src/render/picking.ts`,
`src/app/tools/tool.ts`, `src/app/main.ts`.
Tests: `test/ui/highlight_j3.test.ts`, `test/app/tools/measure_j3.test.ts`.

## 1. What was missing

Our hover marker was a white quad with exactly one appearance, and a drag
reported its cost but never its size. Upstream shows, during the same drag:
the selection square in one of three palettes, the covered area or line
length, and the height difference across it — the last being how a player
decides whether a rail line needs terraforming *before* paying for it.

## 2. `HighLightStyle` (tilehighlight_type.h:19-41)

Values are upstream's, kept verbatim because they are bit flags, not an
ordinal:

| name | value | |
|------|-------|--|
| `HT_NONE` | `0x000` | |
| `HT_LINE` | `0x008` | autorail long |
| `HT_RECT` | `0x010` | area |
| `HT_POINT` | `0x020` | single |
| `HT_SPECIAL` | `0x030` | dragging |
| `HT_DRAG` | `0x040` | depot drag |
| `HT_RAIL` | `0x080` | autorail one piece |
| `HT_VEHICLE` | `0x100` | vehicle target |
| `HT_DIAGONAL` | `0x200` | 45° rect |
| `HT_DRAG_MASK` | `0x0f8` | selects the type bits |
| `HT_DIR_MASK` | `0x7` | selects the direction bits |

Directions pack into the low bits: `HT_DIR_X` 0, `HT_DIR_Y` 1, `HT_DIR_HU` 2,
`HT_DIR_HL` 3, `HT_DIR_VL` 4, `HT_DIR_VR` 5.

`TileHighlightData` (`:46-81`) itself is **not** ported. It is upstream's
mutable global describing one viewport's in-progress selection; ours is
distributed across the tool FSM (`dragStart`, the active method) and the
renderer (`TilePicker`), and adding a parallel global would give us two places
that disagree. What is ported is the *derived* state it feeds: style,
measurement, tint.

## 3. `_autorail_piece` (table/autorail.h:62-79)

The 16×16 table mapping each pixel of a tile to the autorail direction that
pixel selects, with `GetAutorailHT` (`viewport.cpp:2636-2639`) doing
`_autorail_piece[x & TILE_UNIT_MASK][y & TILE_UNIT_MASK]`. Ported verbatim,
including the indexing order (x outer, y inner).

Upstream's viewport hands it screen pixels. A 3D raycast gives us a fractional
tile position instead, so `autorailHTFromFraction(fx, fy)` converts at the
boundary — clamping rather than trusting the caller, since `fx = 1.0` exactly
would index off the end. The table stays untouched.

**Nothing calls the fractional variant yet.** Our rail tool builds whole tiles
in a straight line (spec 31 §1), not per-piece autorail, so there is no place
to route the direction to. The table is ported and tested here because it is
the input the autorail tool will need and getting it right is independent of
building that tool.

## 4. Selection tint (`SetSelectionRed` + the coverage path)

Upstream draws one `SPR_SELECT_TILE` (sprites.h:43, id 752) and varies its
palette per tile (`DrawTileSelectionRect`, `viewport.cpp:914-935`):

| palette | id | meaning |
|---------|----|---------|
| `PAL_NONE` | — | ordinary selection |
| `PALETTE_SEL_TILE_RED` | 772 | the operation is invalid (`_thd.make_square_red`, set by `SetSelectionRed`, `:2256-2260`) |
| `PALETTE_SEL_TILE_BLUE` | 773 | coverage area outside the selection (`_thd.outersize`, `:1186-1191`) |
| `PALETTE_TILE_RED_PULSATING` | 771 | the specific error tile `_thd.redsq` |

`TilePicker.setTint('normal' | 'red' | 'blue')` collapses these into one
setter, because our marker is a single line loop with one material where
upstream picks a palette per drawn tile. **This is a narrowing, not a port of
the palette system** — we have no palette animation, so `PALETTE_TILE_RED_PULSATING`
has no analogue and the pulsating error tile is not reproduced. The
*distinction between states* is what the player reads, and it was absent
entirely.

`ToolController.hoverValid(tile)` supplies the red condition, running the same
`execute=false` estimate the drag preview uses — so hover and drag cannot
disagree about what is buildable. It returns **null**, not `false`, in three
cases that are genuinely "no opinion": no tool armed, a drag already in
progress (the ghost owns feedback then), and a tool with only a whole-rect
estimator. That last one matters: asking a rect estimator about a 1×1
rectangle is a different question from asking whether a tile is a valid
target, and answering it anyway would paint tiles red that build fine.

## 5. Drag measurement (`ShowMeasurementTooltips`)

Upstream shows a tooltip during a drag, gated on
`_settings_client.gui.measure_tooltip` (`viewport.cpp:2786-2796`). Strings
(`lang/english.txt:322-325`):

```
STR_MEASURE_LENGTH               Length: {NUM}
STR_MEASURE_AREA                 Area: {NUM} x {NUM}
STR_MEASURE_LENGTH_HEIGHTDIFF    Length: {NUM}{}Height difference: {HEIGHT}
STR_MEASURE_AREA_HEIGHTDIFF      Area: {NUM} x {NUM}{}Height difference: {HEIGHT}
```

Three rules are ported rather than approximated, because each is
counter-intuitive enough to be "fixed" by accident:

1. **A length of 1 shows nothing** (`:3260-3261`). A one-tile drag has no
   measurement worth a tooltip.
2. **Diagonal lines halve their tile count, rounding up** (`:3266-3269`), so
   two tiles of diagonal read as length 1 and three as 2. Upstream's own
   comment: "It feels more natural to count 3 lengths as 2."
3. **A rectangle one tile wide measures its height as a line** (`:3422-3428`).
   The rect corner rules compare corners a single-column drag does not span,
   so the style is downgraded to `HT_LINE | HT_DIR_X`/`_Y` before the height
   calculation.

`HT_POINT` areas report the *gap* rather than the tile count — one is
subtracted from each axis (`:3433-3434`).

The `HT_DIAGONAL` (ctrl-drag, 45°-rotated) area calculation (`:3392-3421`,
with its chess-board counting) is **not** ported: our tool layer has no
diagonal place method (spec 31 §1 lists point/lineX/lineY/lineAuto/rect), so
there is no drag that could produce it.

## 6. `CalcHeightdiff` (viewport.cpp:2959-3037)

The height difference across a drag, in metres (`TILE_HEIGHT_STEP = 50`,
`viewport_func.h:21`).

`SwapDirection` (`:2925-2941`) first normalises the drag's orientation — a
rectangle dragged south-to-north is the same shape as north-to-south with the
ends swapped — so the corner rules below only handle one orientation each:

- lines (`HT_RAIL`/`HT_LINE`): swap when `end.x > start.x`, or the x's are
  equal and `end.y > start.y`;
- areas (`HT_RECT`/`HT_POINT`): swap when the x moved *and* the y moved back.

Then, per style:

- **`HT_RECT`** offsets the ends by a direction before sampling (`:2968-2977`):
  dragging south leaves the start alone and moves the end by `DIR_S` `(+1,+1)`;
  dragging east moves the start by `DIR_SW` `(+1,0)` and the end by `DIR_SE`
  `(0,+1)`. Then it falls through to the point case.
- **`HT_POINT`** samples the two tiles' own heights.
- **Lines** use two lookup tables of corner-offset pairs, indexed by direction
  (`start_heightdiff_line_by_dir` / `end_heightdiff_line_by_dir`,
  `:2987-3002`), taking the **max** of each pair — a horizontal autorail
  running from a tile's bottom to another's top compares SW/S against SE/N.
  Only the **parity** of the drag distance matters (`:3008`): an odd-length
  line ends on the opposite side of its tile from an even one, corrected by
  applying `flip_style_direction` (`:2984-2986`).

Because the rect path samples a tile one past the drag's own end, the caller's
height lookup **must** be clamped to the map — otherwise a drag against the
map edge reads off-map. `ToolController.measure` clamps; a test drags into the
corner to prove it.

## 7. Wiring

`ToolHost.onMeasure(text | null)` is called on every preview and cleared on
commit, cancel, arm and deselect — mirroring `ShowMeasurementTooltips` /
`HideMeasurementTooltips`. `main.ts` renders it as a second floating label
under the cost readout, styled identically; upstream shows one tooltip at a
time and so do we.

The style for a drag comes from `styleForDrag(method, start, end)`, which maps
our place methods onto upstream's styles. `lineAuto` resolves to whichever
axis the drag is longer along — including the tie, which goes to Y because the
test is `dy < dx` — matching `tilesForDrag` exactly, so the measured direction
can never disagree with the measured tiles.

## Deferred, documented

- **`TileHighlightData` as a struct** — §2: our equivalent state is already
  distributed and a parallel global would be a second source of truth.
- **`PALETTE_TILE_RED_PULSATING`** — no palette animation in the 3D tier.
- **The autorail tool itself**, and with it the `_AutorailTilehSprite` sprite
  table (`table/autorail.h:23-56`) and `DrawAutorailSelection`
  (`viewport.cpp:974-1002`). The direction table is ported (§3); the per-slope
  sprite selection is only meaningful with sprites to select.
- **`HT_DIAGONAL`** drags and their chess-board area count — §5.
- **The blue coverage tint on the picker** — `setTint('blue')` exists, but the
  station coverage preview already paints its own overlay
  (`render/catchment.ts`, U3), so nothing sets it yet. Kept because the state
  is upstream's and the overlay is ours.
- **`measure_tooltip` as a setting** — ours is always on; there is no settings
  row for it.
