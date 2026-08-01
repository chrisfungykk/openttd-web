# Spec 68 — Link-graph overlay on the main viewport (D4)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/linkgraph/linkgraph_gui.cpp:262-295` — `Draw` / `DrawLinks`
- `src/linkgraph/linkgraph_gui.cpp:297-316` — `DrawContent`
- `src/linkgraph/linkgraph_gui.cpp:322-345` — `DrawStationDots`
- `src/linkgraph/linkgraph_gui.h:20-35` — `LinkProperties`, `Usage()`
- `src/linkgraph/linkgraph_gui.cpp:213-260` — `AddLinks` (the cargo filter)

Three of S2's four deferrals, taken together because they are all one sentence
in spec 56 §5 away from each other:

> **The viewport overlay.** Upstream also draws these lines over the *main*
> view (`LinkGraphOverlay` is shared between the smallmap and the main window).
> Ours is smallmap-only […]
>
> **`planned` usage.** […] It becomes meaningful when the link refresher lands.
>
> **Per-cargo filtering.** […] the legend rows exist but do not filter yet.

D2 landed the refresher, so `planned` is now a real number rather than a
structurally-zero one. And the geometry work the viewport overlay needs turns
out to be one function we already have.

## 1. Why this is not a new renderer

S2 built `linkOverlayLines` to emit lines in **tile coordinates**, precisely so
the drawing surface could vary — the smallmap maps tiles to canvas pixels with
its own transform. The viewport needs the same list mapped through a different
transform: `projectToScreen` (spec 43, `src/render/labels.ts:26-53`), which
already turns a world position into a CSS pixel position for name plates.

So the viewport overlay is: take the same links, project both endpoints, draw on
the pix canvas. No new geometry, no new colour rule, no three.js objects. This is
what makes the deferral cheap to close now and expensive to have closed in S2 —
the projection helper is V2's, and the tile-coordinate emit is S2's.

## 2. What the projection adds (labels.ts:44-52)

Two things the smallmap does not have to think about:

**Endpoints behind the camera.** `projectToScreen` returns `visible: false` when
the clip `w <= 0`. A link with one endpoint behind the camera would otherwise
project to a mirrored point and draw a line across the screen in the wrong
direction. A link is drawn only when **both** endpoints project in front of the
camera; when one is merely off the side, it still draws, because the line
crossing the viewport edge is correct and useful.

**Height.** A station's dot sits at its tile's terrain height, so the line
follows the ground rather than floating at y=0. That is `map.tileSlope(t).minH ×
HEIGHT_STEP`, the same anchor the labels use.

## 3. `Usage()` with a real `planned` (linkgraph_gui.h:27)

```
Usage() = max(usage, planned)
```

S2 ported this faithfully and noted `planned` was always 0. After D2 it is not:
the refresher predicts *capacity* with usage 0, and the flow solver's answer is
what a link is *planned* to carry. Feeding the solved flow in as `planned` makes
the colour bucket show a route as busy the moment cargodist plans to use it —
before any vehicle has run it — which is exactly the upstream behaviour and the
thing that made the D2 window visible in the first place.

The plan for a link is the flow assigned to it: `flows[cargo][from][to]` scaled
back from the ‰ share to units by the source's waiting supply. A link with no
plan keeps `planned = 0` and `Usage()` degenerates to `usage`, as before.

## 4. The cargo filter (`AddLinks`, :213-260)

Upstream's `AddLinks` skips a cargo the overlay's `cargo_mask` does not select:

```
for cargo in cargoes:
  if !HasBit(this->cargo_mask, cargo): continue
  ...AddStats(...)
```

The mask is per-overlay state, so the smallmap and the viewport can filter
independently. Ours is a `Set<string>` of cargo ids — an empty set means "all",
which keeps the pre-D4 behaviour of drawing the union as the default rather than
drawing nothing.

The filter applies at aggregation, not at draw: a pair carrying three cargoes of
which one is selected is drawn with *that cargo's* capacity and usage, not the
union's, and is no longer `shared` (the dash marks several cargoes on one line,
so with one cargo selected there is nothing to mark).

## 5. Our binding

`viewportLinkLines(links, project)` (`src/ui/linkgraph_overlay.ts`) takes the
same `OverlayLink[]` the smallmap uses plus a projector, and returns screen-space
lines. Pure — the projector is a callback, so the function is testable with a
stub and has no three.js import.

The app draws them on the pix canvas beneath the windows, gated on a toggle in
the View menu, so the overlay is opt-in and costs nothing when off. It is
rebuilt per frame from live sim state, which is cheap: the work is O(links), and
the link count is bounded by station pairs actually served.

## 6. Deferred (documented)

- **Company colours on the station dots** (S2's fourth deferral, unchanged): we
  have one company, so a dot takes the single company colour.
- **Upstream's link-graph *legend* window** (`linkgraph_gui.cpp` has its own
  widget set); ours reuses the smallmap legend, and the viewport overlay shares
  its cargo filter rather than carrying a second one.
- **Occlusion.** Upstream draws the overlay flat over the viewport with no depth
  test, and so do we — a line crosses in front of a hill rather than behind it.
  That is upstream's behaviour, not an approximation of it.
