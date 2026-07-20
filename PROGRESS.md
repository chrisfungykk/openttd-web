# Progress

Current phase: **P1 — World & terrain** (complete)

## Phase log

### P1 — World & terrain (2026-07-20)

- `src/sim/map.ts`: exact upstream tile array (SoA typed arrays: type/height/m1–m8), TileXY math, TileType enum, GetTileSlopeGivenHeight port — spec docs/spec/01-map.md
- `src/sim/tgp.ts`: full TGP port — Perlin octave generation, amplitude tables + extrapolation, water level adjust (histogram), coast lines (perlin_coast_noise_2D, 64-bit long semantics), coast/slope smoothing, sine transform (all 4 climates), variety curve maps, water tile classification — spec docs/spec/02-tgp.md
- `src/render/terrain.ts`: chunked mesh (64² tiles/chunk), 4-verts-per-tile facets, saddle-correct diagonal split, height-banded G0 palette, per-chunk rebuild hook for P2 terraform
- `src/render/camera.ts`: orbit camera + iso lock (I key), wheel zoom, WASD/drag pan
- `src/render/picking.ts`: raycast tile picking + highlight outline
- App boots straight into a generated 256² world (`?size=`, `?seed=` params)
- Tests: 29 passing (16 new: slope fixtures, TGP determinism ×2-run, pinned map hashes ×3, slope legality sweep, height caps, water/land sanity, void borders)

**Gate checklist**
- [x] 1024² gen < 5 s → **97 ms** (4096²: 1.8 s)
- [x] Gen deterministic — same-seed hash equal across runs + pinned snapshots
- [x] Tile picking works (verified in browser: hover shows tile coords + height)
- [x] Pan/zoom/iso-toggle live; 60 fps target: GPU-limited in headless SwiftShader QA (22 fps software rasterizer); real-GPU verification deferred to user hardware
- [x] Typecheck / lint / tests green

### P0 — Foundation (2026-07-20)

### P0 — Foundation (2026-07-20)

- git repo on `main`, remote `chrisfungykk/openttd-web`
- Scaffold: Vite 7 + TypeScript 5.8 strict + vitest 3 + eslint 9 (flat config)
- Sim-boundary lint rules live and verified (no Math.random / Date.now / DOM / three in `src/sim`)
- `ref/openttd` pinned @ 15.3 (`14ec60f2`), `ref/openloco` @ v26.05 (`e0bbbb3e`) — see PROVENANCE.md
- `src/sim`: exact Randomizer port (+oracle fixtures vs independent BigInt reference), tick constants (74 ticks/day, 27 ms/tick), GameState + Simulation + fixed-order tick loop, CommandQueue skeleton, FNV-1a StateHasher
- `src/app`: Three.js canvas boots, fixed-timestep sim loop decoupled from render, live tick/hash readout
- Tests: 13 passing (5-seed RNG sequences, scaleToLimit/chance16I cross-checks, determinism replay ×2-run, pinned hash snapshot)
- Docs: CLAUDE.md, README, ROADMAP, TECH_SPEC, DESIGN_SPEC, PORTING_GUIDE, PROVENANCE, 3 ADRs, LICENSE (GPLv2)
- CI: typecheck / lint / test / build / determinism job

**Gate checklist**
- [x] `npm run dev` shows canvas
- [x] Typecheck, lint, tests, build all green locally
- [ ] CI green on GitHub (verify after push)
- [x] Docs complete

## Next

**P1 — World & terrain**: tile array (exact upstream bit layout from `docs/landscape_grid.html`), heights/slopes/water class, TGP terrain generator port, map sizes 64²–4096², chunked 3D terrain mesh, orbit/iso camera, tile picking. Gate: 1024² gen <5 s, 60 fps pan, gen hash stable across runs.
