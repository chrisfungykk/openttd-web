# Spec 91 — Scene detail and the LOD ladder (J4)

Roadmap v5, RUN J phase 4. Spec 46 §6 mapped the camera's orbit distance onto
upstream's `ZoomLevel` ladder and used it for one decision. This turns that
into an actual ladder: one module that owns every zoom→detail question, and a
second that resolves it against the render tier and the transparency flags.

Source: `ref/openttd` @ 15.3 (`14ec60f2`) — `src/zoom_type.h`,
`src/road_cmd.cpp`, `src/texteff.cpp`, `src/viewport.cpp`.

Files: `src/render/lod.ts` (new), `src/app/scene_visibility.ts` (new),
`src/render/trees.ts`, `src/app/main.ts`.
Tests: `test/render/lod_j4.test.ts`, `test/render/tree_lod_j4.test.ts`.

## 1. What upstream actually gates on zoom

This was checked exhaustively by grepping every zoom comparison in the draw
paths, because the answer determines how much of this phase can claim
fidelity. The complete list:

| what | where | condition |
|------|-------|-----------|
| road-side detail (road works, street furniture) | `road_cmd.cpp:1670` | `_cur_dpi->zoom > ZoomLevel::Detail` → skip |
| floating text effects | `texteff.cpp:120` | `dpi->zoom > ZoomLevel::TextEffect` → skip |
| text-effect font size | `texteff.cpp:124` | `dpi->zoom >= ZoomLevel::TextEffect` → small |
| sign variant (draw) | `viewport.cpp:1513` | `dpi->zoom >= ZoomLevel::Out4x` → small |
| sign variant (click test) | `viewport.cpp:2272` | `vp.zoom >= ZoomLevel::Out4x` → small |

`ZoomLevel::Detail` and `ZoomLevel::TextEffect` are both `Out2x`
(`zoom_type.h:44-45`).

**There is no zoom gate on trees, on vehicles, or on effect sprites.**
`tree_cmd.cpp`, `vehicle.cpp` and the effect-vehicle draw path use zoom only
for coordinate scaling. The remaining hits (`gfx.cpp:123,216`,
`32bpp_sse_type.h:31`, `spritecache.cpp:400`, `spriteloader/grf.cpp:293`) are
blitter and sprite-loading concerns with no analogue here.

## 2. Why we need more rungs than upstream has

Upstream draws a tree as a sprite. At `Out8x` that sprite is 1/8 scale and
costs the same blit it always did, so there is nothing to gain by skipping it.
Our 3D tier draws a tree as instanced geometry: at `Out8x` a large map's
40,000-odd tree instances cost exactly what they cost at `Normal`, while
covering a few pixels each.

So `lod.ts` adds four rungs that are **ours, and labelled as ours** in the
code, the tests and this spec. They ride upstream's `ZoomLevel` ladder because
that is the ladder the camera already reports on, but none of them claims an
upstream threshold that doesn't exist.

## 3. The ladder

`lodPlanFor(zoom, transparency) → LodPlan`.

**Ported rungs** (cited above):

| field | rule |
|-------|------|
| `roadDetail` | `DO_FULL_DETAIL` **and** `zoom <= ZoomLevel::Detail` |
| `textEffects` | `zoom <= ZoomLevel::TextEffect` |
| `smallSigns` | `zoom >= ZoomLevel::Out4x` |

**Our rungs:**

| field | rung | reasoning |
|-------|------|-----------|
| `trees` | `full` → `reduced` at `Out2x` → `none` at `Out4x` | `Out2x` is deliberately the same step upstream sheds road detail at — the first zoom where a tile is small enough that per-tile decoration reads as texture rather than objects. Shedding both at once keeps the visual change to one moment instead of two. |
| `treesPerTile` | 4 → 2 → 0 | Upstream places up to 4 trees per tile (`tree_cmd.cpp`'s 2-bit count field); `reduced` keeps half. |
| `treeTrunks` | off at `Out2x` | A trunk is a 5-sided cylinder 0.05 units across. It is sub-pixel well before the canopy above it is, so it is pure instance overhead before it is invisible — and dropping it halves the layer's instance count for no visible change. |
| `particles` | off at `Out4x` | Smoke plumes at that scale are noise. Same rung as trees vanishing. |

The tree budget **thins each tile rather than dropping whole tiles**. A forest
thinned per-tile still covers the same ground; one thinned by dropping tiles
leaves holes, which reads as deforestation rather than distance.

Every rung is monotonic across the ladder — zooming out only ever removes
things — and a test asserts that over all six zoom steps rather than trusting
the constants to stay ordered. (`smallSigns` is the one that goes the other
way, and is asserted as such.)

## 4. Change detection

A tree rebuild is a full map scan, so it must run on a real change rather than
per frame:

- `lodPlanChanged(prev, next)` — anything a renderer would act on.
- `needsTreeRebuild(prev, next)` — only the two fields that change instance
  *data* (`treesPerTile`, `treeTrunks`). Everything else is a `visible` write,
  which is free.

`TreeRenderer.setLodBudget(maxPerTile, drawTrunks)` returns whether the budget
actually changed, so the caller can skip the rebuild — belt and braces with
`needsTreeRebuild`, since the renderer knows its own state and the plan
comparison doesn't. The budget clamps to the 4-per-tile maximum, so a caller
asking for more gets the same scene rather than an out-of-range index.

Defaults are "draw everything", so a `TreeRenderer` whose budget is never set
behaves exactly as it did before J4.

## 5. Scene visibility

`scene_visibility.ts` resolves the three inputs that decide whether a 3D-tier
layer draws. Before J4 they were interleaved in one block of `main.ts`, which
is where the interesting mistake lives — the precedence between them:

1. **Tier** — in retro mode (V1a-V1c, specs 40 and 41 §6) the sprite tier
   draws rail, road, all four vehicle types, industries, water, trees and
   houses itself, so the 3D versions step aside.
2. **Transparency** — a layer whose option is *invisible* stays hidden
   whatever else says. `applyLayerMode` already wrote `visible = false`, so
   this folds that in rather than overwriting it (spec 46 §5). Note that
   `IsInvisibilitySet` requires **both** the transparency and invisibility
   bits (`transparency.h:61-64`) — merely transparent is not invisible, and
   the layer still draws, dimmed.
3. **LOD** — §3.

"Hidden by the toolbar" and "dropped by distance" must both win over "the tier
draws it", which is now one function with a test per interaction rather than a
chain of `&&` in the frame loop.

**Particles are the exception and stay on in retro.** They are a shared effect
layer feeding both tiers from the same source (spec 44), not a 3D duplicate of
something retro draws, so only LOD gates them.

## Deferred, documented

- **Vehicle LOD.** Upstream has none, and our vehicle instance counts are
  bounded by the vehicle list rather than by map area, so the pressure that
  justifies the tree rung isn't there. Worth revisiting if a large-map
  late-game save says otherwise — which is a measurement, not a guess.
- **House/industry LOD.** Same reasoning as vehicles for industries; houses
  are map-area-bound like trees and are the obvious next rung, but their
  renderer has no per-tile count to thin — it would need a distance-sorted
  cull instead, which is a different mechanism.
- **`sprite_zoom_min`** (`settings_type.h:193`) and the sprite-loading path it
  gates (`spritecache.cpp:400-401`, `spriteloader/grf.cpp:293-298`): a
  blitter-tier concern with no analogue in either of our tiers.
- **Text-effect small font** (`texteff.cpp:124`). We gate text effects on/off
  but do not switch font size; the labels overlay has one size.
