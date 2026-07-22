# Status — Builds-Parity run (active, started 2026-07-22)

Repo at **v0.30.2-p13d**. Sim mechanics backlog largely cleared; **construction is the weakest subsystem** — every build command is single-tile, building is keyboard-only (hover-tile + T/G/B/X/1-4), no mouse building, no build toolbars, no drag, no ghost/cost/error feedback, demolish limited to grass/trees, ~15 upstream windows missing.

**This run replaces timetables** with a multi-phase builds-parity push (design: `docs/superpowers/specs/2026-07-22-builds-parity-design.md`; plan: `docs/superpowers/plans/2026-07-22-builds-parity-track-u.md`; roadmap: `docs/ROADMAP.md` §Roadmap v3).

Run mode: multi-phase single run, non-stop; full gate (typecheck/lint/test/determinism/build + tag + push) at MAJOR release boundaries; lighter checks between. Scope: push Track U → B → W → T as far as gates allow.

## Progress

**Track U COMPLETE (2026-07-22, v0.31.0-u2a … v0.31.3-u2d) — game fully mouse-buildable.** Rail, road, terraform, water, air all placeable by mouse through the tool FSM with a green/red ghost + cost estimate + error window, on a faithful NWidget pixel widget engine. 476 tests green, determinism byte-identical across the whole track (all app/UI, no `src/sim` touch), CDP smoke builds rail (Clear→Railway) + road (Clear→Road) with zero JS errors. Also fixed a pre-existing repo-wide breakage: `render/postfx.ts` used the absent `THREE.RenderPipeline` (installed three is 0.178 → `PostProcessing`), which had been aborting `startGame` at tick 0 and breaking `npm run build`; now resolves either class + degrades gracefully.

## Tracks — builds-parity run essentially COMPLETE (514 tests, all pushed CI-green)

- **Track U (UI-first) — ✅ DONE** (v0.31.0…3-u2): pixel widget engine + tool-FSM + rail/road/land/water/air toolbars. **Game fully mouse-buildable.**
- **Track B (sim build depth) — ✅ DONE** (v0.31.4-b1 … v0.32.0-b7): B1 drag-build · B2 generic demolish · B3 drive-through stops + one-way roads · B4 station join+spread+waypoints+buoys · B5 road/tram bridges+tunnels · B6 land purchase+signs · B7 airport layouts+FSM depth.
- **Track W (window parity) — ✅ DONE** (v0.32.1-w): W1 news · W2 settings/save · W3 finances · W4 subsidies/company(+HQ) · W6 help. **W5 (minimap view-modes + extra viewports) deferred** — render-layer work; base HTML minimap already renders.
- **Track T (town builds) — ✅ DONE** (v0.32.2-t): T5 grid road layouts · T6 multi-tile houses (both opt-in). **T7 (town growth bridges) deferred** — needs `TunnelBridgeBuilder` in `TownManager`.

**Remaining deferrals:** W5 minimap view-modes, T7 town growth bridges — both documented in `docs/ROADMAP.md`; each a small follow-up best done as its own change.

## Architecture anchors

- Pixel engine `src/ui/pix/` — canvas overlay, faithful NWidget layout; **pure `layout.ts` unit-tested**, browser-tier `draw.ts`/`canvas.ts` smoke-tested. Presentation-only (lint-enforced).
- Tool FSM `src/app/tools/` — **pure `place.ts` tile-geometry unit-tested**; ghost + cost reuse the sim's `execute=false` builder dry-run (`{ok,cost,error?}`).
- Coexists with the existing HTML toolbar/windows/landing.
- Determinism: Track U is pure UI (no hashed state → snapshot byte-identical); Track B/W/T sim additions stay opt-in / guarded-hash.

## Deferred (owner/asset/GPU-gated, unchanged)

Real `.grf`/MIDI assets, WebGPU node-material migration, 512²/4096² real-GPU pass, GitHub Pages deploy, RV/ship/aircraft timetables, rivers/aqueducts, localization framework.
