# OpenTTD Web

A faithful, from-scratch **TypeScript reimplementation of OpenTTD** that runs natively in the browser — no Emscripten, no WASM compile of the C++ binary. The simulation core is ported subsystem-by-subsystem from the [OpenTTD](https://github.com/OpenTTD/OpenTTD) source (pinned at 15.3) for exact gameplay fidelity. The presentation layer is **dual-tier**: a retro tier renders the classic OpenGFX pixel-art sprites (DOS palette, company-colour remap) as an instanced-quad billboard world, and a modern tier renders the same world in 3D with Three.js (PBR materials, orbitable camera with isometric lock, progressive asset fidelity). Both tiers share one sim and one window/UI layer; switch anytime from the landing screen or in-game.

> **Status: playable, presentation-layer SOTA push underway.** All 19 original phases (P0–P18) plus a Builds-Parity run (Track U/B/W/T) are shipped. **958 tests green** (oracle fixtures + byte-identical determinism replay), 84 sim commands, save format v7. A new game generates a TGP world, you lay rail/road/water, run trains/road-vehicles/ships/aircraft, wire signals, serve towns and industries, and watch a deterministic economy tick. **Roadmap v4** (`docs/ROADMAP.md`) is the active plan: full OpenTTD function coverage + SOTA UI/UX (window system 2.0, command palette, touch/responsive), benchmarked against the openttd.org screenshot gallery.

This is a study project: the goal is to learn, document, and demonstrate how a full C++ game of OpenTTD's scale can be faithfully ported to the modern web platform.

## Playing

`npm run dev`, open the local URL, and click **Generate world** (or **Quick start**). Controls:

- **Drag** to orbit (middle / right / Ctrl+left mouse), **left-drag / WASD / arrows** to pan, **wheel** to zoom (bounded).
- **Q / E** rotate the view 90°, **I** resets to isometric (also the ⟲ ◇ ⟳ toolbar buttons).
- **5** builds a demo rail line; **1–4** rail, **T/G** raise/lower, **B** tree, **X** clear at the cursor.
- **Space** pause, **1×/2×/4×** speed on the toolbar, **P** performance HUD, **O** bloom, **Ctrl+S** save.
- **6** plants one of every entity (dock/ship/airport/aircraft/industries/tram/crossing) at map centre for a look.
- **R** toggles the **modern 3D tier** on/off — **retro sprite mode is the default** (classic OpenGFX pixel-art billboards, unbounded map coverage, company-colour remap). Run `node tools/fetch-assets.mjs` first to download the freely-licensed OpenGFX base set into `public/assets/opengfx/`; the landing screen also offers the tier toggle before a game starts.
- Toolbar windows: Finances, Vehicles, Stations, Industries, Towns, Map. Map sizes 64²–256² (512² pending a real-GPU perf pass).

## Why this is different

Every existing "OpenTTD in the browser" is the C++ engine compiled to WASM, locked to the original 2D sprite renderer. This project reimplements the mechanics natively in TypeScript — which makes the renderer free to be modern (3D, PBR, WebGPU) while the simulation math stays exact (same RNG sequences, same payment formulas, same pathfinder costs; ambition: same seed ⇒ same map as native OpenTTD).

## Architecture

| Layer | Path | What |
|---|---|---|
| Simulation | `src/sim/` | Headless deterministic core. Integer-only, exact upstream ports, command-pattern mutation. No DOM/rendering imports (lint-enforced). |
| Renderer | `src/render/` | Three.js — WebGPU with WebGL2 fallback, chunked terrain, instanced vehicles/buildings, PBR. |
| UI | `src/ui/` | HTML/CSS overlay reproducing OpenTTD's window set. |
| App shell | `src/app/` | Vite app, fixed-timestep game loop (27 ms/tick), input, camera. |
| Multiplayer | `src/net/`, `server/` | (Phase 16) WebSocket lockstep; Node dedicated server reusing `src/sim`. |

See [docs/TECH_SPEC.md](docs/TECH_SPEC.md) and [docs/ROADMAP.md](docs/ROADMAP.md) for the full 19-phase plan — from terrain (P1) through trains (P4), the first profit loop (P6), NewGRF (P14), AI scripting (P15), multiplayer (P16), to SOTA graphics and ship (P18).

## Development

```bash
npm install
npm run dev          # dev server
npm test             # full suite (oracle fixtures + determinism) — 958 tests
npm run determinism  # determinism replay suite only
npm run typecheck    # tsc strict
npm run lint         # eslint incl. sim-boundary determinism rules
npm run build        # production build
```

The upstream reference sources are cloned locally (gitignored):

```bash
git clone --depth 1 --branch 15.3 https://github.com/OpenTTD/OpenTTD.git ref/openttd
git clone --depth 1 --branch v26.05 https://github.com/OpenLoco/OpenLoco.git ref/openloco
```

## License & provenance

**GPL-2.0-only** — this is a derivative work of OpenTTD (formulas, tables, and algorithms ported from GPLv2 source). Every ported subsystem is logged in [PROVENANCE.md](PROVENANCE.md) with upstream `file:line` citations against the pinned commit. 3D assets are separately attributed in `assets/ATTRIBUTION.md` (CC0/CC-BY packs).

OpenTTD is © its authors; this project is unaffiliated with the OpenTTD team.
