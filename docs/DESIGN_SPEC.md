# Design specification

## Direction

OpenTTD's mechanics with a modern 3D presentation. Not a retro pixel port — the 2D sprites stay in upstream; this project renders the same world in 3D. Progressive fidelity: start stylized low-poly, upgrade toward realistic PBR in dedicated graphics passes (G0→G3).

## Camera

Implemented in `src/render/camera.ts` (`OrbitIsoCamera`). Presentation-layer only — no `src/sim` coupling.

- **Orbit perspective camera** with target-relative spherical pose: `azimuth`, `polar` (pitch), `distance`, and a pan `target`.
- **Iso lock** preset (default): the classic OpenTTD 45° reading — `azimuth = 45°`, fixed iso elevation (`atan(√2)`), pan/zoom stay live. `I` toggles between iso lock and free orbit; any manual orbit drops the lock.
- **Free orbit** drag mapping: **middle mouse**, **right mouse**, or **Ctrl+left** rotate; **plain left** pans. Middle-button `preventDefault()` suppresses the Windows autoscroll cursor. WASD / arrows also pan.
- **90° snap rotation** (`Q` CCW / `E` CW, plus toolbar ⟲ / ⟳): steps the azimuth to the next point on the `45° + k·90°` iso grid, eased ~200 ms (exponential, dt-based). The step math is the pure `nearestSnapAzimuth(current, dir)` — stable across the 2π wrap, unit-tested.
- **Bounds** via `setLimits(minD, maxD, maxX, maxZ)` (main.ts sets `8 … 1.6× map` zoom, pan clamped to the map extent): zoom stops at both ends, the pan target can't leave the map, and pitch is clamped to `[0.15, π/2 − 0.05]` on every path so the camera never dips under the ground or flips.
- Toolbar camera group: ⟲ rotate-left (Q), ◇ reset-to-iso (I), ⟳ rotate-right (E).
- Zoom range from map overview to single-tile detail; smooth LOD transitions remain P18.

## Graphics passes

| Pass | When | Content |
|---|---|---|
| G0 | P1 | Terrain look v1: heightmap mesh, climate ground textures, water plane, sky, sun light |
| G1 | after P6 | First beauty pass: real train/station/town models, lighting tune, shadows |
| G2 | P12 | Lighting/shadow upgrade, asset upgrades, material consistency sweep |
| G3 | P18 | SOTA: post-processing (SSAO, bloom, AA), day-night + seasons toggles, water/shore shaders, LOD |

**Rule: each content phase ships real models from asset packs at its introduction — no placeholder cubes past that phase's gate.**

## Asset pipeline & style guide

- Sources: Kenney (trains/city/roads/industry kits), Quaternius, Poly Pizza (CC0), curated Sketchfab CC0/CC-BY.
- Every download logged in `assets/ATTRIBUTION.md` (source URL, license, author).
- **Style guide**: limited palette per climate, unified world scale (1 tile = 1 unit), consistent low-poly density within a pass, no mixing of realism levels inside one scene pass.
- Formats: glTF/GLB only; Draco/meshopt compression at build time when needed.

## UI

- HTML/CSS overlay windows reproducing OpenTTD's window set — not canvas-drawn. Draggable, stackable, pinnable, matching upstream window behavior and layout logic.
- Toolbar mirrors upstream main toolbar ordering; minimap as canvas widget with upstream view modes (P12).
- Skin: clean modern flat with OpenTTD's structure and iconography recognizable; light/dark later.
- Localization framework from P12 (upstream string architecture; English complete first).

## Climates

All four upstream climates (temperate, arctic, tropic, toyland) with per-climate terrain texture sets, tree sets, house sets, vehicle rosters — introduced with their subsystems.
