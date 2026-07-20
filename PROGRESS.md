# Progress

Current phase: **P0 — Foundation** (complete, awaiting gate review)

## Phase log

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
