# 46 — Transparency options + zoom detail rules (V5)

Upstream pin: OpenTTD 15.3, commit `14ec60f2` (see PROVENANCE.md).

Sources:

- `src/transparency.h` — the `TransparencyOption` enum, the three bit masks and
  every predicate/mutator (`IsTransparencySet`, `IsInvisibilitySet`,
  `ToggleTransparency`, `ToggleInvisibility`,
  `ToggleInvisibilityWithTransparency`, `ToggleTransparencyLock`,
  `ResetRestoreAllTransparency`).
- `src/transparency_gui.cpp` — the toolbar window: 9 image buttons, the
  invisibility strip below them, ctrl-click = lock, the lock sprite overlay.
- `src/main_gui.cpp:500-518` — the hotkeys.
- `src/openttd.h:45-52` — `DisplayOptions` (`_display_opt`), the *other* draw
  switch this phase touches for name labels.
- `src/zoom_type.h:20-46` — `ZoomLevel`, and the two LOD thresholds
  `ZoomLevel::Detail` and `ZoomLevel::TextEffect`.
- Draw-site behaviour: `town_cmd.cpp:288-296`, `tree_cmd.cpp:644`,
  `industry_cmd.cpp:372-381`, `rail_cmd.cpp:2452`, `road_cmd.cpp:1670,1687-1695`,
  `tunnelbridge_cmd.cpp:1194,1671-1711`, `elrail.cpp:256-560`,
  `texteff.cpp:120-124`, `viewport.cpp:1448-1522`, `sprite.cpp:45-62`.

---

## 1. The three bit masks

`transparency.h:23-42`. One `uint` per mask, one bit per option:

```
TO_SIGNS      = 0   signs, station/town/waypoint name plates
TO_TREES      = 1   trees
TO_HOUSES     = 2   town buildings
TO_INDUSTRIES = 3   industries
TO_BUILDINGS  = 4   company buildings — depots, stations, HQ
TO_BRIDGES    = 5   bridges
TO_STRUCTURES = 6   other objects (transmitters, lighthouses)
TO_CATENARY   = 7   catenary
TO_TEXT       = 8   loading and cost/income text
TO_END        = 9
```

- `_transparency_opt` — drawn see-through.
- `_invisibility_opt` — drawn not at all, **but only where `_transparency_opt`
  also has the bit** (`IsInvisibilitySet` is `HasBit(_transparency_opt &
  _invisibility_opt, to)`, `transparency.h:63`). So the effective per-layer mode
  is a 3-state ladder:

  | `opt` | `invis` | mode |
  |---|---|---|
  | 0 | – | solid |
  | 1 | 0 | transparent |
  | 1 | 1 | invisible |

- `_transparency_lock` — bits the `X` key may not flip.

`ResetRestoreAllTransparency` (`transparency.h:115-124`): if **no** non-locked
option is set, set all non-locked ones; otherwise clear all non-locked ones
(`_transparency_opt &= _transparency_lock`). It is a toggle-all, not a clear-all.

`ToggleInvisibilityWithTransparency` (`transparency.h:93-102`) moves both bits
together: if currently invisible, clear both; else set both. That is what the
ctrl+shift hotkeys use — never the bare `ToggleInvisibility`, which the GUI's
invisibility strip uses.

## 2. Hotkeys (`main_gui.cpp:500-518`)

```
Ctrl+1..9         toggle transparency  TO_SIGNS..TO_TEXT
Ctrl+Shift+1..8   toggle invisibility  TO_SIGNS..TO_CATENARY  (no TO_TEXT)
Ctrl+X            open the transparency toolbar
X                 ResetRestoreAllTransparency
```

`TO_TEXT` has no invisibility button (`transparency_gui.cpp:62`) and no
invisibility hotkey — text is either drawn or not.

## 3. The toolbar window (`transparency_gui.cpp:129-150`)

One row of 9 `WWT_IMGBTN`s (lowered when that option's transparency is set,
`OnInvalidateData`, line 124), each showing a lock sprite in its top-left corner
when the lock bit is set (line 56). Below them one full-width panel
(`WID_TT_BUTTONS`) drawn as 9 sub-bevels — lowered where the *invisibility* bit
is set (line 66), with the `TO_TEXT` column skipped (line 62).

Click routing (line 73-105): ctrl-click on a button toggles the **lock**;
plain click toggles **transparency**; a click in the invisibility strip toggles
the invisibility bit for whichever button column it fell under.

## 4. Draw-site semantics — what each option actually hides

The pattern at every gated draw site is the same, and it matters for us because
our two tiers draw a tile as *(ground piece, structure piece)*:

```c
DrawGroundSprite(...);                       // always drawn
if (IsInvisibilitySet(TO_x)) return;         // structure suppressed entirely
AddSortableSpriteToDraw(..., IsTransparencySet(TO_x));   // structure see-through
```

(`town_cmd.cpp:285-295` houses, `industry_cmd.cpp:369-380` industries;
`tree_cmd.cpp:637-644` draws the tree tile's ground then returns before the tree
list.) **The ground stays in all three modes** — only the thing standing on it
changes. Track and plain road are not in the `TO_*` list at all and are never
hidden; road *decoration* is (`road_cmd.cpp:1687-1695`: roadside trees answer to
`TO_TREES`, street lights to `TO_HOUSES`).

Per-option consumers:

| option | upstream draw sites | our layers |
|---|---|---|
| `TO_SIGNS` | `viewport.cpp:1451,1521,2298-2300` | `LabelsOverlay` name plates |
| `TO_TREES` | `tree_cmd.cpp:644,696`; `road_cmd.cpp:1687,1692` | 3D `TreeRenderer`; retro tree billboards |
| `TO_HOUSES` | `town_cmd.cpp:288-295`; `road_cmd.cpp:1688,1695` (street lights) | 3D `HouseRenderer`; retro house billboards |
| `TO_INDUSTRIES` | `industry_cmd.cpp:372-380` | 3D `IndustryRenderer`; retro industry billboards |
| `TO_BUILDINGS` | `rail_cmd.cpp:2452-2529` (depots, station buildings) | rail depot + station platform, road depot + bay stop, dock/airport structures; retro depot/station pieces |
| `TO_BRIDGES` | `tunnelbridge_cmd.cpp:1194,1671-1711`; `elrail.cpp:441` | 3D bridge decks/ramps; retro bridge ramp pieces |
| `TO_STRUCTURES` | `object_cmd.cpp:480-482` | no consumer yet — generic objects are RUN S6 |
| `TO_CATENARY` | `elrail.cpp:256-560`; `road_cmd.cpp:1369-1433` | 3D catenary masts/wires (retro draws no catenary) |
| `TO_TEXT` | `texteff.cpp:120-121` | floating cost/income text |

Tunnel portals are *not* bridges for this purpose — they carry no
`IsTransparencySet` call.

## 5. Rendering the three modes in our tiers

Upstream's "transparent" is a palette remap to `PALETTE_TO_TRANSPARENT` in the
blitter. We have no blitter; both tiers use the closest equivalent:

- **invisible** — the layer's group is hidden (`Object3D.visible = false`).
- **transparent** — the layer's materials go `transparent: true`, `opacity`
  `TRANSPARENT_OPACITY = 0.35`, `depthWrite: false` (so a see-through building
  doesn't occlude what's behind it, matching the upstream read).
- **solid** — materials restored to their authored values.

Constraint this imposes: **a material may not be shared across two layers with
different options.** `rail.ts` previously drew bridge decks and rail-station
platforms from one `deckMat`; V5 splits them (`bridgeMat`). Retro materials are
already per-mesh.

The retro tier's mesh partition changes from `(atlas page × kind)` to
`(atlas page × kind × option)`, so an option maps to a whole-mesh visibility or
opacity write with no per-instance work. Ground pieces carry option `null` and
land in the always-solid bucket, which is exactly §4's rule.

## 6. Zoom level and the two LOD thresholds

`zoom_type.h:20-46`:

```
In4x = 0, In2x = 1, Normal = 2, Out2x = 3, Out4x = 4, Out8x = 5
Detail     = Out2x   // at or below this, fine detail is drawn
TextEffect = Out2x   // above this, text effects are not drawn
```

Consumers we port:

- `road_cmd.cpp:1670` — road works / decoration draw only when
  `_cur_dpi->zoom <= ZoomLevel::Detail` **and** `DO_FULL_DETAIL` is set.
- `texteff.cpp:120-124` — a text effect is skipped when
  `zoom > ZoomLevel::TextEffect`, and drawn in the *small* font when
  `zoom >= ZoomLevel::TextEffect`.
- `viewport.cpp:1513,2272` — name plates switch to their small variant at
  `zoom >= ZoomLevel::Out4x`.

Our camera is a continuous orbit distance, not a discrete zoom step, so V5 maps
distance onto the upstream ladder: each `ZoomLevel` step is a factor of 2 in
scale, so

```
zoomLevelFor(distance) = clamp(Normal + round(log2(distance / NORMAL_DISTANCE)), In4x, Out8x)
```

with `NORMAL_DISTANCE = 60` — the camera's own default distance
(`camera.ts:46`), i.e. the app's launch view is `ZoomLevel::Normal` by
definition. The predicates (`showsDetail`, `showsTextEffect`, `usesSmallSigns`)
are then the literal upstream comparisons.

## 7. `_display_opt` (`openttd.h:45-52`)

The second, older draw switch. V5 ports the four label-related bits, which the
View menu already half-implemented as one blanket "Name labels" toggle:

```
DO_SHOW_TOWN_NAMES = 0, DO_SHOW_STATION_NAMES = 1, DO_SHOW_SIGNS = 2,
DO_FULL_ANIMATION = 3, DO_FULL_DETAIL = 5, DO_SHOW_WAYPOINT_NAMES = 6,
DO_SHOW_COMPETITOR_SIGNS = 7
```

`viewport.cpp:1448-1452` gates each label kind on its own bit, and signs
additionally on `!IsInvisibilitySet(TO_SIGNS)`. `DO_FULL_DETAIL` joins the zoom
test at `road_cmd.cpp:1670`. `DO_FULL_ANIMATION` (palette animation) has no
analogue here and is not ported.

## 8. Persistence

Upstream stores all three masks in the client config. We persist them to
`localStorage` under `ottd.transparency` (`opt`/`lock`/`invis`) plus
`ottd.displayOpt`; a corrupt or absent entry falls back to all-zero (everything
solid, all labels shown), which is upstream's default.

## 9. Benchmark scenes + screenshot QA harness

Not upstream — our own gate. `tools/benchmark-scenes/scenes.mjs` declares the
saved scenes as *generator descriptors* (seed, size, landscape, tier, an
optional in-page setup script) rather than binary saves, so a scene stays valid
across save-format bumps and costs nothing in the repo. `tools/qa-screenshots.mjs`
drives headless Chrome over each scene via the URL parameters added in
`main.ts` (`?autostart=1&seed=…&size=…&landscape=…&tier=…`), waits for the
render loop, and writes one PNG per scene to `tools/benchmark-scenes/out/`,
reporting console errors as a non-zero exit — the same contract as
`tools/smoke.mjs`, which it does not replace.
