# Spec 30 — Pixel widget engine (NWidget layout + draw + hit-test)

Upstream `ref/openttd` @ `14ec60f2` (pinned 15.3). Ported into `src/ui/pix/` as a canvas overlay. Presentation-only; reads sim state + submits commands, never imports `src/sim` internals. This spec is canonical — implement from it, not the C++.

Scope of the U2a port: a **faithful subset** sufficient for build toolbars + windows. Supported widget types, the smallest-size + assign-size-position distribution, raised/lowered/darkened bevels, and recursive hit-test. Deliberately **out of scope for U2a** (noted where they'd apply): RTL mirroring, aspect-ratio widgets (`WPT_ASPECT`), `SetPIPRatio` fractional distribution, per-widget resize-step during interactive window resize (we use `ST_SMALLEST` sizing only — windows open at smallest size).

## 1. Widget types

Upstream `WidgetType` — `widget_type.h:35-110`. Our engine's supported subset (`src/ui/pix/types.ts`):

| Ours | Upstream | Role |
|---|---|---|
| `panel` | WWT_PANEL (1) | raised background container-ish leaf |
| `inset` | WWT_INSET (2) | lowered inset (e.g. text field / caption body) |
| `textbtn` | WWT_TEXTBTN / WWT_PUSHTXTBTN | text button (raised; lowered while pressed) |
| `imgbtn` | WWT_IMGBTN / WWT_PUSHIMGBTN | sprite/glyph button |
| `label` | WWT_LABEL (5) | centered text, no bevel |
| `matrix` | WWT_MATRIX / NWID_MATRIX | grid of rows (list bodies) |
| `dropdown` | WWT_DROPDOWN (19) | button with a `▼` + value |
| `scrollbar` | NWID_VSCROLLBAR (33) | vertical scrollbar |
| `hcontainer` | NWID_HORIZONTAL (24) | lay children left→right |
| `vcontainer` | NWID_VERTICAL (26) | lay children top→bottom |
| `spacer` | NWID_SPACER (28) | empty fill/gap |

Leaf fields ported from `NWidgetBase` (`widget_type.h:137-255`): `minWidth`/`minHeight` (= `smallest_x/y` at build), `fill:{x,y}` (`fill_x/fill_y` ∈ {0,1} for us), `resize:{x,y}` (`resize_x/y`; U2a sizing is smallest-only so resize only affects `fill` step size, see §3), `pad:[top,right,bottom,left]` (`SetPadding`).

Layout invariant (upstream): `current = smallest + n·resize`. We only ever assign `current ≥ smallest`.

## 2. Smallest size — `computeSmallestSize(root)`

Ports `NWidgetHorizontal::SetupSmallestSize` (`widget.cpp:1563-1630`) + vertical mirror (`:1746-1813`). Integer-only.

**Leaf:** `{ w: minWidth ?? 0, h: minHeight ?? 0 }`.

**Container** with children `c[0..n-1]`, `gaps = n-1`:
- Each child's outer size includes its padding: `cw_i = child_i.w + pad.left + pad.right`, `ch_i = child_i.h + pad.top + pad.bottom`.
- **hcontainer:** `w = Σ cw_i + gaps·hsep`, `h = max(ch_i)`.
- **vcontainer:** `h = Σ ch_i + gaps·vsep`, `w = max(cw_i)`.
- Inter-child spacing `sep` defaults to **0** (upstream `NWidgetContainer` PIP-inter default is 0 — spacing is added explicitly per window). A container sets it via a `space` field (our PIP-`inter` analog); `WD.hsep_normal`/`vsep_normal` (§5) are the conventional values to pass. U2a: no PIP `pre`/`post` (treat 0).

Fill/resize propagate upward (upstream aggregates `fill_x = min(nonzero) / lcm` etc.). U2a simplification: a container `fill.x = 1` iff any child has `fill.x = 1` along the fill axis; this is sufficient because our fills are 0/1. Documented divergence from the exact min/lcm rule (only matters for multi-step resize, which U2a doesn't do).

## 3. Assign size + position — `assignLayout(root, x, y, w, h)`

Ports `NWidgetHorizontal::AssignSizePosition` (`widget.cpp:1632-1739`) + vertical mirror (`:1815-1911`). Returns a flat `ResolvedWidget[]` (positioned leaves; containers contribute nothing drawable except panels/insets which ARE leaves here).

**hcontainer** given box `(x,y,w,h)`:
1. `additional = w - (Σ (child.smallest_w + pad.Horizontal)) - gaps·hsep`. (Surplus width to distribute.)
2. **Cross axis:** each child height `ch = fill.y ? (h - pad.Vertical) : child.smallest_h`. (Upstream `ComputeMaxSize` with vert step; with `fill.y=0` stays smallest, `fill.y=1` grows to fill.)
3. **Main-axis distribution** (upstream biggest-step loop): let `F` = children with `fill.x = 1` (step size 1 for us). If `|F| > 0` and `additional > 0`: `inc = floor(additional / |F|)`; give each fill child `inc` extra width, and hand the integer remainder `additional - inc·|F|` to the **last** fill child (keeps total exact — upstream re-derives `increment` per child as `additional/num_changing` with `num_changing` decrementing, which distributes the remainder to trailing children; our last-child remainder is the equivalent for step size 1). Non-fill children keep `smallest_w`.
4. **Position:** `cursor = x`; for each child: `child_x = cursor + pad.left`, `child_y = y + pad.top`; recurse `assignLayout(child, child_x, child_y, child_w, child_h)`; `cursor += child_w + pad.Horizontal + hsep`.

**vcontainer:** mirror — distribute surplus **height** to `fill.y` children; cross axis is width (`fill.x` grows to `w - pad.Horizontal`); cursor advances by `child_h + pad.Vertical + vsep`.

**Leaf:** push `{ id, type, x, y, w, h, text }`.

`pad.Horizontal = pad.left + pad.right`, `pad.Vertical = pad.top + pad.bottom`.

## 4. Drawing — bevels (`DrawFrameRect`, `widget.cpp:307-340`)

Bevel thickness `WidgetDimensions.bevel = 1` px each side. Given rect `(l,t,r,b)` inclusive, `inner = rect.shrink(1)`. Four palette shades from the widget colour gradient (`palette_func.h:72-81` `ColourShade`; our procedural palette maps them to CSS colours from `theme.ts` tokens — see §6):
- `dark` = SHADE_DARK, `medium` = SHADE_LIGHT, `light` = SHADE_LIGHTEST.

**Raised** (default button/panel):
- left edge (l..inner.l-1) + top edge (inner.l..inner.r, t..inner.t-1): `light`.
- right edge (inner.r+1..r) + bottom edge (l..r, inner.b+1..b): `dark`.
- interior (inner): `medium`.

**Lowered** (pressed button; add `Darkened` for inset):
- left + top edges: `dark`.
- right + bottom edges: `light`.
- interior: `Darkened ? SHADE_DARK-ish (medium_dark) : medium`.

`DrawInset` (`widget.cpp:445-449`) = lowered + darkened, then text shrunk by `WidgetDimensions.inset` (§5).

Text: IBM Plex Mono (theme data font), drawn at leaf rect, aligned per widget (label = center, button = center, inset = left). Vertical center in the rect.

## 5. Dimension constants — `WidgetDimensions.unscaled` (`window_gui.h:93-123`)

Ported verbatim to `src/ui/pix/types.ts` `WD` (unscaled; we run at scale 1):

```
bevel        = { l:1, t:1, r:1, b:1 }   // core frame thickness
imgbtn       = { l:1, t:1, r:1, b:1 }
inset        = { l:2, t:1, r:2, b:1 }
framerect    = { l:2, t:1, r:2, b:1 }   // standard panel padding
frametext    = { l:6, t:6, r:6, b:6 }
matrix       = { l:2, t:3, r:2, b:1 }
dropdowntext = { l:2, t:1, r:2, b:1 }
vscrollbar   = { l:2, t:3, r:2, b:3 }
vsep_normal  = 2, vsep_wide = 8, hsep_normal = 2, hsep_wide = 6
```

## 6. Palette mapping (procedural)

U2a uses procedural classic bevels over the transit-console palette (`theme.ts`). Widget "colour" is a base CSS colour; the 3 shades are computed by lightness scaling: `light = lighten(base, +28%)`, `medium = base`, `dark = darken(base, −32%)`, `medium_dark = darken(base, −16%)`. Default window colour = deep-slate panel (`--panel`), buttons = slate with `--cyan`/`--amber` accents. OpenGFX interface sprites deferred (procedural first).

## 7. Hit-test — `GetWidgetFromPos` (`widget.cpp:1293-1352`)

`IsInsideBS(v, x, w) ≡ v >= x && v < x + w`. A point `(px,py)` hits leaf `W` iff `IsInsideBS(px, W.x, W.w) && IsInsideBS(py, W.y, W.h)`. Since `assignLayout` flattens to non-overlapping leaves, `hitTest` = scan `ResolvedWidget[]`, return the first leaf whose rect contains the point (topmost in draw order); `undefined` if none (point outside the window). Background/panel is the fallback target if no interactive child matches (upstream `NWidgetBackground::GetWidgetFromPos` returns self).

## 8. Window base (`window.cpp`)

`PixWindow` holds a root `NWidgetPart` tree, runs `computeSmallestSize` → opens at that size, `assignLayout` at its origin, stores `ResolvedWidget[]`. Title-bar (WWT_CAPTION analog) drag re-runs `assignLayout` at the new origin. Click routing: `hitTest(px-origin?, py)` → widget id → registered `onClick`. Windows stack (z-order on focus). Draw: title-bar (raised caption) + each resolved widget via §4.

## 9. Tests (oracles)

`test/ui/pix/layout.test.ts` (pure): smallest-size of nested h/v containers (sum/max + padding + sep), fill:x=1 distribution widens to box, non-fill keeps min, integer remainder lands on trailing fill child. `test/ui/pix/window.test.ts`: `hitTest` maps interior point → id, exterior → undefined. Values derived from the algorithm in §2–3 (upstream-faithful).
