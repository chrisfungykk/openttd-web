# OpenTTD Web

A faithful, from-scratch **TypeScript reimplementation of OpenTTD** that runs natively in the browser — no Emscripten, no WASM compile of the C++ binary. The simulation core is ported subsystem-by-subsystem from the [OpenTTD](https://github.com/OpenTTD/OpenTTD) source (pinned at 15.3) for exact gameplay fidelity, while the presentation layer is rebuilt in 3D with Three.js: PBR materials, orbitable camera with isometric lock, progressive asset fidelity.

> **Status: Phase 0 (Foundation) — scaffold, determinism core, CI.** Not yet a game.

This is a study project: the goal is to learn, document, and demonstrate how a full C++ game of OpenTTD's scale can be faithfully ported to the modern web platform.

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
npm run dev        # dev server
npm test           # test suite (oracle fixtures + determinism)
npm run typecheck  # tsc strict
npm run lint       # eslint incl. sim-boundary determinism rules
npm run build      # production build
```

The upstream reference sources are cloned locally (gitignored):

```bash
git clone --depth 1 --branch 15.3 https://github.com/OpenTTD/OpenTTD.git ref/openttd
git clone --depth 1 --branch v26.05 https://github.com/OpenLoco/OpenLoco.git ref/openloco
```

## License & provenance

**GPL-2.0-only** — this is a derivative work of OpenTTD (formulas, tables, and algorithms ported from GPLv2 source). Every ported subsystem is logged in [PROVENANCE.md](PROVENANCE.md) with upstream `file:line` citations against the pinned commit. 3D assets are separately attributed in `assets/ATTRIBUTION.md` (CC0/CC-BY packs).

OpenTTD is © its authors; this project is unaffiliated with the OpenTTD team.
