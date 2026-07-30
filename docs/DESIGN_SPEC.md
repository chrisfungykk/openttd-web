# Design specification

Rewritten 2026-07-30 for Roadmap v4 (dual-tier visual identity + SOTA UI/UX). See `docs/superpowers/specs/2026-07-30-sota-uiux-design.md` for the full vision doc and grilled decisions.

## Direction

**Both visual tiers are polished and first-class**, switchable at any time:

1. **Retro tier (DEFAULT)** — classic OpenGFX 2D pixel-art sprites (DOS palette, company-colour/2CC remap) rendered as camera-facing billboards in the 3D world via an instanced-quad atlas pipeline (RUN V). This is the tier benchmarked directly against the openttd.org/screenshots gallery.
2. **Modern/3D tier** — low-poly PBR Three.js models, progressive fidelity toward realistic PBR in dedicated graphics passes (G0→G3).

Both tiers share the same world (sim state, iso camera, window/UI layer) — only the geometry renderer swaps. The toggle lives on the landing screen (`landing.ts`, retro pre-selected) and in-game (existing `R` hotkey, extended to a proper toolbar toggle in V1a).

## Camera

Implemented in `src/render/camera.ts` (`OrbitIsoCamera`). Presentation-layer only — no `src/sim` coupling. Shared unchanged by both visual tiers.

- **Orbit perspective camera** with target-relative spherical pose: `azimuth`, `polar` (pitch), `distance`, and a pan `target`.
- **Iso lock** preset (default): the classic OpenTTD 45° reading — `azimuth = 45°`, fixed iso elevation (`atan(√2)`), pan/zoom stay live. `I` toggles between iso lock and free orbit; any manual orbit drops the lock.
- **Free orbit** drag mapping: **middle mouse**, **right mouse**, or **Ctrl+left** rotate; **plain left** pans. Middle-button `preventDefault()` suppresses the Windows autoscroll cursor. WASD / arrows also pan.
- **90° snap rotation** (`Q` CCW / `E` CW, plus toolbar ⟲ / ⟳): steps the azimuth to the next point on the `45° + k·90°` iso grid, eased ~200 ms (exponential, dt-based). The step math is the pure `nearestSnapAzimuth(current, dir)` — stable across the 2π wrap, unit-tested.
- **Bounds** via `setLimits(minD, maxD, maxX, maxZ)` (main.ts sets `8 … 1.6× map` zoom, pan clamped to the map extent): zoom stops at both ends, the pan target can't leave the map, and pitch is clamped to `[0.15, π/2 − 0.05]` on every path so the camera never dips under the ground or flips.
- Toolbar camera group: ⟲ rotate-left (Q), ◇ reset-to-iso (I), ⟳ rotate-right (E).
- Zoom range from map overview to single-tile detail; touch pinch-zoom added in U8.

## Graphics passes

| Pass | Tier | When | Content |
|---|---|---|---|
| **V1a-V5** | Retro | RUN V (this run) | Atlas + instanced-quad sprite pipeline, DOS palette + 2CC remap, full sprite coverage (infra/vehicles/industries/water), in-world labels, effects/motion, transparency toolbar, benchmark harness |
| G0 | Modern | P1 (shipped) | Terrain look v1: heightmap mesh, climate ground textures, water plane, sky, sun light |
| G1 | Modern | after P6 (shipped) | First beauty pass: real train/station/town models, lighting tune, shadows |
| G2 | Modern | P12 (shipped) | Lighting/shadow upgrade, asset upgrades, material consistency sweep |
| V3/V4 | Modern | RUN V | Livery hook wired (`InstancePool.setColorAt`), per-climate ground textures/snowline/toyland pass |
| G3 | Modern | P18 (deferred) | SOTA: post-processing (SSAO, bloom, AA), day-night + seasons toggles, water/shore shaders, LOD |

**Rule unchanged: each content phase ships real models/sprites from asset packs at its introduction — no placeholder cubes past that phase's gate.**

## Asset pipeline & style guide

- **Modern tier**: Kenney (trains/city/roads/industry kits), Quaternius, Poly Pizza (CC0), curated Sketchfab CC0/CC-BY. Every download logged in `assets/ATTRIBUTION.md`.
- **Retro tier**: OpenGFX base set (GPL-2.0, `public/assets/opengfx/`, see PROVENANCE.md) via `grf_assets.ts`'s container-v2 parser; NewGRF-provided sprites layer on top from P2.
- **Style guide**: limited palette per climate, unified world scale (1 tile = 1 unit), consistent low-poly density within a modern-tier pass, no mixing of realism levels inside one scene pass; retro tier stays pixel-exact (nearest filtering, no anti-aliasing on sprites) regardless of graphics pass.
- Modern-tier formats: glTF/GLB only; Draco/meshopt compression at build time when needed.

## UI

**Modernize freely** — capability parity with upstream's window set, not literal layout/widget parity.

- Pix-engine (`src/ui/pix/*`, spec `30-widgets.md`) is the single window system (Window System 2.0, U1): close/resize/sticky/pin, dropdown popups, rich tooltips, position persistence. The legacy dead HTML-window branch is removed in U1.
- Toolbar mirrors upstream main toolbar ordering (menubar_model); minimap as canvas widget with upstream view modes including LINKSTATS (S2).
- Skin: transit-console theme (`theme.ts`) — deep-slate + railway-signal-accent, Chakra Petch display / IBM Plex Mono data / IBM Plex Sans body. Single design language across both visual tiers and every window.
- **SOTA additions** (no upstream equivalent): command palette (Ctrl+K, U2), remappable hotkey registry (U2), touch/responsive input (U8), onboarding + empty states (U7).
- Localization: English-only: full upstream string architecture was descoped in favor of the SOTA UX planks (locked decision #3).

## QA benchmark method

- 5-8 saved game scenes chosen to mirror iconic openttd.org/screenshots compositions (mixed rail junction, town + industry cluster, coastal dock + canal, mountain pass, seasonal variant). Built and saved in V5 (`tools/benchmark-scenes/`).
- Every RUN V phase gate runs `gstack /browse` headless against the relevant scene(s) and saves a screenshot for before/after comparison, in addition to the standard `typecheck · lint · test · determinism · build` gate.

## Climates

All four upstream climates (temperate, arctic, tropic, toyland) with per-climate terrain texture sets (modern tier, V4), tree sets, house sets, vehicle rosters — sim-side already ported; visual coverage completes across both tiers in RUN V.
