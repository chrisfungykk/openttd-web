# 43 — In-world labels (V2)

Upstream pin: OpenTTD 15.3 `14ec60f2` (see PROVENANCE.md).

Upstream draws viewport "signs" — town/station/waypoint/sign name plates — in
`viewport.cpp` (`ViewportAddTownNames` / `AddStation` / `AddSigns` /
`AddWaypoints`, sign kdtree) and floating +cost/−cost text as
`TextEffect`s (`texteff.cpp`, `ShowCostOrIncomeAnimation` `misc_gui.cpp:XXX`
behaviour). **Behaviour reference only** — we render HTML/CSS overlay labels
above the three.js canvas, per the Roadmap v4 V2 card; no blitter text.

## Anchors (what upstream labels, and where)

| Kind | Anchor | Cite (behaviour) |
|---|---|---|
| Town name (+population) | town's `xy` tile, `STR_VIEWPORT_TOWN_LABEL` "name (pop)" | `town_gui.cpp` viewport label |
| Station name | `signTile` (north-most platform tile) | `viewport.cpp` AddStation |
| Waypoint / buoy name | waypoint tile | `viewport.cpp` AddWaypoints |
| Player sign | sign tile, free text | `viewport.cpp` AddSigns |
| Cost/income float | command's target tile, rises + fades ~2s | `texteff.cpp` TextEffect MODE_RISING |

## Our design

- `src/render/labels.ts` (pure math, vitest-covered): `projectToScreen(camera,
  x, y, z, w, h)` → `{sx, sy, visible}` (world → NDC → CSS px; `visible` false
  when behind the camera / outside frustum margin), plus `LabelSource` builders
  that walk sim state and emit `{key, kind, text, x, y, z}` world-anchored
  entries (towns w/ population, stations, waypoints incl. buoys, signs).
- `src/ui/labels_overlay.ts` (DOM): one absolutely-positioned layer under the
  pix canvas; reuses a keyed pool of `<div>`s (no per-frame churn); per-kind CSS
  (town = white on dark pill, station = accent border, sign = italic);
  `update(camera)` each frame repositions; hidden entirely in far-LOD.
  Click-to-locate: clicking a label centers the camera (`cam.centerOn`).
- Floating cost text: `spawnFloat(text, tile)` — divs animated via CSS
  transition (translateY + opacity over 2s), removed on transitionend. Wired
  where the tool controller already computes cost feedback.
- Sign list window (`window_signs.ts`) already exists; labels give it
  click-to-locate parity from the world side.

Determinism: pure presentation, zero sim writes.
