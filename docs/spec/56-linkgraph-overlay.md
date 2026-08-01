# 56 — Link-graph overlay (S2)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/linkgraph/linkgraph_gui.h:20-35` (`LinkProperties`, `Usage()`),
`src/linkgraph/linkgraph_gui.cpp:33-80` (`LINK_COLOURS`, four palettes),
`:213-260` (`AddLinks`), `:262-295` (`Draw` / `DrawLinks`),
`:297-316` (`DrawContent` — the colour bucket, width and 90° offset),
`:322-345` (`DrawStationDots`), `src/smallmap_gui.cpp:616-623` (`SMT_LINKSTATS`),
`src/table/settings/gui_settings.ini:333` (`gui.linkgraph_colours`).

S1 made cargodist real; this phase makes it *visible*. `MinimapMode.LinkStats`
has existed since pU but rendered exactly like `Routes` — the enum value was
there, the flow lines were not.

---

## 1. Link colour (`linkgraph_gui.cpp:297-301`)

The bucket is the whole visual grammar:

```
usage_or_plan = min(capacity * 2 + 1, Usage())
colour        = LINK_COLOURS[palette][usage_or_plan * 12 / (capacity * 2 + 2)]
```

with `Usage() = max(usage, planned)` (`linkgraph_gui.h:27`). Twelve buckets, and
the `capacity * 2` denominator means a link is only in the top bucket once its
usage is at *twice* its capacity — the scale is deliberately generous so an
overloaded link is unmistakable.

`linkColourIndex` is that arithmetic, pure. The four palettes
(`:33-80`) are ported as RGB, since we have no `PixelColour` indirection; the
setting that picks between them (`gui.linkgraph_colours`) rides along.

**The edge cases matter and are pinned:** capacity 0 must not divide by zero
(the `+2` guarantees it), and usage far above capacity clamps into the last
bucket rather than running off the end of the array.

## 2. Line geometry (`:302-315`)

Each link is drawn twice: a grey base line, and the coloured line offset 90° to
the *dominant* direction so the two directions of a bidirectional link do not
hide one another:

```
if |dx| < |dy|:  offset_x = (pta.y > ptb.y ? 1 : -1) * side * width
else:            offset_y = (pta.x < ptb.x ? 1 : -1) * side * width
```

`side` is the road-side setting; ours is fixed at `-1` (left-hand), matching our
single road-side model. `linkOffset` is that rule.

A *shared* link (one carrying several cargoes) is dashed at `width * 4`.

## 3. Station dots (`:322-345`)

```
r = width * 2 + width * 2 * min(200, supply) / 200
```

so a station's dot grows with what it produces, saturating at 200 units. The
fill is the owner's company colour, the border the darkest grey.

## 4. Our rendering

The overlay draws into the **smallmap window**'s existing offscreen canvas
(U1's `window_smallmap.ts` already blits one in `postDraw`), in `LinkStats`
mode only. The tile colours stay as they are — the flow lines are painted over
them, which is exactly upstream's layering.

`linkOverlayLines` turns the sim's recorded edges plus the solved flows into a
list of `{ax, ay, bx, by, colour, width, dashed}` in *tile* coordinates; the
window maps those to canvas pixels with the same transform it uses for tiles.
That keeps the geometry pure and testable, and means the overlay follows the
smallmap's own zoom for free.

## 5. Deferred, documented

- **The viewport overlay.** Upstream also draws these lines over the *main*
  view (`LinkGraphOverlay` is shared between the smallmap and the main window).
  Ours is smallmap-only: drawing into the 3D view needs projected line geometry
  in the render layer, which is a bigger change than the phase warrants — and
  the smallmap is where the whole network is visible at once anyway.
- **`planned` usage.** `Usage()` takes `max(usage, planned)`; our link edges
  record actual usage only, so `planned` is always 0 and `Usage()` degenerates
  to `usage`. It becomes meaningful when the link refresher lands (spec 55 §6).
- **Per-cargo filtering.** Upstream's smallmap has a cargo-selection row that
  filters which links are drawn. Ours draws the union across cargoes; the
  legend rows exist but do not filter yet.
- **Company colours.** Station dots use the owner's colour upstream; we have one
  company, so the dots take the single company colour.
