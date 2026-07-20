# Design specification

## Direction

OpenTTD's mechanics with a modern 3D presentation. Not a retro pixel port — the 2D sprites stay in upstream; this project renders the same world in 3D. Progressive fidelity: start stylized low-poly, upgrade toward realistic PBR in dedicated graphics passes (G0→G3).

## Camera

- Orbitable perspective camera: rotate, tilt, zoom, pan.
- **Isometric lock** preset: fixed 45°-style angle + orthographic-feel framing for the classic OpenTTD reading of the world. One keypress toggles between free orbit and iso lock.
- Zoom range from whole-map overview to single-tile detail; smooth LOD transitions (P18).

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
