# Spec 47 — Window system 2.0 (chrome, placement, dropdown popup, tooltips)

Upstream `ref/openttd` @ `14ec60f2` (pinned 15.3). RUN U phase **U1**. Extends
spec 30 (pixel widget engine) and spec 33 (Track W windows). Presentation-only —
`src/ui/pix/` never imports `src/sim` internals; all state mutation still goes
through the command stream.

Scope: window **chrome** (close / shade / sticky / defsize / resize boxes),
**smart spawn placement** (`GetAutoPlacePosition`), **position persistence**
(localStorage; our analogue of upstream's `openttd.cfg` `[windows]` block),
a real **dropdown popup** window (the widget type has rendered since U2a but
never opened a list), and **hover tooltips**. Also retires the second window
system: the HTML `WindowManager` (`src/ui/windows.ts`) and its dead CSS.

Out of scope (unchanged from spec 30): RTL mirroring, `WPT_ASPECT`,
`SetPIPRatio`, NewGRF debug box (`WWT_DEBUGBOX` — we have no NewGRF inspector).

---

## 1. Window chrome widgets

Upstream's caption row is a fixed widget sequence (`widget_type.h:52-60`):

| Upstream | Order | Ours | Role |
|---|---|---|---|
| `WWT_CLOSEBOX` (60) | leftmost | `close` | close the window |
| `WWT_CAPTION` (52) | after closebox | title bar | drag handle + title |
| `WWT_DEBUGBOX` (54) | — | *(omitted)* | NewGRF inspector — no analogue |
| `WWT_SHADEBOX` (55) | right group | `shade` | roll up to just the caption |
| `WWT_DEFSIZEBOX` (56) | right group | `defsize` | restore default size |
| `WWT_STICKYBOX` (57) | rightmost | `sticky` | pin against mass-close |
| `WWT_RESIZEBOX` (59) | bottom-right | `resize` | drag-resize grip |

Dimensions come from `WidgetDimensions::unscaled` (`window_gui.h:93-123`) and the
minimum constants at `window_gui.h:85-88`:

```
WD_CLOSEBOX_WIDTH  = 11    WD_RESIZEBOX_WIDTH = 12
WD_CAPTION_HEIGHT  = 14    WD_DROPDOWN_HEIGHT = 12
closebox   pad = {l:2, t:2, r:1, b:2}
shadebox   pad = {l:2, t:3, r:2, b:3}   (stickybox / defsizebox identical)
resizebox  pad = {l:2, t:2, r:2, b:2}
captiontext pad = {l:2, t:2, r:2, b:2}
dropdownlist pad = {l:1, t:2, r:1, b:2}
dropdowntext pad = {l:2, t:1, r:2, b:1}
```

We keep our 16 px caption (`TITLE_H`, ≥ `WD_CAPTION_HEIGHT`) and give each box a
square 14×14 hit area laid out inside it — closebox at the left edge, then the
title text, then shade/defsize/sticky right-aligned. Boxes are **not** part of the
`NWidgetPart` content tree: they are chrome owned by `PixWindow`, hit-tested
before the content tree so a content widget can never shadow them. Chrome ids are
a private negative-id space (`CHROME_*`), keeping the positive id space free for
window content.

### 1.1 Click behaviour (`window.cpp:683-741`)

- **close** (`:683`) — `w->Close()`. Ours sets `closed = true` (existing
  semantics) and drops the persisted geometry entry.
- **shade** (`:730`) — `w->SetShaded(!w->IsShaded())`. Upstream (`window.cpp:1023-1042`)
  stores `unshaded_size` before shading, sets the shade-select plane to
  `SZSP_HORIZONTAL` (content height → 0), and `ReInit(0, -height)`. Shading
  again restores the saved size. Ours: `shaded` flag → `h = TITLE_H`, content
  leaves not drawn and not hit-tested; unshading recomputes from the saved
  content height.
- **sticky** (`:735`) — flips `WindowFlag::Sticky`; ctrl-click additionally makes
  it the *preferred* default for that window class (`pref_sticky`). Sticky
  windows are skipped by mass-close (`window.cpp:3045`, `:3344`). Ours: `sticky`
  flag, `closeAll()` skips sticky windows, ctrl-click persists the preference by
  window key.
- **defsize** (`:698-722`) — single click stores the current size as the class's
  preferred size (`pref_width`/`pref_height`); double-click clears it back to 0.
  Non-ctrl path resizes toward the desc default clamped to
  `[smallest, screen]` (`def_height` clamped to `screen.height - 50`).
  Ours: click restores the window to its smallest (authored) size and clears any
  persisted user size; the "remember current size as default" half needs a
  per-class desc registry we do not have, so it is the persisted-geometry entry
  instead (§3).
- **resize** (`:691`) — starts a drag; `ResizeWindow` (`window.cpp:2099-2133`)
  applies `delta_x/delta_y`, clamping the new right/bottom into the screen, and
  never below `smallest`. Ours mirrors: `resizeTo(w,h)` clamps to
  `max(smallest, …)` and to the screen, then re-runs `assignLayout` at the new
  size — this is why the layout engine's `fill` distribution (spec 30 §3) finally
  earns its keep: content grows into the surplus.

### 1.2 Right-click closes (`window.cpp:769-783`)

`right_click_wnd_close` has three values; upstream's default is
`RCC_NO`. `RCC_YES_EXCEPT_STICKY` skips sticky windows. We implement
`YES_EXCEPT_STICKY` as our behaviour (it is the useful one for a mouse-driven
web build) and route a right-click that lands on a widget with a tooltip to the
tooltip instead (`:781`).

---

## 2. Smart spawn placement — `GetAutoPlacePosition`

Ports `window.cpp:1617-1672`, with its two helper predicates.

**`IsGoodAutoPlace1(left, top, w, h, toolbarY)`** (`:1542-1564`) — the strict
test. Rejects if `left < 0 || top < toolbarY || right > screenW || bottom >
screenH`; then rejects on any overlap with an existing window (the main
background window excepted — we have none, our viewport is not a window).
Overlap is the standard half-open test:
`right > w.left && w.left + w.width > left && bottom > w.top && w.top + w.height > top`.

**`IsGoodAutoPlace2`** (`:1578-1606`) — the lenient test, used only in pass 3.
Left may hang `width/4` off the left edge, and the window may start at most
`screenW - width/2` from the left (so up to half off the right). Top must be
`≥ toolbarY` and `≤ screenH - height/4`. Same overlap rejection.

**Four passes** (`:1617-1672`):

1. Top-left corner: `(0, toolbarY)` via `IsGoodAutoPlace1`.
2. For every existing window, **eight** candidate corners via `IsGoodAutoPlace1`,
   in upstream's exact order — right/left of the window at its top, below/above
   it at its left, right/left at its bottom-aligned top, then bottom/top with
   right-aligned left. Order matters: it is what makes windows tile rightward
   first.
3. For every existing window, **four** candidates via `IsGoodAutoPlace2`
   (right, left, below, above).
4. Fallback diagonal cascade from `(0, toolbarY)` stepping by
   `(closebox.width, max(closebox.height, charHeight + captiontext.Vertical()))`
   until the position collides with no window's exact top-left. Upstream's
   `goto restart` restarts the whole scan after each bump; ours is the same loop
   written as a `while (collides) { bump }`.

`toolbarY` is `GetMainViewTop()` (`window.cpp:2139`) = the main toolbar's bottom.
Ours reads the menubar's height. `GetMainViewBottom()` (`:2153`) = the status
bar's top; used by the dropdown (§4) and the tooltip (§5).

Placement is **pure** (screen rect + existing rects + size in, point out), so it
is unit-testable without a DOM.

---

## 3. Position + geometry persistence

Upstream persists per-*class* window prefs to `openttd.cfg` (`window_gui.h:181-194`
— `ini_key`, `pref_width`, `pref_height`, `pref_sticky`;
`WindowDesc::LoadFromConfig`/`SaveToConfig`). Our windows have no class registry,
so each opener passes a stable `persistKey` (e.g. `'transparency'`,
`'w-fin'`) — the same string `main.ts` already uses for its `openOnce` map, so
no new naming scheme.

Stored under `localStorage['ottd.windows']` as
`{ [key]: { x, y, w?, h?, sticky?, shaded? } }`. On open, a stored entry
overrides auto-placement (still clamped by §1.1's caption-visibility rule).
A corrupt or non-object entry is ignored and the key dropped — same failure
policy as V5's transparency masks. Windows without a `persistKey` (transient
error/land-info popups) never persist.

Geometry is saved on drag-end, resize-end, shade, and sticky toggle — not per
mouse-move.

### 3.1 Caption visibility — `EnsureVisibleCaption` (`window.cpp:2062-2087`)

After any move/resize/restore, the caption must stay reachable:

```
min_visible = caption height
nx = Clamp(nx, min_visible - caption.right, screenW - min_visible - caption.left)
ny = Clamp(ny, 0, screenH - min_visible)
```

then `PreventHiding` (`:2022-2053`) pushes it clear of the main toolbar (down)
and the status bar (up). We port the clamp exactly; `PreventHiding` reduces, for
our fixed full-width bars, to "keep `ny` outside `[0, toolbarY)` and
`(statusTop - min_visible, …]`", which is what we implement.

---

## 4. Dropdown popup

Upstream's dropdown is a **separate window** (`WC_DROPDOWN_MENU`,
`dropdown.cpp:60-70` desc) parented to the opener, closed on selection or focus
loss (`:141-146`). Ours is a `PixDropdown` owned by the manager and drawn last
(above every window), which is the same z-order outcome without a parent-pointer
graph.

**Sizing** — `GetDropDownListDimension` (`dropdown.cpp:379-390`):
`height = Σ item heights`, `width = max(item widths) + dropdowntext.Horizontal()`
(= +4). Then `UpdateSizeAndPosition` (`:170-215`):

```
widget.w = max(list.w + dropdownlist.Horizontal(), buttonRect.width)   // +2
widget.h = list.h + dropdownlist.Vertical()                            // +4
availBelow = max(mainViewBottom - buttonRect.bottom - 1, 0)
availAbove = max(buttonRect.top - 1 - mainViewTop, 0)
if (widget.h > availBelow && availAbove > availBelow) {
    fit(widget, list, availAbove); y = buttonRect.top - widget.h    // above
} else {
    fit(widget, list, availBelow); y = buttonRect.bottom + 1        // below
}
x = buttonRect.left
```

`FitAvailableHeight` (`:155-163`) crops to whole rows when the list does not fit:
`avgH = list.h / n`, `rows = max((avail - dropdownlist.Vertical()) / avgH, 1)`,
`h = rows·avgH + dropdownlist.Vertical()`, and the width drops the scrollbar
allowance back off (`w = max(list.w, w - scrollbarW)`). A scrollbar shows exactly
when `list.h > widget.h` (`:207`). When the popup is placed **above** and
scrolls, the scroll starts at the bottom (`:214`).

**Item hit-test** — `GetDropDownItem` (`:233-…`): the item rect is the items
widget shrunk by `dropdownlist` then by `dropdowntext` horizontally only; the row
is found by walking item heights against `y + scrollPos`. Disabled items are
selectable-looking but return no result (masked). Our items carry
`{ label, value, disabled? }` and a uniform row height, so the walk is
`floor((y - top)/rowH) + scrollRow`.

**Migration**: every cycling button in the codebase — the vehicle-list
sort/order/group/cargo controls (`main.ts` list `controls`), the autoreplace
sort + group cycler, the minimap mode cycler — becomes a dropdown. `ListControl`
grows an optional `items`/`selected` pair; when present, the button opens a
popup instead of advancing an index, and `onClick` is replaced by
`onSelect(value)`.

---

## 5. Tooltips

Upstream: hover for `gui.hover_delay_ms` (default **250 ms**, min 50, max 6000 —
`table/settings/gui_settings.ini:191-200`) fires `DispatchHoverEvent`
(`window.cpp:786-804`), which shows the widget's tooltip. With
`hover_delay_ms == 0`, right-click shows it instead (`:781`).

`TooltipsWindow::OnInitialPosition` (`misc_gui.cpp:622-641`):

```
scrTop = mainViewTop + 2 ; scrBot = mainViewBottom - 2
y = clamp(cursor.y + cursorHeight + 5, scrTop, scrBot)
if (y + h > scrBot) y = min(cursor.y - 5, scrBot) - h     // flip above
x = w >= screenW ? 0 : clamp(cursor.x - w/2, 0, screenW - w)
```

Sizing (`:643-656`): text width capped at 194 px, then `+ framerect.Horizontal()
+ fullbevel.Horizontal()` (= +6 each axis). Drawing (`:658-666`): black outer
fill, light-yellow interior inside the bevel, centred multi-line black text —
we keep the yellow-on-black convention so tooltips read as OpenTTD's.

The tooltip closes when the cursor leaves the window or the hover ends
(`:668-690`, `TCC_HOVER`). Tooltip text is registered per widget id via
`win.setTooltip(id, text)`; a window's chrome boxes carry built-in strings
("Close window", "Shade", "Default size", "Pin window", "Resize").

---

## 6. Retiring the HTML window system

`src/ui/windows.ts` (`WindowManager`) and the six windows `toolbar.ts` hosts on
it (Finances, Vehicles, Industries, Towns, Stations, Map) are the last consumers
of the second window stack (GAP_SCREENS.md:444). Five of them have pix
equivalents already reachable from the menubar; only **Map** (the smallmap, with
its mode cycler, legend and click-to-scroll) is HTML-only, so U1 ports it to the
pix engine — the map image itself stays a canvas blit, drawn in the window's
`postDraw` pass, which is what the pix engine's chart windows already do.

Deleted: `src/ui/windows.ts`, the window/table/badge/meter CSS in `theme.ts`
(`.ui-window`, `.win-*`, `.ottd-table`, `.ottd-badge`, `.ottd-meter`,
`.ottd-winfoot` and the `.win-body` scrollbar rule), and `toolbar.ts`'s six
`open*`/`render*` pairs. `toolbar.ts` keeps the **status bar** and the
pause/speed control state, which the menubar drives.

`.ottd-btn` / `.ottd-card` / `.ottd-veil` stay — `landing.ts` and the boot veil
still use them.

---

## 7. Acceptance

- Every window closes, shades, pins, resizes and restores from its chrome.
- A window opened with no stored position lands somewhere non-overlapping while
  screen space allows; the fallback cascade never stacks two windows exactly.
- Position/size/sticky/shaded round-trip across a reload for keyed windows.
- Every cycling button opens a dropdown listing its options with the current one
  marked; selecting applies it.
- Hovering a widget with a registered tooltip shows it after 250 ms, positioned
  by the upstream rule and flipped above the cursor near the bottom edge.
- No `src/ui/windows.ts` and no dead window CSS remain; typecheck + lint are
  clean after the deletions.
